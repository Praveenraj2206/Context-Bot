"""AI conversation titles.

Generated at most twice per conversation:
  1. a provisional title after the first exchange (so the sidebar never shows
     a generic placeholder), and
  2. a final title once TITLE_FINAL_AT (default 5) user messages exist,
     analysing those first messages.
Titles the user renamed by hand are never overwritten.
"""

import logging
import re
from datetime import datetime

from config import Config
from db import get_db
from services import llm

log = logging.getLogger(__name__)

GENERIC_TITLES = {
    "new chat", "untitled", "untitled conversation", "conversation", "chat", "new conversation",
    "general chat", "casual conversation", "question", "help", "greeting", "hello", "hi",
}
# Static titles produced by V1 – safe to replace with an AI title.
V1_STATIC_TITLES = {
    "❤️ Relationship Advice", "🧠 Career Guidance", "💻 Coding Help", "📐 Math Discussion",
    "🤖 Robotics Project", "🌱 Environment Discussion", "💬 Casual Conversation", "New Chat",
}


def heuristic_title(text, max_words=6):
    words = re.findall(r"[\w'+#.-]+", text or "")
    if not words:
        return "Quick question"
    title = " ".join(words[:max_words])
    if len(words) > max_words:
        title += "…"
    return title[:1].upper() + title[1:60]


def clean_title(raw):
    title = (raw or "").strip().splitlines()[0] if raw else ""
    title = re.sub(r"^(title\s*:\s*)", "", title, flags=re.IGNORECASE)
    title = title.strip(" \"'`*#.-")
    words = title.split()
    if len(words) > 8:
        title = " ".join(words[:8])
    title = title[:60].strip()
    if not title or title.lower() in GENERIC_TITLES:
        return None
    return title


def generate_title(user_id, messages, context):
    convo = "\n".join(f"- {m[:500]}" for m in messages if m and m.strip())
    if not convo:
        return None
    prompt = (
        "Write a short, specific title (3–6 words) for a chat that starts with these user "
        f"messages (assistant theme: {context}).\n{convo}\n\n"
        "Rules: capture the main topic, Title Case, no quotes, no emoji, no trailing "
        "punctuation, never generic words like 'New Chat', 'Conversation' or 'Question'. "
        "If the messages are only greetings, describe the greeting's purpose briefly "
        "(e.g. 'Introductions and Small Talk'). Reply with the title only."
    )
    text = llm.complete([{"role": "user", "content": prompt}], user_id=user_id, feature="title",
                        model=Config.GROQ_FAST_MODEL, temperature=0.3, max_tokens=300)
    return clean_title(text)


def maybe_update_title(user_id, session):
    """Return the new title if it changed, else None. Never raises."""
    source = session.get("title_source")
    if source == "user":
        return None
    if source is None and session.get("title") not in V1_STATIC_TITLES:
        return None  # legacy session the user may have renamed in V1
    db = get_db()
    user_msgs = [m["content"] for m in db.messages.find(
        {"session_id": str(session["_id"]), "role": "user"}, {"content": 1}
    ).sort("timestamp", 1).limit(Config.TITLE_FINAL_AT)]
    count = len(user_msgs)
    if count == 0:
        return None

    final = count >= Config.TITLE_FINAL_AT
    if source == "ai":
        return None
    if source == "ai_provisional" and not final:
        return None

    try:
        title = generate_title(user_id, user_msgs, session.get("context", "generic"))
    except llm.LLMError as exc:
        log.info("title generation failed: %s", exc.message)
        return None  # keep the current title, retry on a later message
    if not title:
        return None
    db.chat_sessions.update_one({"_id": session["_id"], "user_id": user_id}, {"$set": {
        "title": title,
        "title_source": "ai" if final else "ai_provisional",
        "title_updated_at": datetime.utcnow(),
    }})
    return title
