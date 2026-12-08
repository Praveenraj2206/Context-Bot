"""Feature 1: AI-based chat naming."""

from tests.test_chat import send


def test_provisional_then_final_title(client, auth, database, fake_llm):
    fake_llm.title = "Decorator Basics"
    sid = send(client, auth, "What is a decorator in Python?", context="coding")["session_id"]
    s = database.chat_sessions.find_one()
    assert s["title"] == "Decorator Basics"
    assert s["title_source"] == "ai_provisional"

    fake_llm.title = "Python Decorators and Caching"
    for i in range(2, 5):
        send(client, auth, f"question {i} about wraps", session_id=sid)
    assert database.chat_sessions.find_one()["title"] == "Decorator Basics"  # not every message
    assert len(fake_llm.calls_for("title")) == 1

    send(client, auth, "and lru_cache?", session_id=sid)  # 5th user message
    s = database.chat_sessions.find_one()
    assert s["title"] == "Python Decorators and Caching"
    assert s["title_source"] == "ai"
    title_prompt = fake_llm.calls_for("title")[-1]["messages"][0]["content"]
    assert "What is a decorator" in title_prompt and "and lru_cache?" in title_prompt

    send(client, auth, "one more", session_id=sid)
    assert len(fake_llm.calls_for("title")) == 2  # never regenerated afterwards

    sidebar = client.get("/api/sessions", headers=auth).get_json()
    assert sidebar[0]["title"] == "Python Decorators and Caching"


def test_user_rename_is_never_overwritten(client, auth, database, fake_llm):
    sid = send(client, auth, "hello")["session_id"]
    client.put(f"/api/sessions/{sid}/rename", json={"title": "My chat"}, headers=auth)
    for i in range(5):
        send(client, auth, f"msg {i}", session_id=sid)
    assert database.chat_sessions.find_one()["title"] == "My chat"


def test_generic_ai_title_is_rejected(client, auth, database, fake_llm):
    fake_llm.title = '"New Chat"'
    send(client, auth, "Plan a vegetable garden layout")
    s = database.chat_sessions.find_one()
    assert s["title"] != "New Chat"
    assert s["title"].startswith("Plan a vegetable garden")  # heuristic fallback, retried later
    assert s["title_source"] == "heuristic"


def test_title_failure_does_not_break_chat(client, auth, database, fake_llm, monkeypatch):
    from services import llm, titles

    def boom(*a, **k):
        raise llm.LLMError()

    monkeypatch.setattr(titles, "generate_title", boom)
    body = send(client, auth, "Explain recursion simply")
    assert body["reply"]
    assert database.chat_sessions.find_one()["title"].startswith("Explain recursion")


def test_legacy_v1_static_titles_get_upgraded(client, auth, database):
    from datetime import datetime

    user_id = database.users.find_one()["_id"]
    sid = database.chat_sessions.insert_one({
        "user_id": str(user_id), "title": "💻 Coding Help", "context": "coding",
        "created_at": datetime.utcnow(), "updated_at": datetime.utcnow()}).inserted_id
    send(client, auth, "binary search bug", session_id=str(sid))
    assert database.chat_sessions.find_one({"_id": sid})["title"] == "Python Decorators Explained"


def test_clean_title_rules():
    from services.titles import clean_title, heuristic_title

    assert clean_title('Title: "Budget Planning Tips".') == "Budget Planning Tips"
    assert clean_title("untitled") is None
    assert clean_title("") is None
    assert len(clean_title("one two three four five six seven eight nine ten").split()) == 8
    assert heuristic_title("") == "Quick question"
    assert heuristic_title("hi") == "Hi"
