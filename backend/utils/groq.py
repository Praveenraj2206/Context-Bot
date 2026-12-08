"""Backward-compatible facade over the V2 services.

V1 code imported `detect_mood` / `generate_reply` from here; they now
delegate to services/chat_service.py and services/llm.py.
"""

from services import llm
from services.chat_service import VALID_MOODS, detect_mood  # noqa: F401
from services.prompts import CONTEXT_PROMPTS, build_chat_messages  # noqa: F401


def generate_reply(user_message, mood, context, chat_history, user_id=None,
                   response_format="normal"):
    messages = build_chat_messages(context=context, user_message=user_message,
                                   history=chat_history[-10:], mood=mood,
                                   response_format=response_format)
    try:
        return llm.complete(messages, user_id=user_id, feature="chat")
    except llm.LLMError:
        return "Sorry, I couldn't generate a response right now."
