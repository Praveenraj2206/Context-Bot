import os
import sys

os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-that-is-long-enough-for-hs256")
os.environ["SKIP_DB_INIT"] = "1"
os.environ["EMBEDDING_BACKEND"] = "hashing"
os.environ.pop("GROQ_API_KEY", None)
os.environ.pop("MURF_API_KEY", None)
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import json  # noqa: E402

import mongomock  # noqa: E402
import pytest  # noqa: E402

import db as db_module  # noqa: E402
from config import Config  # noqa: E402
from services import embeddings, llm, rate_limit  # noqa: E402
from tests.fakes import FakeProvider  # noqa: E402


@pytest.fixture()
def database():
    client = mongomock.MongoClient()
    database = client["moodchatbot_test"]
    db_module.set_db(database)
    db_module.ensure_indexes(database)
    yield database
    db_module.set_db(None)


@pytest.fixture()
def fake_llm():
    provider = FakeProvider()
    llm.set_provider(provider)
    yield provider
    llm.set_provider(None)


@pytest.fixture()
def app(database, fake_llm):
    embeddings.set_embedder(embeddings.HashingEmbedder())
    rate_limit.reset()
    from app import create_app

    application = create_app(init_db=False)
    application.config["TESTING"] = True
    yield application
    rate_limit.reset()


@pytest.fixture()
def client(app):
    return app.test_client()


def register_and_login(client, name="alice", email=None, password="secret123"):
    email = email or f"{name}@example.com"
    r = client.post("/api/auth/register", json={"username": name, "email": email,
                                                "password": password})
    assert r.status_code == 201, r.get_json()
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.get_json()
    return {"Authorization": f"Bearer {r.get_json()['token']}"}


@pytest.fixture()
def auth(client):
    return register_and_login(client)


@pytest.fixture()
def other_auth(client):
    return register_and_login(client, name="mallory")


def parse_sse(raw):
    events = []
    for block in raw.strip().split("\n\n"):
        event, data = None, None
        for line in block.splitlines():
            if line.startswith("event: "):
                event = line[7:]
            elif line.startswith("data: "):
                data = json.loads(line[6:])
        if event:
            events.append((event, data))
    return events


@pytest.fixture()
def limits():
    """Snapshot/restore Config so tests can tweak limits."""
    saved = {k: getattr(Config, k) for k in dir(Config) if k.isupper()}
    yield Config
    for k, v in saved.items():
        setattr(Config, k, v)
