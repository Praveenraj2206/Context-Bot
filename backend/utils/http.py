"""HTTP helpers shared by every blueprint: errors, input parsing, identity."""

import hashlib

from bson import ObjectId
from bson.errors import InvalidId
from flask import jsonify, request


class ApiError(Exception):
    """An error that is safe to show to the client."""

    def __init__(self, message, status=400, code="bad_request", headers=None, **extra):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.headers = headers or {}
        self.extra = extra

    def to_response(self):
        body = {"error": self.message, "code": self.code, **self.extra}
        response = jsonify(body)
        response.status_code = self.status
        for key, value in self.headers.items():
            response.headers[key] = value
        return response


def not_found(what="Resource"):
    return ApiError(f"{what} not found", 404, "not_found")


def parse_object_id(value, what="Resource"):
    """Convert a client-supplied id to ObjectId.

    Invalid ids are reported as 404 (V1 crashed with a 500), so a caller can
    never tell an invalid id apart from somebody else's id.
    """
    if isinstance(value, ObjectId):
        return value
    try:
        return ObjectId(str(value))
    except (InvalidId, TypeError):
        raise not_found(what)


def json_body():
    """Return the JSON body as a dict, or raise a clean 400."""
    data = request.get_json(silent=True)
    if data is None:
        return {}
    if not isinstance(data, dict):
        raise ApiError("Request body must be a JSON object", 400, "invalid_body")
    return data


def get_str(data, key, default="", max_len=None, required=False, label=None):
    value = data.get(key, default)
    if value is None:
        value = default
    if not isinstance(value, str):
        raise ApiError(f"'{key}' must be a string", 400, "invalid_field")
    value = value.strip()
    if required and not value:
        raise ApiError(f"{label or key.capitalize()} is required", 400, "missing_field")
    if max_len and len(value) > max_len:
        raise ApiError(
            f"{label or key.capitalize()} is too long (max {max_len} characters)",
            400,
            "too_long",
        )
    return value


def client_ip():
    forwarded = request.headers.get("X-Forwarded-For", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.remote_addr or "unknown"


def guest_identity():
    """A non-reversible identifier for an anonymous visitor."""
    digest = hashlib.sha256(client_ip().encode("utf-8")).hexdigest()[:16]
    return f"guest:{digest}"


def serialize(doc, drop=("user_id",)):
    """Make a Mongo document JSON friendly (ObjectId → str, datetimes → ISO)."""
    if doc is None:
        return None
    out = {}
    for key, value in doc.items():
        if key in drop:
            continue
        out[key] = _convert(value)
    return out


def _convert(value):
    from datetime import datetime

    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat() + ("Z" if value.tzinfo is None else "")
    if isinstance(value, list):
        return [_convert(v) for v in value]
    if isinstance(value, dict):
        return {k: _convert(v) for k, v in value.items()}
    return value
