"""V1 regression: registration, login, authentication."""

from datetime import timedelta

import bcrypt
from flask_jwt_extended import create_access_token

from tests.conftest import register_and_login


def test_register_and_login(client):
    r = client.post("/api/auth/register",
                    json={"username": "bob", "email": "Bob@Example.com", "password": "pass1234"})
    assert r.status_code == 201
    r = client.post("/api/auth/login", json={"email": "bob@example.com", "password": "pass1234"})
    assert r.status_code == 200
    body = r.get_json()
    assert body["username"] == "bob" and body["token"]


def test_password_is_hashed(client, database):
    register_and_login(client, "carol")
    user = database.users.find_one({"email": "carol@example.com"})
    assert user["password"] != b"secret123"
    assert bcrypt.checkpw(b"secret123", user["password"])


def test_duplicate_registration(client):
    register_and_login(client, "dan")
    r = client.post("/api/auth/register",
                    json={"username": "dan2", "email": "DAN@example.com", "password": "secret123"})
    assert r.status_code == 409


def test_register_validation(client):
    cases = [
        {},
        {"username": "x", "email": "a@b.co", "password": "secret123"},
        {"username": "ok", "email": "not-an-email", "password": "secret123"},
        {"username": "ok", "email": "a@b.co", "password": "123"},
        {"username": "ok", "email": "a@b.co", "password": 123456},
        {"username": ["x"], "email": "a@b.co", "password": "secret123"},
    ]
    for body in cases:
        r = client.post("/api/auth/register", json=body)
        assert r.status_code == 400, body
        assert "error" in r.get_json()


def test_register_non_json_body(client):
    r = client.post("/api/auth/register", data="garbage", content_type="text/plain")
    assert r.status_code == 400
    r = client.post("/api/auth/register", json=["a", "b"])
    assert r.status_code == 400


def test_login_wrong_password(client):
    register_and_login(client, "erin")
    r = client.post("/api/auth/login", json={"email": "erin@example.com", "password": "nope"})
    assert r.status_code == 401
    r = client.post("/api/auth/login", json={"email": "ghost@example.com", "password": "nope"})
    assert r.status_code == 401
    r = client.post("/api/auth/login", json={"email": "erin@example.com"})
    assert r.status_code == 400


def test_v1_user_with_mixed_case_email_can_still_login(client, database):
    hashed = bcrypt.hashpw(b"legacy123", bcrypt.gensalt())
    database.users.insert_one({"username": "Legacy", "email": "Legacy@Mail.com",
                               "password": hashed})
    r = client.post("/api/auth/login", json={"email": "Legacy@Mail.com", "password": "legacy123"})
    assert r.status_code == 200


def test_me_endpoint(client, auth):
    r = client.get("/api/auth/me", headers=auth)
    assert r.status_code == 200
    body = r.get_json()
    assert body["username"] == "alice"
    assert "password" not in body
    assert body["memory_enabled"] is True


def test_missing_invalid_and_expired_tokens(client, app):
    assert client.get("/api/sessions").status_code == 401
    r = client.get("/api/sessions", headers={"Authorization": "Bearer not.a.jwt"})
    assert r.status_code == 401
    with app.app_context():
        expired = create_access_token(identity="abc", expires_delta=timedelta(seconds=-10))
    r = client.get("/api/sessions", headers={"Authorization": f"Bearer {expired}"})
    assert r.status_code == 401
    assert r.get_json()["code"] == "token_expired"


def test_token_lifetime_is_not_15_minutes(app):
    assert app.config["JWT_ACCESS_TOKEN_EXPIRES"] >= timedelta(hours=1)
