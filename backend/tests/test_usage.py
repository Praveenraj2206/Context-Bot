"""Feature 9: usage tracking, quotas, rate limiting."""

from tests.test_chat import send


def test_usage_is_tracked_per_user(client, auth, other_auth, database):
    send(client, auth, "hello world")
    r = client.get("/api/usage", headers=auth)
    assert r.status_code == 200
    body = r.get_json()
    assert body["today"]["requests"] == 1
    assert body["totals"]["llm_calls"] >= 2  # mood + reply (+ title)
    assert body["totals"]["tokens"] > 0
    features = {f["feature"] for f in body["by_feature"]}
    assert {"chat", "mood"} <= features
    assert len(body["daily"]) == 14
    other = client.get("/api/usage", headers=other_auth).get_json()
    assert other["totals"]["requests"] == 0


def test_failed_calls_are_recorded(client, auth, fake_llm, database):
    fake_llm.fail = True
    client.post("/api/chat", json={"message": "hi"}, headers=auth)
    assert database.usage_events.count_documents({"type": "llm", "success": False}) >= 1


def test_per_minute_rate_limit(client, auth, limits):
    limits.RATE_LIMIT_CHAT_PER_MINUTE = 3
    codes = [client.post("/api/chat", json={"message": f"m{i}"}, headers=auth).status_code
             for i in range(4)]
    assert codes == [200, 200, 200, 429]
    r = client.post("/api/chat", json={"message": "again"}, headers=auth)
    assert r.headers.get("Retry-After")
    assert r.get_json()["code"] == "rate_limited"


def test_rate_limit_is_per_user(client, auth, other_auth, limits):
    limits.RATE_LIMIT_CHAT_PER_MINUTE = 1
    assert client.post("/api/chat", json={"message": "a"}, headers=auth).status_code == 200
    assert client.post("/api/chat", json={"message": "b"}, headers=auth).status_code == 429
    assert client.post("/api/chat", json={"message": "c"}, headers=other_auth).status_code == 200


def test_daily_request_quota(client, auth, limits):
    limits.DAILY_REQUEST_LIMIT = 2
    send(client, auth, "one")
    send(client, auth, "two")
    r = client.post("/api/chat", json={"message": "three"}, headers=auth)
    assert r.status_code == 429
    assert r.get_json()["code"] == "daily_request_limit"


def test_daily_token_quota(client, auth, limits):
    limits.DAILY_TOKEN_LIMIT = 100
    send(client, auth, "one")
    r = client.post("/api/chat/stream", json={"message": "two"}, headers=auth)
    assert r.status_code == 429
    assert r.get_json()["code"] == "daily_token_limit"


def test_duplicate_requests_rejected(client, auth):
    assert client.post("/api/chat", json={"message": "same"}, headers=auth).status_code == 200
    r = client.post("/api/chat", json={"message": "same"}, headers=auth)
    assert r.status_code == 429 and r.get_json()["code"] == "duplicate_request"


def test_heavy_endpoints_limited(client, auth, limits):
    limits.RATE_LIMIT_HEAVY_PER_MINUTE = 1
    sid = send(client, auth, "hello there")["session_id"]
    assert client.post(f"/api/sessions/{sid}/summary", headers=auth).status_code == 200
    assert client.post(f"/api/sessions/{sid}/insights", headers=auth).status_code == 429


def test_concurrent_stream_slot():
    import pytest

    from services import rate_limit
    from utils.http import ApiError

    rate_limit.reset()
    a = rate_limit.StreamSlot("u1", max_concurrent=1).acquire()
    with pytest.raises(ApiError):
        rate_limit.StreamSlot("u1", max_concurrent=1).acquire()
    a.release()
    rate_limit.StreamSlot("u1", max_concurrent=1).acquire().release()


def test_auth_endpoints_rate_limited(client, limits):
    limits.RATE_LIMIT_AUTH_PER_MINUTE = 3
    codes = [client.post("/api/auth/login", json={"email": "x@y.z", "password": "bad"}).status_code
             for _ in range(4)]
    assert codes[-1] == 429
