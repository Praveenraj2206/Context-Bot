"""Persistent, per-user conversation memory.

Only durable, useful facts (who the user is, preferences, goals, ongoing
projects…) are stored – never raw messages. Extraction runs every few user
messages or when a message contains an explicit memory cue, not on every
message.
"""

import logging
import re
from datetime import datetime

import numpy as np

from config import Config
from db import get_db
from services import llm
from services.embeddings import cosine_matrix, embed_query, embed_texts, get_embedder
from services.retrieval import _refresh_stale_embeddings

log = logging.getLogger(__name__)

CATEGORIES = ("personal", "preference", "goal", "project", "skill", "other")
MAX_MEMORY_CHARS = 300

MEMORY_CUES = re.compile(
    r"\b(my name is|call me|i am|i'm|i work|i live|i study|i prefer|i like|i love|i hate|"
    r"i don't like|remember|my goal|i want to|i'm learning|i am learning|i'm building|"
    r"i am building|my project|my job|i'm a|i am a|allergic|my favourite|my favorite)\b",
    re.IGNORECASE,
)


def is_enabled(user_id):
    from bson import ObjectId

    try:
        user = get_db().users.find_one({"_id": ObjectId(user_id)}, {"memory_enabled": 1})
    except Exception:
        return True
    return True if not user else user.get("memory_enabled", True)


def _normalise(text):
    return re.sub(r"\W+", " ", text.lower()).strip()


def add_memory(user_id, content, category="other", importance=3, source_session_id=None,
               source="auto"):
    """Insert a memory, or refresh a near-duplicate instead of storing it twice."""
    db = get_db()
    content = (content or "").strip()[:MAX_MEMORY_CHARS]
    if not content:
        return None
    category = category if category in CATEGORIES else "other"
    try:
        importance = max(1, min(5, int(importance)))
    except (TypeError, ValueError):
        importance = 3

    existing = list(db.memories.find({"user_id": user_id}))
    norm = _normalise(content)
    model_name, (vec,) = embed_texts([content])
    if existing:
        _refresh_stale_embeddings(db.memories, existing, model_name)
        sims = cosine_matrix(vec, [m["embedding"] for m in existing])
        best = int(np.argmax(sims))
        threshold = 0.92 if model_name.startswith("fastembed") else 0.8
        if _normalise(existing[best]["content"]) == norm or sims[best] >= threshold:
            db.memories.update_one({"_id": existing[best]["_id"]}, {"$set": {
                "content": content,
                "importance": max(importance, existing[best].get("importance", 1)),
                "embedding": vec, "embedding_model": model_name,
                "updated_at": datetime.utcnow(),
            }})
            return db.memories.find_one({"_id": existing[best]["_id"]})

    if len(existing) >= Config.MAX_MEMORIES_PER_USER:
        # drop the least important, oldest automatic memory
        victim = db.memories.find_one({"user_id": user_id, "source": "auto"},
                                      sort=[("importance", 1), ("updated_at", 1)])
        if victim:
            db.memories.delete_one({"_id": victim["_id"]})
        else:
            return None

    now = datetime.utcnow()
    doc = {
        "user_id": user_id,
        "content": content,
        "category": category,
        "importance": importance,
        "source": source,
        "source_session_id": source_session_id,
        "embedding": vec,
        "embedding_model": model_name,
        "use_count": 0,
        "created_at": now,
        "updated_at": now,
    }
    doc["_id"] = db.memories.insert_one(doc).inserted_id
    return doc


def retrieve(user_id, query, top_k=None, new_conversation=False):
    """Relevant memories for this message. For a brand-new conversation the
    user's most important facts are included even if not query-related."""
    top_k = top_k or Config.MEMORY_TOP_K
    db = get_db()
    memories = list(db.memories.find({"user_id": user_id}))
    if not memories:
        return []
    embedder = get_embedder()
    _refresh_stale_embeddings(db.memories, memories, embedder.name)
    _, q_vec = embed_query(query)
    sims = cosine_matrix(q_vec, [m["embedding"] for m in memories])

    chosen = []
    for i in np.argsort(-sims):
        if sims[i] < embedder.min_relevance:
            break
        chosen.append(memories[int(i)])
        if len(chosen) >= top_k:
            break
    if new_conversation and len(chosen) < top_k:
        ids = {m["_id"] for m in chosen}
        for m in sorted(memories, key=lambda m: -m.get("importance", 0)):
            if m["_id"] not in ids and m.get("importance", 0) >= 4:
                chosen.append(m)
                if len(chosen) >= top_k:
                    break
    if chosen:
        db.memories.update_many({"_id": {"$in": [m["_id"] for m in chosen]}},
                                {"$inc": {"use_count": 1},
                                 "$set": {"last_used_at": datetime.utcnow()}})
    return [{"id": str(m["_id"]), "content": m["content"], "category": m.get("category")}
            for m in chosen]


EXTRACT_PROMPT = """You maintain a long-term memory about a user of a chat assistant.
From the USER messages below, extract only durable facts worth remembering in FUTURE
conversations: identity (name, occupation, location), stable preferences, goals,
ongoing projects, skills/level, important constraints.

Do NOT extract: one-off questions, temporary states, facts about other people unless
central to the user, anything the assistant said, sensitive data such as passwords,
card numbers or government IDs.

Known memories (do not repeat them unless the new message updates them):
{known}

USER messages:
{messages}

Return JSON: {{"memories": [{{"content": "short third-person fact, e.g. 'User is learning Rust'",
"category": one of {categories}, "importance": 1-5}}]}}.
Return {{"memories": []}} when nothing qualifies."""


def should_extract(user_message_count, latest_message):
    if MEMORY_CUES.search(latest_message or ""):
        return True
    every = max(1, Config.MEMORY_EXTRACT_EVERY)
    return user_message_count > 0 and user_message_count % every == 0


def extract_and_store(user_id, session_id, recent_user_messages):
    db = get_db()
    texts = [m.strip() for m in recent_user_messages if m and m.strip()]
    if not texts:
        return []
    known = [m["content"] for m in db.memories.find({"user_id": user_id}, {"content": 1})
             .sort("updated_at", -1).limit(30)]
    prompt = EXTRACT_PROMPT.format(
        known="\n".join(f"- {k}" for k in known) or "(none)",
        messages="\n".join(f"- {t[:1000]}" for t in texts),
        categories=", ".join(CATEGORIES),
    )
    try:
        data = llm.complete_json([{"role": "user", "content": prompt}], user_id=user_id,
                                 feature="memory", model=Config.GROQ_FAST_MODEL, max_tokens=1200)
    except llm.LLMError as exc:
        log.info("memory extraction skipped: %s", exc.message)
        return []
    stored = []
    for item in (data.get("memories") or [])[:8]:
        if not isinstance(item, dict):
            continue
        doc = add_memory(user_id, item.get("content", ""), item.get("category", "other"),
                         item.get("importance", 3), source_session_id=session_id)
        if doc:
            stored.append(doc)
    return stored
