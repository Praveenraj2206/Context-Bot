"""Chat, sessions, history, themes, formats, streaming, guest chat, TTS."""

from datetime import datetime, timedelta

import pytest

from config import Config
from tests.conftest import parse_sse


def send(client, auth, message, **extra):
    r = client.post("/api/chat", json={"message": message, **extra}, headers=auth)
    assert r.status_code == 200, r.get_json()
    return r.get_json()


def test_chat_creates_session_and_history(client, auth, database):
    body = send(client, auth, "How do I reverse a list in Python?", context="coding")
    assert body["reply"].startswith("Here is a helpful answer")
    assert body["context"] == "coding"
    sid = body["session_id"]
    sessions = client.get("/api/sessions", headers=auth).get_json()
    assert [s["_id"] for s in sessions] == [sid]
    history = client.get(f"/api/history/{sid}", headers=auth).get_json()["messages"]
    assert [m["role"] for m in history] == ["user", "assistant"]
    assert history[0]["mood"] in ("neutral", "happy")
    assert "user_id" not in history[0]


def test_theme_prompt_is_used_and_locked_per_session(client, auth, fake_llm):
    body = send(client, auth, "Explain the Pythagorean theorem", context="math")
    system = fake_llm.calls_for("chat")[-1]["messages"][0]["content"]
    assert "mathematics tutor" in system
    # context cannot be switched inside an existing conversation
    body2 = send(client, auth, "and now?", context="love", session_id=body["session_id"])
    assert body2["context"] == "math"
    assert "mathematics tutor" in fake_llm.calls_for("chat")[-1]["messages"][0]["content"]


def test_unknown_context_falls_back_to_generic(client, auth):
    assert send(client, auth, "hi there", context="hacker")["context"] == "generic"


def test_history_window_uses_latest_messages(client, auth, database, fake_llm, limits):
    """V1 bug: .sort(asc).limit(20) sent the OLDEST messages to the model."""
    limits.HISTORY_WINDOW = 4
    body = send(client, auth, "first message")
    sid = body["session_id"]
    base = datetime.utcnow() - timedelta(hours=1)
    for i in range(10):
        database.messages.insert_one({"user_id": "x", "session_id": sid, "role": "user",
                                      "content": f"old-{i}", "timestamp": base + timedelta(minutes=i)})
    database.messages.insert_one({"user_id": "x", "session_id": sid, "role": "user",
                                  "content": "newest-context", "timestamp": datetime.utcnow()})
    send(client, auth, "follow up", session_id=sid)
    sent = [m["content"] for m in fake_llm.calls_for("chat")[-1]["messages"][1:-1]]
    assert len(sent) == 4
    assert "newest-context" in sent
    assert "old-0" not in sent


def test_message_validation(client, auth, limits):
    assert client.post("/api/chat", json={"message": "   "}, headers=auth).status_code == 400
    assert client.post("/api/chat", json={}, headers=auth).status_code == 400
    assert client.post("/api/chat", json={"message": 42}, headers=auth).status_code == 400
    r = client.post("/api/chat", json={"message": "x" * (Config.MAX_MESSAGE_CHARS + 1)},
                    headers=auth)
    assert r.status_code == 400
    r = client.post("/api/chat", json={"message": "hi", "format": "poem"}, headers=auth)
    assert r.status_code == 400


@pytest.mark.parametrize("fmt,needle", [
    ("bullets", "bullet list"), ("paragraph", "prose paragraphs"),
    ("table", "Markdown table"), ("steps", "step-by-step"),
])
def test_response_format_instructions(client, auth, fake_llm, fmt, needle):
    body = send(client, auth, f"Compare cats and dogs {fmt}", format=fmt)
    assert body["format"] == fmt
    system = fake_llm.calls_for("chat")[-1]["messages"][0]["content"]
    assert needle in system


def test_normal_format_is_default(client, auth, fake_llm):
    body = send(client, auth, "hello there friend")
    assert body["format"] == "normal"
    assert "RESPONSE FORMAT" not in fake_llm.calls_for("chat")[-1]["messages"][0]["content"]


def test_rename_and_delete_session_cascade(client, auth, database):
    sid = send(client, auth, "Tell me about solar panels", context="environment")["session_id"]
    client.post(f"/api/sessions/{sid}/summary", headers=auth)
    r = client.put(f"/api/sessions/{sid}/rename", json={"title": "Solar"}, headers=auth)
    assert r.status_code == 200
    assert database.chat_sessions.find_one()["title_source"] == "user"
    assert client.put(f"/api/sessions/{sid}/rename", json={"title": ""},
                      headers=auth).status_code == 400
    assert client.delete(f"/api/sessions/{sid}", headers=auth).status_code == 200
    assert database.messages.count_documents({"session_id": sid}) == 0
    assert database.summaries.count_documents({"session_id": sid}) == 0
    assert client.get(f"/api/history/{sid}", headers=auth).status_code == 404


def test_create_session_endpoint(client, auth):
    r = client.post("/api/sessions", json={"context": "robotics"}, headers=auth)
    assert r.status_code == 201
    assert r.get_json()["context"] == "robotics"


def test_provider_failure_returns_clean_error(client, auth, fake_llm, database):
    fake_llm.fail = True
    r = client.post("/api/chat", json={"message": "hello?"}, headers=auth)
    assert r.status_code == 503
    body = r.get_json()
    assert "error" in body and "provider down" not in body["error"]
    assert database.chat_sessions.count_documents({}) == 0  # nothing half-saved


def test_missing_groq_key_reports_not_configured(client, auth):
    from services import llm

    llm.set_provider(llm.GroqProvider())
    r = client.post("/api/chat", json={"message": "hello?"}, headers=auth)
    assert r.status_code == 503
    assert r.get_json()["code"] == "ai_not_configured"


# ── Streaming ────────────────────────────────────────────────────────────────

def stream(client, auth, **payload):
    r = client.post("/api/chat/stream", json=payload, headers=auth)
    return r, parse_sse(r.get_data(as_text=True))


def test_streaming_events_and_persistence(client, auth, database):
    r, events = stream(client, auth, message="Give me a robotics project idea",
                       context="robotics", format="steps")
    assert r.status_code == 200
    assert r.mimetype == "text/event-stream"
    kinds = [e for e, _ in events]
    assert kinds[0] == "meta"
    assert kinds.count("delta") > 3
    assert "done" in kinds and kinds[-1] == "end"
    meta = events[0][1]
    assert meta["context"] == "robotics" and meta["format"] == "steps"
    text = "".join(d["text"] for e, d in events if e == "delta")
    saved = database.messages.find_one({"role": "assistant"})
    assert saved["content"] == text.strip()
    assert saved["format"] == "steps"
    usage_event = database.usage_events.find_one({"type": "llm", "feature": "chat"})
    assert usage_event["total_tokens"] > 80 and usage_event["estimated"] is False


def test_streaming_continues_existing_session(client, auth, database):
    _, events = stream(client, auth, message="first")
    sid = events[0][1]["session_id"]
    _, events = stream(client, auth, message="second", session_id=sid)
    assert events[0][1]["session_id"] == sid
    assert database.messages.count_documents({"session_id": sid}) == 4


def test_streaming_interruption_saves_partial(client, auth, database, fake_llm):
    fake_llm.fail_stream_after = 3
    r, events = stream(client, auth, message="tell me something long")
    kinds = [e for e, _ in events]
    assert kinds.count("delta") == 3
    assert kinds[-1] == "error"
    assert events[-1][1]["partial_saved"] is True
    saved = database.messages.find_one({"role": "assistant"})
    assert saved["interrupted"] is True


def test_streaming_failure_before_any_text_leaves_no_session(client, auth, database, fake_llm):
    fake_llm.fail = True
    _, events = stream(client, auth, message="hello")
    assert events[-1][0] == "error"
    assert database.chat_sessions.count_documents({}) == 0


def test_streaming_validation_errors_are_json(client, auth):
    r = client.post("/api/chat/stream", json={"message": ""}, headers=auth)
    assert r.status_code == 400 and r.is_json
    r = client.post("/api/chat/stream", json={"message": "x", "session_id": "nope"}, headers=auth)
    assert r.status_code == 404


# ── Guest + TTS ──────────────────────────────────────────────────────────────

def test_guest_chat(client):
    r = client.post("/api/guest-chat", json={"message": "hello", "context": "love"})
    assert r.status_code == 200
    body = r.get_json()
    assert body["context"] == "love" and body["reply"]
    assert client.post("/api/guest-chat", json={"message": ""}).status_code == 400


def test_guest_chat_rate_limited(client, limits):
    limits.RATE_LIMIT_GUEST_PER_MINUTE = 2
    codes = [client.post("/api/guest-chat", json={"message": f"hi {i}"}).status_code
             for i in range(3)]
    assert codes == [200, 200, 429]


def test_tts_requires_auth_and_strips_markdown(client, auth, monkeypatch):
    captured = {}

    def fake_speech(text, context):
        captured["text"], captured["context"] = text, context
        return "https://murf.example/audio.mp3"

    monkeypatch.setattr("routes.chat.generate_speech", fake_speech)
    assert client.post("/api/tts", json={"text": "hi"}).status_code == 401
    r = client.post("/api/tts", json={"text": "**Hello** [1]\n- item", "context": "love"},
                    headers=auth)
    assert r.status_code == 200
    assert r.get_json()["audio_url"].endswith(".mp3")
    assert captured["context"] == "love"
    assert "**" not in captured["text"] and "[1]" not in captured["text"]
    assert "Hello" in captured["text"] and "item" in captured["text"]
    assert client.post("/api/tts", json={"text": ""}, headers=auth).status_code == 400


def test_tts_unavailable_without_key(client, auth):
    r = client.post("/api/tts", json={"text": "hello"}, headers=auth)
    assert r.status_code == 503
