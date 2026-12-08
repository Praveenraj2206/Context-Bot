"""Single shared MongoDB connection.

V1 opened a separate MongoClient inside every routes module at import time.
All modules now go through `get_db()`, which also lets tests swap in an
in-memory database with `set_db()`.
"""

import logging

from pymongo import ASCENDING, DESCENDING, MongoClient

from config import Config

log = logging.getLogger(__name__)

_client = None
_db = None


def get_db():
    global _client, _db
    if _db is None:
        if not Config.MONGO_URI:
            raise RuntimeError("MONGO_URI is not configured")
        _client = MongoClient(Config.MONGO_URI, serverSelectionTimeoutMS=10000)
        _db = _client[Config.MONGO_DB_NAME]
    return _db


def set_db(database):
    """Replace the active database (used by the test-suite)."""
    global _db
    _db = database


def ensure_indexes(database=None):
    """Create indexes. Safe to run on every start (idempotent) and on V1 data."""
    d = database or get_db()
    specs = [
        ("users", "email", {"unique": True}),
        ("chat_sessions", [("user_id", ASCENDING), ("updated_at", DESCENDING)], {}),
        ("messages", [("session_id", ASCENDING), ("timestamp", ASCENDING)], {}),
        ("messages", "user_id", {}),
        ("summaries", [("user_id", ASCENDING), ("session_id", ASCENDING)], {"unique": True}),
        ("insights", [("user_id", ASCENDING), ("session_id", ASCENDING)], {"unique": True}),
        ("documents", [("user_id", ASCENDING), ("created_at", DESCENDING)], {}),
        ("document_chunks", [("user_id", ASCENDING), ("document_id", ASCENDING)], {}),
        ("memories", [("user_id", ASCENDING), ("updated_at", DESCENDING)], {}),
        ("usage_events", [("user_id", ASCENDING), ("created_at", DESCENDING)], {}),
    ]
    for collection, keys, options in specs:
        try:
            d[collection].create_index(keys, **options)
        except Exception as exc:  # never block start-up on index creation
            log.warning("Index on %s skipped: %s", collection, exc)
