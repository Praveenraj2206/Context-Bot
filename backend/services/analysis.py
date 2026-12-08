"""Conversation summaries and insights.

Long conversations are handled map-reduce style: the transcript is split into
blocks that fit comfortably in the model context, each block is condensed to
notes, and the final summary/insights are produced from the notes. This keeps
every request within context limits while preserving important details.
"""

from datetime import datetime

from config import Config
from db import get_db
from services import llm
from utils.http import ApiError

BLOCK_CHARS = 12000
MAX_REDUCE_ROUNDS = 3


def load_transcript(session_id):
    msgs = list(get_db().messages.find({"session_id": session_id},
                                       {"role": 1, "content": 1}).sort("timestamp", 1))
    lines = []
    for m in msgs:
        content = (m.get("content") or "").strip()
        if not content:
            continue
        who = "User" if m.get("role") == "user" else "Assistant"
        lines.append(f"{who}: {content[:3000]}")
    return lines, len(msgs)


def _blocks(lines, size=BLOCK_CHARS):
    blocks, current = [], ""
    for line in lines:
        if current and len(current) + len(line) > size:
            blocks.append(current)
            current = ""
        current += line + "\n"
    if current:
        blocks.append(current)
    return blocks


def condense(user_id, lines, feature):
    """Return text that fits in one request (raw transcript or condensed notes)."""
    text = "\n".join(lines)
    rounds = 0
    while len(text) > BLOCK_CHARS and rounds < MAX_REDUCE_ROUNDS:
        notes = []
        for i, block in enumerate(_blocks(text.splitlines())):
            notes.append(llm.complete([{"role": "user", "content": (
                f"These are part {i + 1} of a longer conversation between a user and an AI "
                "assistant. Write dense notes that keep every important fact, decision, "
                "number, name, question and conclusion. Keep who said what. Do not add "
                f"anything that is not in the text.\n\n{block}"
            )}], user_id=user_id, feature=feature, model=Config.GROQ_ANALYSIS_MODEL,
                temperature=0.2, max_tokens=1500))
        text = "\n\n".join(f"[Notes part {i + 1}]\n{n}" for i, n in enumerate(notes))
        rounds += 1
    return text[: BLOCK_CHARS * 2]


def _str_list(value, limit=10):
    if not isinstance(value, list):
        return []
    out = []
    for v in value:
        if isinstance(v, str) and v.strip():
            out.append(v.strip())
        elif isinstance(v, dict):
            text = v.get("text") or v.get("point") or v.get("content")
            if isinstance(text, str) and text.strip():
                out.append(text.strip())
    return out[:limit]


def _str(value, default=""):
    return value.strip() if isinstance(value, str) and value.strip() else default


SUMMARY_PROMPT = """Summarise the conversation below between a user and an AI assistant.
Preserve important context (facts, numbers, decisions, reasons) instead of shortening each
message. Use only information present in the conversation.

Return JSON with exactly these keys:
{{"overview": "2-4 sentence overview",
  "key_points": ["main discussion points"],
  "important_details": ["specific facts, numbers, names, code or resources mentioned"],
  "conclusions": ["conclusions, decisions or answers reached"],
  "open_questions": ["unresolved questions or suggested next steps; [] if none"]}}

CONVERSATION:
{text}"""

INSIGHTS_PROMPT = """Analyse the conversation below between a user and an AI assistant.
Every statement must be supported by the conversation; if something is not present, use an
empty string or empty list rather than guessing.

Return JSON with exactly these keys:
{{"main_topic": "the main topic in a few words",
  "user_intent": "what the user is trying to achieve",
  "subtopics": ["important subtopics"],
  "key_points": ["key points discussed"],
  "conclusions": ["important conclusions reached"],
  "direction": "how the conversation evolved and where it is heading",
  "tone": "overall tone of the user, one or two words"}}

CONVERSATION:
{text}"""


def _session_lines(session):
    lines, count = load_transcript(str(session["_id"]))
    if not lines:
        raise ApiError("This conversation has no messages yet.", 400, "empty_conversation")
    return lines, count


def generate_summary(user_id, session):
    lines, count = _session_lines(session)
    text = condense(user_id, lines, "summary")
    data = llm.complete_json([{"role": "user", "content": SUMMARY_PROMPT.format(text=text)}],
                             user_id=user_id, feature="summary",
                             model=Config.GROQ_ANALYSIS_MODEL, max_tokens=2500)
    summary = {
        "overview": _str(data.get("overview"), "No overview could be generated."),
        "key_points": _str_list(data.get("key_points")),
        "important_details": _str_list(data.get("important_details")),
        "conclusions": _str_list(data.get("conclusions")),
        "open_questions": _str_list(data.get("open_questions")),
    }
    return _store("summaries", user_id, session, "summary", summary, count)


def generate_insights(user_id, session):
    lines, count = _session_lines(session)
    text = condense(user_id, lines, "insights")
    data = llm.complete_json([{"role": "user", "content": INSIGHTS_PROMPT.format(text=text)}],
                             user_id=user_id, feature="insights",
                             model=Config.GROQ_ANALYSIS_MODEL, max_tokens=2500)
    insights = {
        "main_topic": _str(data.get("main_topic")),
        "user_intent": _str(data.get("user_intent")),
        "subtopics": _str_list(data.get("subtopics")),
        "key_points": _str_list(data.get("key_points")),
        "conclusions": _str_list(data.get("conclusions")),
        "direction": _str(data.get("direction")),
        "tone": _str(data.get("tone")),
    }
    return _store("insights", user_id, session, "insights", insights, count)


def _store(collection, user_id, session, key, payload, count):
    now = datetime.utcnow()
    session_id = str(session["_id"])
    get_db()[collection].update_one(
        {"user_id": user_id, "session_id": session_id},
        {"$set": {key: payload, "message_count": count, "updated_at": now,
                  "model": Config.GROQ_ANALYSIS_MODEL},
         "$setOnInsert": {"created_at": now}},
        upsert=True,
    )
    return get_stored(collection, user_id, session_id)


def get_stored(collection, user_id, session_id):
    doc = get_db()[collection].find_one({"user_id": user_id, "session_id": session_id})
    if not doc:
        return None
    current = get_db().messages.count_documents({"session_id": session_id})
    doc["is_stale"] = current != doc.get("message_count")
    doc["current_message_count"] = current
    return doc
