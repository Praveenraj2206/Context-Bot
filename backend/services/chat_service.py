"""Chat orchestration shared by the streaming and non-streaming endpoints.

prepare_turn()  – validate input, resolve/create the session, detect mood,
                  retrieve memories and document context, build the prompt.
finalize_turn() – persist both messages, update the session, then run the
                  (cheap, infrequent) post-processing: title + memory.
"""

import logging
from dataclasses import dataclass, field
from datetime import datetime

from config import Config
from db import get_db
from models.chat import create_chat_session, create_message
from services import llm, memory, titles
from services.ownership import get_owned_session, owned_document_ids
from services.prompts import VALID_CONTEXTS, VALID_FORMATS, build_chat_messages
from services.retrieval import public_sources, retrieve_chunks
from utils.http import ApiError, get_str

log = logging.getLogger(__name__)

VALID_MOODS = ["happy", "sad", "angry", "anxious", "calm", "neutral"]


def detect_mood(user_message, user_id=None):
    prompt = (
        "Analyze the emotional tone of this message.\n\n"
        f'Message: "{user_message[:1500]}"\n\n'
        "Respond with ONLY one word: happy, sad, angry, anxious, calm or neutral."
    )
    try:
        text = llm.complete([{"role": "user", "content": prompt}], user_id=user_id,
                            feature="mood", model=Config.GROQ_FAST_MODEL, temperature=0,
                            max_tokens=200)
    except llm.LLMError:
        return "neutral"
    word = (text or "").strip().lower().strip(".!\"' ")
    return word if word in VALID_MOODS else "neutral"


@dataclass
class Turn:
    user_id: str
    message: str
    context: str
    response_format: str
    session: dict = None
    is_new_session: bool = False
    mood: str = "neutral"
    history: list = field(default_factory=list)
    memories: list = field(default_factory=list)
    sources: list = field(default_factory=list)
    document_ids: list = field(default_factory=list)
    prompt_messages: list = field(default_factory=list)

    @property
    def session_id(self):
        return str(self.session["_id"]) if self.session else None


def parse_request(user_id, data):
    message = get_str(data, "message", required=True, max_len=Config.MAX_MESSAGE_CHARS,
                      label="Message")
    context = data.get("context") or "generic"
    if context not in VALID_CONTEXTS:
        context = "generic"
    fmt = data.get("format") or "normal"
    if fmt not in VALID_FORMATS:
        raise ApiError("Unknown response format", 400, "invalid_format")
    session_id = data.get("session_id") or None
    doc_ids = owned_document_ids(user_id, data.get("document_ids") or [])
    return message, context, fmt, session_id, doc_ids


def prepare_turn(user_id, data):
    message, context, fmt, session_id, doc_ids = parse_request(user_id, data)
    db = get_db()
    turn = Turn(user_id=user_id, message=message, context=context, response_format=fmt,
                document_ids=doc_ids)

    if session_id:
        turn.session = get_owned_session(user_id, session_id)
        turn.context = turn.session.get("context", "generic")  # context is locked per chat
        turn.history = list(db.messages.find(
            {"session_id": turn.session_id}, {"_id": 0, "role": 1, "content": 1}
        ).sort("timestamp", -1).limit(Config.HISTORY_WINDOW))[::-1]  # latest N (V1 took the first 20)

    turn.mood = detect_mood(message, user_id)

    if memory.is_enabled(user_id):
        try:
            turn.memories = memory.retrieve(user_id, message, new_conversation=not turn.history)
        except Exception as exc:
            log.warning("memory retrieval failed: %s", exc)

    if doc_ids:
        turn.sources = retrieve_chunks(user_id, message, doc_ids, top_k=Config.RAG_TOP_K)

    turn.prompt_messages = build_chat_messages(
        context=turn.context, user_message=message, history=turn.history, mood=turn.mood,
        response_format=fmt, memories=turn.memories, sources=turn.sources,
    )
    return turn


def ensure_session(turn):
    """Create the session lazily so failed first requests leave nothing behind."""
    if turn.session is None:
        doc = create_chat_session(turn.user_id, titles.heuristic_title(turn.message), turn.context)
        doc["title_source"] = "heuristic"
        doc["_id"] = get_db().chat_sessions.insert_one(doc).inserted_id
        turn.session = doc
        turn.is_new_session = True
    return turn.session


def finalize_turn(turn, reply, interrupted=False):
    db = get_db()
    ensure_session(turn)
    sources = public_sources(turn.sources)
    user_msg = create_message(turn.user_id, turn.session_id, "user", turn.message, turn.mood,
                              turn.context)
    user_msg["format"] = turn.response_format
    if turn.document_ids:
        user_msg["document_ids"] = [str(d) for d in turn.document_ids]
    bot_msg = create_message(turn.user_id, turn.session_id, "assistant", reply, turn.mood,
                             turn.context)
    bot_msg["timestamp"] = datetime.utcnow()
    bot_msg["format"] = turn.response_format
    bot_msg["sources"] = sources
    bot_msg["memories_used"] = len(turn.memories)
    if interrupted:
        bot_msg["interrupted"] = True
    db.messages.insert_many([user_msg, bot_msg])
    db.chat_sessions.update_one({"_id": turn.session["_id"]}, {
        "$set": {"updated_at": datetime.utcnow()},
        "$inc": {"message_count": 2},
    })
    return sources


def post_process(turn):
    """Title + memory. Each part fails silently – the reply is already saved."""
    result = {"title": None, "memories_added": 0}
    try:
        session = get_db().chat_sessions.find_one({"_id": turn.session["_id"]})
        result["title"] = titles.maybe_update_title(turn.user_id, session)
    except Exception as exc:
        log.warning("title step failed: %s", exc)
    try:
        if memory.is_enabled(turn.user_id):
            count = get_db().messages.count_documents(
                {"session_id": turn.session_id, "role": "user"})
            if memory.should_extract(count, turn.message):
                recent = [m["content"] for m in get_db().messages.find(
                    {"session_id": turn.session_id, "role": "user"}, {"content": 1}
                ).sort("timestamp", -1).limit(Config.MEMORY_EXTRACT_EVERY)][::-1]
                result["memories_added"] = len(
                    memory.extract_and_store(turn.user_id, turn.session_id, recent))
    except Exception as exc:
        log.warning("memory step failed: %s", exc)
    return result


def guest_reply(message, context, fmt, identity):
    messages = build_chat_messages(context=context, user_message=message, response_format=fmt)
    return llm.complete(messages, user_id=identity, feature="guest_chat")
