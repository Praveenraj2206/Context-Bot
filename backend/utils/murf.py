"""Murf text-to-speech (V1 behaviour preserved; client is now created lazily
so the app can start without MURF_API_KEY)."""

import logging
import os
import re

log = logging.getLogger(__name__)

VOICE_MAP = {
    "generic": "Molly",        # was Tyler
    "love": "Ivy",
    "mentor": "Daisy",
    "coding": "Ezekiel",       # was Rory
    "math": "Gordon",          # was Leyton
    "robotics": "Matthew",     # or Atlas if Matthew isn't available
    "environment": "Hazel",    # if Hazel is unavailable, replace with another available voice
}

_client = None


def _get_client():
    global _client
    if _client is None:
        api_key = os.getenv("MURF_API_KEY")
        if not api_key:
            raise RuntimeError("MURF_API_KEY is not configured")
        from murf import Murf

        _client = Murf(api_key=api_key)
    return _client


def strip_markdown(text):
    """V2 replies use Markdown; remove the syntax so it is not read aloud."""
    text = re.sub(r"```.*?```", " (code block omitted) ", text or "", flags=re.DOTALL)
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"^\s{0,3}#{1,6}\s*", "", text, flags=re.MULTILINE)
    text = re.sub(r"^\s*\|?\s*:?-{3,}.*$", "", text, flags=re.MULTILINE)
    text = text.replace("|", ", ")
    text = re.sub(r"(\*\*|__|\*|_|~~)(.+?)\1", r"\2", text)
    text = re.sub(r"^\s*[-*+]\s+", "", text, flags=re.MULTILINE)
    text = re.sub(r"\[(\d+)\]", "", text)  # citation markers
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{2,}", "\n", text)
    return text.strip()


def generate_speech(text, context="generic"):
    try:
        voice = VOICE_MAP.get(context, VOICE_MAP["generic"])
        response = _get_client().text_to_speech.generate(
            text=text,
            voice_id=voice,
            locale="en-US"
        )
        return response.audio_file
    except Exception as e:
        log.warning("Murf Error: %s", e)
        return None
