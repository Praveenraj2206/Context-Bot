"""Authorization helpers: every lookup is scoped to the authenticated user.

A resource that exists but belongs to someone else is reported exactly like a
missing one (404), so ids cannot be probed.
"""

from db import get_db
from utils.http import not_found, parse_object_id


def get_owned_session(user_id, session_id):
    oid = parse_object_id(session_id, "Conversation")
    session = get_db().chat_sessions.find_one({"_id": oid, "user_id": user_id})
    if not session:
        raise not_found("Conversation")
    return session


def get_owned_document(user_id, document_id):
    oid = parse_object_id(document_id, "Document")
    doc = get_db().documents.find_one({"_id": oid, "user_id": user_id})
    if not doc:
        raise not_found("Document")
    return doc


def get_owned_memory(user_id, memory_id):
    oid = parse_object_id(memory_id, "Memory")
    memory = get_db().memories.find_one({"_id": oid, "user_id": user_id})
    if not memory:
        raise not_found("Memory")
    return memory


def owned_document_ids(user_id, ids, limit=10):
    """Validate a list of document ids; every id must belong to the user."""
    if not ids:
        return []
    if not isinstance(ids, list) or len(ids) > limit:
        from utils.http import ApiError

        raise ApiError(f"Select between 1 and {limit} documents", 400, "invalid_documents")
    return [get_owned_document(user_id, i)["_id"] for i in ids]
