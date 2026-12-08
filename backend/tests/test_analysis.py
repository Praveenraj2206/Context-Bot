"""Features 2 & 3: summaries and insights."""

from datetime import datetime, timedelta

from tests.test_chat import send


def _chat(client, auth):
    sid = send(client, auth, "How do Python decorators work?", context="coding")["session_id"]
    send(client, auth, "Show me functools.wraps", session_id=sid)
    return sid


def test_summary_generate_store_and_stale_flag(client, auth, database, fake_llm):
    sid = _chat(client, auth)
    r = client.get(f"/api/sessions/{sid}/summary", headers=auth)
    assert r.status_code == 200 and r.get_json()["summary"] is None

    r = client.post(f"/api/sessions/{sid}/summary", headers=auth)
    assert r.status_code == 200
    summary = r.get_json()["summary"]
    assert summary["summary"]["overview"].startswith("The user asked")
    assert summary["summary"]["key_points"]
    assert summary["is_stale"] is False
    prompt = fake_llm.calls_for("summary")[-1]["messages"][0]["content"]
    assert "functools.wraps" in prompt  # built from the real conversation history

    assert database.summaries.count_documents({"session_id": sid}) == 1
    send(client, auth, "one more question", session_id=sid)
    stored = client.get(f"/api/sessions/{sid}/summary", headers=auth).get_json()["summary"]
    assert stored["is_stale"] is True

    client.post(f"/api/sessions/{sid}/summary", headers=auth)  # refresh = upsert
    assert database.summaries.count_documents({"session_id": sid}) == 1


def test_long_conversation_is_condensed(client, auth, database, fake_llm):
    sid = send(client, auth, "start")["session_id"]
    base = datetime.utcnow()
    for i in range(40):
        database.messages.insert_one({"session_id": sid, "user_id": "x", "role": "user",
                                      "content": f"message {i} " + "lorem ipsum " * 100,
                                      "timestamp": base + timedelta(seconds=i)})
    r = client.post(f"/api/sessions/{sid}/summary", headers=auth)
    assert r.status_code == 200
    notes_calls = fake_llm.calls_for("notes")
    assert len(notes_calls) >= 3
    for call in fake_llm.calls:
        assert len(call["messages"][0]["content"]) < 30000  # every request stays bounded


def test_empty_conversation(client, auth):
    sid = client.post("/api/sessions", json={}, headers=auth).get_json()["session_id"]
    r = client.post(f"/api/sessions/{sid}/summary", headers=auth)
    assert r.status_code == 400
    assert r.get_json()["code"] == "empty_conversation"


def test_insights(client, auth, fake_llm):
    sid = _chat(client, auth)
    r = client.post(f"/api/sessions/{sid}/insights", headers=auth)
    assert r.status_code == 200
    ins = r.get_json()["insights"]["insights"]
    assert ins["main_topic"] == "Python decorators"
    assert ins["subtopics"] == ["closures", "functools.wraps"]
    assert set(ins) == {"main_topic", "user_intent", "subtopics", "key_points", "conclusions",
                        "direction", "tone"}
    assert client.get(f"/api/sessions/{sid}/insights", headers=auth).get_json()["insights"]


def test_insights_malformed_output(client, auth, fake_llm, monkeypatch):
    sid = _chat(client, auth)
    monkeypatch.setattr(fake_llm, "_reply", lambda kind, m: "not json at all")
    r = client.post(f"/api/sessions/{sid}/insights", headers=auth)
    assert r.status_code == 502
    assert r.get_json()["code"] == "ai_bad_output"


def test_insights_sanitises_types(client, auth, fake_llm, monkeypatch):
    sid = _chat(client, auth)
    original = fake_llm._reply

    def weird(kind, m):
        if kind == "insights":
            return '{"main_topic": 5, "subtopics": "x", "key_points": [{"text": "a"}, "", 3]}'
        return original(kind, m)

    monkeypatch.setattr(fake_llm, "_reply", weird)
    ins = client.post(f"/api/sessions/{sid}/insights", headers=auth).get_json()["insights"]
    assert ins["insights"]["main_topic"] == ""
    assert ins["insights"]["subtopics"] == []
    assert ins["insights"]["key_points"] == ["a"]
