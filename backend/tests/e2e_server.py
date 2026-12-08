"""TEST HARNESS ONLY – never use in production.

Runs the real Flask app against an in-memory MongoDB (mongomock) and the
scripted FakeProvider, so the whole UI can be exercised end-to-end in a
browser without Atlas, Groq or Murf keys and without spending API credits.

    python -m tests.e2e_server   (from backend/, port 5001)
"""

import os
import sys
import time

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
os.environ.setdefault("JWT_SECRET_KEY", "e2e-only-secret-key-not-for-production-use")
os.environ["SKIP_DB_INIT"] = "1"
os.environ["EMBEDDING_BACKEND"] = "hashing"

import mongomock  # noqa: E402

import db  # noqa: E402
from services import llm  # noqa: E402
from tests.fakes import FakeProvider  # noqa: E402


class SlowFakeProvider(FakeProvider):
    """Adds a small delay per token so streaming is visible in the browser."""

    def stream(self, *args, **kwargs):
        for item in super().stream(*args, **kwargs):
            time.sleep(0.03)
            yield item


if __name__ == "__main__":
    database = mongomock.MongoClient()["contextbot_e2e"]
    db.set_db(database)
    db.ensure_indexes(database)
    llm.set_provider(SlowFakeProvider())

    import routes.chat as chat_routes  # noqa: E402

    chat_routes.generate_speech = lambda text, context: "data:audio/wav;base64,"

    from app import create_app  # noqa: E402

    create_app(init_db=False).run(port=int(os.getenv("PORT", 5001)), threaded=True)
