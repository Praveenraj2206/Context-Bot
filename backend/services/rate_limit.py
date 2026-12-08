"""In-process rate limiting (sliding window) + duplicate request protection.

State lives in memory, so limits apply per server process. That is enough
for a single Render/Gunicorn instance; the daily quotas in `usage.py` are
stored in MongoDB and therefore shared across processes.
"""

import hashlib
import threading
import time
from collections import defaultdict, deque
from functools import wraps

from flask_jwt_extended import get_jwt_identity

from utils.http import ApiError, client_ip

_lock = threading.Lock()
_hits = defaultdict(deque)
_recent_messages = {}
_active_streams = defaultdict(int)


def reset():
    """Clear all limiter state (tests)."""
    with _lock:
        _hits.clear()
        _recent_messages.clear()
        _active_streams.clear()


def hit(bucket, identity, limit, window=60):
    """Register one hit; raise 429 if `limit` hits already happened in `window` s."""
    if limit <= 0:
        return
    key = (bucket, identity)
    now = time.monotonic()
    with _lock:
        q = _hits[key]
        while q and now - q[0] >= window:
            q.popleft()
        if len(q) >= limit:
            retry = max(1, int(window - (now - q[0])) + 1)
            raise ApiError(
                "Too many requests. Please slow down and try again shortly.",
                429, "rate_limited", headers={"Retry-After": str(retry)}, retry_after=retry,
            )
        q.append(now)


def rate_limit(bucket, limit_getter, by="user", window=60):
    """Decorator. `limit_getter` is a callable so tests can change Config."""

    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            identity = get_jwt_identity() if by == "user" else client_ip()
            hit(bucket, identity or client_ip(), limit_getter(), window)
            return fn(*args, **kwargs)

        return wrapper

    return decorator


def check_duplicate(identity, text, window_seconds):
    """Reject the exact same message sent twice within a few seconds
    (double clicks, retry storms)."""
    digest = hashlib.sha256(text.strip().lower().encode("utf-8")).hexdigest()
    now = time.monotonic()
    with _lock:
        previous = _recent_messages.get(identity)
        if previous and previous[0] == digest and now - previous[1] < window_seconds:
            raise ApiError(
                "Duplicate message ignored. Please wait a moment before resending.",
                429, "duplicate_request",
            )
        _recent_messages[identity] = (digest, now)


class StreamSlot:
    """Allow a bounded number of simultaneous streams per user."""

    def __init__(self, identity, max_concurrent=2):
        self.identity = identity
        self.max = max_concurrent
        self.acquired = False

    def acquire(self):
        with _lock:
            if _active_streams[self.identity] >= self.max:
                raise ApiError(
                    "You already have a response in progress. Please wait for it to finish.",
                    429, "stream_in_progress",
                )
            _active_streams[self.identity] += 1
            self.acquired = True
        return self

    def release(self):
        with _lock:
            if self.acquired:
                _active_streams[self.identity] = max(0, _active_streams[self.identity] - 1)
                self.acquired = False
