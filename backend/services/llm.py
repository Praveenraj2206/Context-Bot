"""Thin wrapper around the Groq API.

* The Groq client is created lazily, so the app boots (and tests run)
  without an API key; V1 created it at import time.
* Every call records token usage for the user.
* Provider errors are turned into `LLMError` with a safe message;
  API keys are never included in responses.
"""

import json
import logging
import re

from config import Config
from services import usage

log = logging.getLogger(__name__)


class LLMError(Exception):
    def __init__(self, message="The AI service is temporarily unavailable. Please try again.",
                 status=503, code="ai_unavailable"):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code


def _usage_dict(obj):
    if obj is None:
        return None
    try:
        return {
            "prompt_tokens": getattr(obj, "prompt_tokens", None),
            "completion_tokens": getattr(obj, "completion_tokens", None),
            "total_tokens": getattr(obj, "total_tokens", None),
        }
    except Exception:
        return None


def _translate_error(exc):
    name = type(exc).__name__
    if name == "RateLimitError":
        return LLMError("The AI provider is busy (rate limit). Please retry in a moment.", 429,
                        "provider_rate_limited")
    if name in ("AuthenticationError", "PermissionDeniedError"):
        log.error("Groq authentication failed – check GROQ_API_KEY")
        return LLMError()
    if name in ("APITimeoutError",):
        return LLMError("The AI service timed out. Please try again.", 504, "ai_timeout")
    return LLMError()


class GroqProvider:
    name = "groq"

    def __init__(self):
        self._client = None

    def _get_client(self):
        if self._client is None:
            if not Config.GROQ_API_KEY:
                raise LLMError("AI is not configured on the server (missing GROQ_API_KEY).", 503,
                               "ai_not_configured")
            from groq import Groq

            self._client = Groq(api_key=Config.GROQ_API_KEY, timeout=Config.LLM_TIMEOUT_SECONDS)
        return self._client

    @staticmethod
    def _extra(model):
        # gpt-oss models are reasoning models: keep reasoning short to save tokens.
        if model.startswith("openai/gpt-oss"):
            return {"reasoning_effort": "low"}
        return {}

    def complete(self, model, messages, temperature, max_tokens, json_mode):
        client = self._get_client()
        kwargs = dict(model=model, messages=messages, temperature=temperature, **self._extra(model))
        if max_tokens:
            kwargs["max_tokens"] = max_tokens
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        try:
            response = client.chat.completions.create(**kwargs)
        except Exception as exc:
            if json_mode and type(exc).__name__ == "BadRequestError":
                kwargs.pop("response_format", None)
                response = client.chat.completions.create(**kwargs)
            else:
                raise
        text = (response.choices[0].message.content or "").strip()
        return text, _usage_dict(getattr(response, "usage", None))

    def stream(self, model, messages, temperature, max_tokens):
        client = self._get_client()
        kwargs = dict(model=model, messages=messages, temperature=temperature, stream=True,
                      **self._extra(model))
        if max_tokens:
            kwargs["max_tokens"] = max_tokens
        for chunk in client.chat.completions.create(**kwargs):
            if chunk.choices:
                delta = chunk.choices[0].delta
                if delta is not None and delta.content:
                    yield "delta", delta.content
            chunk_usage = getattr(chunk, "usage", None)
            x_groq = getattr(chunk, "x_groq", None)
            if chunk_usage is None and x_groq is not None:
                chunk_usage = getattr(x_groq, "usage", None)
            if chunk_usage is not None:
                yield "usage", _usage_dict(chunk_usage)


_provider = None


def get_provider():
    global _provider
    if _provider is None:
        _provider = GroqProvider()
    return _provider


def set_provider(provider):
    """Swap the provider (used by the automated tests)."""
    global _provider
    _provider = provider


def _prompt_text(messages):
    return "\n".join(m.get("content", "") for m in messages)


def complete(messages, *, user_id, feature, model=None, temperature=0.7, max_tokens=None,
             json_mode=False):
    model = model or Config.GROQ_CHAT_MODEL
    try:
        text, used = get_provider().complete(model, messages, temperature, max_tokens, json_mode)
    except LLMError as exc:
        usage.record_llm_call(user_id, feature, model, success=False, error=exc.message,
                              prompt_text=_prompt_text(messages))
        raise
    except Exception as exc:
        log.exception("LLM call failed (%s)", feature)
        usage.record_llm_call(user_id, feature, model, success=False, error=type(exc).__name__,
                              prompt_text=_prompt_text(messages))
        raise _translate_error(exc)
    usage.record_llm_call(user_id, feature, model, usage=used,
                          prompt_text=_prompt_text(messages), completion_text=text)
    return text


def stream(messages, *, user_id, feature, model=None, temperature=0.7, max_tokens=None):
    """Yield text deltas. Usage is recorded when the stream ends (or breaks)."""
    model = model or Config.GROQ_CHAT_MODEL
    collected = []
    used = None
    ok = False
    error = None
    try:
        for kind, value in get_provider().stream(model, messages, temperature, max_tokens):
            if kind == "delta":
                collected.append(value)
                yield value
            elif kind == "usage":
                used = value
        ok = True
    except LLMError as exc:
        error = exc.message
        raise
    except GeneratorExit:
        error = "client_disconnected"
        raise
    except Exception as exc:
        log.exception("LLM stream failed (%s)", feature)
        error = type(exc).__name__
        raise _translate_error(exc)
    finally:
        usage.record_llm_call(user_id, feature, model, usage=used, success=ok, error=error,
                              prompt_text=_prompt_text(messages),
                              completion_text="".join(collected))


_JSON_BLOCK = re.compile(r"\{.*\}", re.DOTALL)


def parse_json(text):
    """Parse a JSON object from model output, tolerating code fences/prose."""
    if not text:
        raise ValueError("empty response")
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned)
    try:
        value = json.loads(cleaned)
    except json.JSONDecodeError:
        match = _JSON_BLOCK.search(cleaned)
        if not match:
            raise ValueError("no JSON object found")
        value = json.loads(match.group(0))
    if not isinstance(value, dict):
        raise ValueError("JSON is not an object")
    return value


def complete_json(messages, **kwargs):
    kwargs.setdefault("temperature", 0.2)
    text = complete(messages, json_mode=True, **kwargs)
    try:
        return parse_json(text)
    except ValueError as exc:
        raise LLMError("The AI returned an unexpected format. Please try again.", 502,
                       "ai_bad_output") from exc
