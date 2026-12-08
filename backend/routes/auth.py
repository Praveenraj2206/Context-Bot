"""Registration, login and profile."""

import re

import bcrypt
from bson import ObjectId
from flask import Blueprint, jsonify
from flask_jwt_extended import create_access_token, get_jwt_identity, jwt_required
from pymongo.errors import DuplicateKeyError

from config import Config
from db import get_db
from models.user import create_user
from services import rate_limit
from utils.http import ApiError, client_ip, get_str, json_body, not_found

auth_bp = Blueprint("auth", __name__)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _auth_limit():
    rate_limit.hit("auth", client_ip(), Config.RATE_LIMIT_AUTH_PER_MINUTE)


@auth_bp.route("/register", methods=["POST"])
def register():
    _auth_limit()
    data = json_body()
    username = get_str(data, "username", required=True, max_len=40, label="Username")
    email = get_str(data, "email", required=True, max_len=254, label="Email").lower()
    password = data.get("password")
    if len(username) < 2:
        raise ApiError("Username must be at least 2 characters", 400, "invalid_username")
    if not EMAIL_RE.match(email):
        raise ApiError("Please enter a valid email address", 400, "invalid_email")
    if not isinstance(password, str) or len(password) < 6:
        raise ApiError("Password must be at least 6 characters", 400, "weak_password")
    if len(password.encode("utf-8")) > 72:  # bcrypt limit
        raise ApiError("Password is too long (max 72 bytes)", 400, "invalid_password")

    db = get_db()
    if db.users.find_one({"email": email}):
        return jsonify({"error": "User already exists", "code": "user_exists"}), 409

    hashed = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt())
    user = create_user(username, email, hashed)
    try:
        db.users.insert_one(user)
    except DuplicateKeyError:
        return jsonify({"error": "User already exists", "code": "user_exists"}), 409
    return jsonify({"message": "User registered successfully"}), 201


@auth_bp.route("/login", methods=["POST"])
def login():
    _auth_limit()
    data = json_body()
    email = get_str(data, "email", required=True, max_len=254, label="Email")
    password = data.get("password")
    if not isinstance(password, str) or not password:
        raise ApiError("Password is required", 400, "missing_field")

    db = get_db()
    # V1 stored emails as typed; V2 stores them lower-cased. Accept both.
    user = db.users.find_one({"email": {"$in": list({email, email.lower()})}})
    stored = user.get("password") if user else None
    if isinstance(stored, str):
        stored = stored.encode("utf-8")
    if not user or not stored or not bcrypt.checkpw(password.encode("utf-8"), stored):
        return jsonify({"error": "Invalid credentials", "code": "invalid_credentials"}), 401

    token = create_access_token(identity=str(user["_id"]))
    return jsonify({"token": token, "username": user["username"]}), 200


@auth_bp.route("/me", methods=["GET"])
@jwt_required()
def me():
    try:
        user = get_db().users.find_one({"_id": ObjectId(get_jwt_identity())}, {"password": 0})
    except Exception:
        user = None
    if not user:
        raise not_found("User")
    return jsonify({
        "id": str(user["_id"]),
        "username": user.get("username"),
        "email": user.get("email"),
        "created_at": user.get("created_at").isoformat() + "Z" if user.get("created_at") else None,
        "memory_enabled": user.get("memory_enabled", True),
    }), 200
