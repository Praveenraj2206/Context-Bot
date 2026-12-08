"""Feature 5: persistent conversation memory."""

from tests.conftest import parse_sse
from tests.test_chat import send


def test_memory_extracted_on_cue_and_used_in_new_chat(client, auth, database, fake_llm):
    send(client, auth, "Hi, my name is Asha and I'm learning Rust")
    mems = client.get("/api/memories", headers=auth).get_json()["memories"]
    contents = {m["content"] for m in mems}
    assert contents == {"User's name is Asha", "User is learning Rust"}
    assert all("embedding" not in m and "user_id" not in m for m in mems)

    # brand new conversation: relevant memory is injected into the system prompt
    send(client, auth, "Can you suggest a Rust project for me?")
    system = fake_llm.calls_for("chat")[-1]["messages"][0]["content"]
    assert "User is learning Rust" in system
    assert "User's name is Asha" in system  # importance 5 → included for new chats


def test_memory_not_extracted_for_every_message(client, auth, fake_llm, limits):
    limits.MEMORY_EXTRACT_EVERY = 3
    sid = send(client, auth, "what is 2+2")["session_id"]
    send(client, auth, "and 3+3", session_id=sid)
    assert len(fake_llm.calls_for("memory")) == 0
    send(client, auth, "and 4+4", session_id=sid)  # 3rd user message
    assert len(fake_llm.calls_for("memory")) == 1


def test_ordinary_messages_do_not_become_memories(client, auth, database):
    sid = send(client, auth, "what is 2+2")["session_id"]
    send(client, auth, "and 3+3", session_id=sid)
    send(client, auth, "and 4+4", session_id=sid)
    assert database.memories.count_documents({}) == 0


def test_duplicate_memories_are_merged(client, auth, database):
    send(client, auth, "my name is Asha")
    send(client, auth, "Remember: my name is Asha")
    assert database.memories.count_documents({}) == 1


def test_memory_crud(client, auth):
    r = client.post("/api/memories", json={"content": "Prefers concise answers",
                                           "category": "preference"}, headers=auth)
    assert r.status_code == 201
    mid = r.get_json()["memory"]["_id"]
    r = client.put(f"/api/memories/{mid}", json={"content": "Prefers very concise answers",
                                                 "importance": 9}, headers=auth)
    assert r.status_code == 200
    assert r.get_json()["memory"]["importance"] == 5
    assert client.put(f"/api/memories/{mid}", json={"category": "weird"},
                      headers=auth).status_code == 400
    assert client.post("/api/memories", json={"content": ""}, headers=auth).status_code == 400
    assert client.delete(f"/api/memories/{mid}", headers=auth).status_code == 200
    assert client.get("/api/memories", headers=auth).get_json()["memories"] == []
    client.post("/api/memories", json={"content": "a fact"}, headers=auth)
    client.post("/api/memories", json={"content": "another different thing"}, headers=auth)
    r = client.delete("/api/memories", headers=auth)
    assert r.get_json()["deleted"] == 2


def test_memory_can_be_disabled(client, auth, database, fake_llm):
    client.post("/api/memories", json={"content": "User is learning Rust"}, headers=auth)
    r = client.put("/api/memories/settings", json={"enabled": False}, headers=auth)
    assert r.status_code == 200
    send(client, auth, "my name is Asha, suggest a Rust project")
    assert "User is learning Rust" not in fake_llm.calls_for("chat")[-1]["messages"][0]["content"]
    assert len(fake_llm.calls_for("memory")) == 0
    assert client.get("/api/memories", headers=auth).get_json()["enabled"] is False
    assert client.put("/api/memories/settings", json={"enabled": "no"},
                      headers=auth).status_code == 400


def test_memory_with_streaming(client, auth):
    r = client.post("/api/chat/stream", json={"message": "my name is Asha"}, headers=auth)
    events = parse_sse(r.get_data(as_text=True))
    assert ("memory", {"added": 1}) in events


def test_irrelevant_memories_not_injected_in_ongoing_chat(client, auth, fake_llm):
    client.post("/api/memories", json={"content": "Allergic to peanuts", "importance": 2},
                headers=auth)
    sid = send(client, auth, "Explain quicksort")["session_id"]
    send(client, auth, "What is its time complexity in the worst case", session_id=sid)
    assert "peanuts" not in fake_llm.calls_for("chat")[-1]["messages"][0]["content"]
