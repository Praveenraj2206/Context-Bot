"""Feature 11: user-level data isolation and general security checks."""

import io
import os
import re

import pytest

from tests.conftest import register_and_login
from tests.test_chat import send

PROTECTED = [
    ("get", "/api/sessions"), ("post", "/api/sessions"), ("get", "/api/history/abc"),
    ("delete", "/api/sessions/abc"), ("put", "/api/sessions/abc/rename"),
    ("post", "/api/chat"), ("post", "/api/chat/stream"), ("post", "/api/tts"),
    ("get", "/api/sessions/abc/summary"), ("post", "/api/sessions/abc/summary"),
    ("get", "/api/sessions/abc/insights"), ("post", "/api/sessions/abc/insights"),
    ("get", "/api/documents"), ("post", "/api/documents"), ("get", "/api/documents/abc"),
    ("delete", "/api/documents/abc"), ("post", "/api/documents/search"),
    ("get", "/api/memories"), ("post", "/api/memories"), ("delete", "/api/memories"),
    ("put", "/api/memories/abc"), ("delete", "/api/memories/abc"),
    ("put", "/api/memories/settings"), ("get", "/api/usage"), ("get", "/api/auth/me"),
]


@pytest.mark.parametrize("method,url", PROTECTED)
def test_unauthenticated_requests_rejected(client, method, url):
    r = getattr(client, method)(url, json={})
    assert r.status_code == 401
    assert r.get_json()["code"] == "auth_required"


@pytest.fixture()
def victim_data(client, auth):
    sid = send(client, auth, "my secret plan", context="mentor")["session_id"]
    client.post(f"/api/sessions/{sid}/summary", headers=auth)
    doc = client.post("/api/documents", headers=auth,
                      data={"file": (io.BytesIO(b"Confidential salary data: 90k"), "salary.txt")},
                      content_type="multipart/form-data").get_json()["document"]["_id"]
    mem = client.post("/api/memories", json={"content": "Victim lives in Pune"},
                      headers=auth).get_json()["memory"]["_id"]
    return {"session": sid, "document": doc, "memory": mem}


def test_cross_user_access_is_blocked(client, auth, other_auth, victim_data, database):
    sid, doc, mem = victim_data["session"], victim_data["document"], victim_data["memory"]
    h = other_auth
    checks = [
        client.get(f"/api/history/{sid}", headers=h),
        client.get(f"/api/sessions/{sid}", headers=h),
        client.put(f"/api/sessions/{sid}/rename", json={"title": "pwned"}, headers=h),
        client.delete(f"/api/sessions/{sid}", headers=h),
        client.get(f"/api/sessions/{sid}/summary", headers=h),
        client.post(f"/api/sessions/{sid}/summary", headers=h),
        client.post(f"/api/sessions/{sid}/insights", headers=h),
        client.post("/api/chat", json={"message": "hi", "session_id": sid}, headers=h),
        client.post("/api/chat/stream", json={"message": "hey", "session_id": sid}, headers=h),
        client.get(f"/api/documents/{doc}", headers=h),
        client.delete(f"/api/documents/{doc}", headers=h),
        client.post("/api/chat", json={"message": "salary?", "document_ids": [doc]}, headers=h),
        client.post("/api/documents/search", json={"query": "salary", "document_ids": [doc]},
                    headers=h),
        client.put(f"/api/memories/{mem}", json={"content": "x"}, headers=h),
        client.delete(f"/api/memories/{mem}", headers=h),
    ]
    assert [r.status_code for r in checks] == [404] * len(checks)

    # listings only show the caller's own data
    assert client.get("/api/sessions", headers=h).get_json() == []
    assert client.get("/api/documents", headers=h).get_json()["documents"] == []
    assert client.get("/api/memories", headers=h).get_json()["memories"] == []
    r = client.post("/api/documents/search", json={"query": "salary"}, headers=h)
    assert r.get_json()["results"] == []
    client.delete("/api/memories", headers=h)

    # victim's data is untouched
    s = database.chat_sessions.find_one()
    assert s["title"] != "pwned"
    assert database.documents.count_documents({}) == 1
    assert database.memories.count_documents({}) == 1
    assert database.messages.count_documents({"session_id": sid}) == 2


def test_other_user_memories_never_reach_prompt(client, auth, other_auth, victim_data, fake_llm):
    send(client, other_auth, "Where does someone live in Pune?")
    prompt = "\n".join(m["content"] for m in fake_llm.calls_for("chat")[-1]["messages"])
    assert "Victim lives in Pune" not in prompt


def test_invalid_ids_return_404_not_500(client, auth):
    for url in ["/api/history/123", "/api/history/zzzzzzzzzzzzzzzzzzzzzzzz",
                "/api/documents/%00", "/api/sessions/1/summary"]:
        assert client.get(url, headers=auth).status_code == 404, url
    r = client.post("/api/chat", json={"message": "x", "document_ids": "notalist"}, headers=auth)
    assert r.status_code == 400
    r = client.post("/api/chat", json={"message": "x", "document_ids": ["bad"]}, headers=auth)
    assert r.status_code == 404


def test_invalid_request_bodies(client, auth):
    r = client.post("/api/chat", data="{not json", content_type="application/json", headers=auth)
    assert r.status_code == 400
    r = client.post("/api/chat", json=["list"], headers=auth)
    assert r.status_code == 400
    r = client.put("/api/memories/settings", json={"enabled": 1}, headers=auth)
    assert r.status_code == 400


def test_token_for_deleted_or_forged_user(client, app):
    from flask_jwt_extended import create_access_token

    with app.app_context():
        token = create_access_token(identity="000000000000000000000000")
    h = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/sessions", headers=h).get_json() == []
    assert client.get("/api/auth/me", headers=h).status_code == 404


def test_token_signed_with_wrong_secret_rejected(client):
    import jwt as pyjwt

    forged = pyjwt.encode({"sub": "x", "type": "access", "fresh": False}, "wrong-secret-" * 4, "HS256")
    assert client.get("/api/sessions", headers={"Authorization": f"Bearer {forged}"}).status_code == 401


def test_errors_do_not_leak_internals(client, auth, fake_llm, monkeypatch):
    from services import chat_service

    def explode(*a, **k):
        raise RuntimeError("mongodb://admin:hunter2@db")

    monkeypatch.setattr(chat_service, "prepare_turn", explode)
    r = client.post("/api/chat", json={"message": "hi"}, headers=auth)
    assert r.status_code == 500
    assert "hunter2" not in r.get_data(as_text=True)


def test_no_secrets_in_frontend_source():
    root = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "src")
    pattern = re.compile(r"(gsk_[A-Za-z0-9]{10,}|ap2_[A-Za-z0-9-]{10,}|mongodb\+srv://\w+:\w+|"
                         r"GROQ_API_KEY|MURF_API_KEY|MONGO_URI|JWT_SECRET)")
    for folder, _, files in os.walk(root):
        for name in files:
            with open(os.path.join(folder, name), encoding="utf-8", errors="ignore") as fh:
                assert not pattern.search(fh.read()), name


def test_env_file_is_gitignored():
    path = os.path.join(os.path.dirname(__file__), "..", "..", ".gitignore")
    assert ".env" in open(path).read().split()


def test_responses_never_include_password_or_embeddings(client, auth, victim_data):
    bodies = [
        client.get("/api/auth/me", headers=auth).get_data(as_text=True),
        client.get("/api/memories", headers=auth).get_data(as_text=True),
        client.get("/api/documents", headers=auth).get_data(as_text=True),
        client.get(f"/api/history/{victim_data['session']}", headers=auth).get_data(as_text=True),
    ]
    for body in bodies:
        assert "password" not in body and "embedding\"" not in body and "user_id" not in body


def test_same_email_different_case_cannot_register_twice(client):
    register_and_login(client, "zed", "zed@example.com")
    r = client.post("/api/auth/register", json={"username": "zed2", "email": "ZED@example.com",
                                                "password": "secret123"})
    assert r.status_code == 409


def test_database_outage_returns_clean_503(client, monkeypatch):
    from pymongo.errors import ConfigurationError

    import routes.auth as auth_routes

    def broken():
        raise ConfigurationError("The DNS query name does not exist: _mongodb._tcp.x.mongodb.net.")

    monkeypatch.setattr(auth_routes, "get_db", broken)
    r = client.post("/api/auth/login", json={"email": "a@b.co", "password": "secret123"})
    assert r.status_code == 503
    assert r.get_json()["code"] == "database_unavailable"
    assert "mongodb.net" not in r.get_data(as_text=True)
