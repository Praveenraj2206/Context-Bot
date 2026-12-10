"""Central configuration.

Every secret or tunable value is read from environment variables (a local
`.env` file is loaded automatically). Nothing sensitive is hard-coded here.
"""

import os
from datetime import timedelta

from dotenv import load_dotenv

load_dotenv()


def _int(name, default):
    try:
        return int(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


def _bool(name, default=False):
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


class Config:
    # ── Core ────────────────────────────────────────────────────────────────
    # Defaults to a local MongoDB server for development; set MONGO_URI to your
    # Atlas connection string when deploying.
    MONGO_URI = os.getenv("MONGO_URI") or "mongodb://localhost:27017/moodchatbot"
    MONGO_DB_NAME = os.getenv("MONGO_DB_NAME", "moodchatbot")
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
    # V1 used Flask-JWT-Extended's default 15 minute expiry, which silently
    # logged users out mid-conversation. Make it explicit and configurable.
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(hours=_int("JWT_EXPIRES_HOURS", 72))
    CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*")
    DEBUG = _bool("FLASK_DEBUG", False)

    # ── Groq (LLM) ──────────────────────────────────────────────────────────
    GROQ_API_KEY = os.getenv("GROQ_API_KEY")
    GROQ_CHAT_MODEL = os.getenv("GROQ_CHAT_MODEL", "openai/gpt-oss-20b")
    # Used for background NLP jobs: mood, titles, memory extraction.
    GROQ_FAST_MODEL = os.getenv("GROQ_FAST_MODEL", "openai/gpt-oss-20b")
    # Used for summaries and insights.
    GROQ_ANALYSIS_MODEL = os.getenv("GROQ_ANALYSIS_MODEL", "openai/gpt-oss-20b")
    LLM_TIMEOUT_SECONDS = _int("LLM_TIMEOUT_SECONDS", 60)

    # ── Murf (TTS) ──────────────────────────────────────────────────────────
    MURF_API_KEY = os.getenv("MURF_API_KEY")
    TTS_MAX_CHARS = _int("TTS_MAX_CHARS", 3000)

    # ── Chat ────────────────────────────────────────────────────────────────
    MAX_MESSAGE_CHARS = _int("MAX_MESSAGE_CHARS", 4000)
    HISTORY_WINDOW = _int("HISTORY_WINDOW", 10)  # recent messages sent to the model
    TITLE_FINAL_AT = _int("TITLE_FINAL_AT", 5)  # user messages analysed for the final title

    # ── RAG ─────────────────────────────────────────────────────────────────
    MAX_UPLOAD_MB = _int("MAX_UPLOAD_MB", 10)
    MAX_DOCUMENTS_PER_USER = _int("MAX_DOCUMENTS_PER_USER", 25)
    CHUNK_SIZE = _int("CHUNK_SIZE", 900)  # characters
    CHUNK_OVERLAP = _int("CHUNK_OVERLAP", 150)
    RAG_TOP_K = _int("RAG_TOP_K", 5)
    # auto | fastembed | hashing.  "auto" tries the local open-source
    # fastembed model and falls back to the dependency-free hashing embedder.
    EMBEDDING_BACKEND = os.getenv("EMBEDDING_BACKEND", "auto").lower()
    FASTEMBED_MODEL = os.getenv("FASTEMBED_MODEL", "BAAI/bge-small-en-v1.5")

    # ── Memory ──────────────────────────────────────────────────────────────
    MEMORY_TOP_K = _int("MEMORY_TOP_K", 6)
    MAX_MEMORIES_PER_USER = _int("MAX_MEMORIES_PER_USER", 200)
    MEMORY_EXTRACT_EVERY = _int("MEMORY_EXTRACT_EVERY", 3)  # user messages

    # ── Usage limits / rate limiting ────────────────────────────────────────
    RATE_LIMIT_CHAT_PER_MINUTE = _int("RATE_LIMIT_CHAT_PER_MINUTE", 20)
    RATE_LIMIT_HEAVY_PER_MINUTE = _int("RATE_LIMIT_HEAVY_PER_MINUTE", 6)
    RATE_LIMIT_AUTH_PER_MINUTE = _int("RATE_LIMIT_AUTH_PER_MINUTE", 10)
    RATE_LIMIT_GUEST_PER_MINUTE = _int("RATE_LIMIT_GUEST_PER_MINUTE", 6)
    GUEST_DAILY_LIMIT = _int("GUEST_DAILY_LIMIT", 20)
    DAILY_REQUEST_LIMIT = _int("DAILY_REQUEST_LIMIT", 300)
    DAILY_TOKEN_LIMIT = _int("DAILY_TOKEN_LIMIT", 300000)
    DUPLICATE_WINDOW_SECONDS = _int("DUPLICATE_WINDOW_SECONDS", 3)
