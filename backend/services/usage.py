"""API usage tracking and daily quotas.

Two kinds of events are stored in `usage_events`:
  * type="request": a user-initiated AI request (chat message, summary, upload…)
  * type="llm":     an individual call to the model provider, with token counts
"""

import logging
from datetime import datetime, timedelta

from config import Config
from db import get_db
from utils.http import ApiError

log = logging.getLogger(__name__)


def _start_of_day(now=None):
    now = now or datetime.utcnow()
    return datetime(now.year, now.month, now.day)


def record_request(user_id, feature):
    if not user_id:
        return
    try:
        get_db().usage_events.insert_one({
            "user_id": user_id,
            "type": "request",
            "feature": feature,
            "created_at": datetime.utcnow(),
        })
    except Exception as exc:
        log.warning("usage record failed: %s", exc)


def record_llm_call(user_id, feature, model, usage=None, success=True, error=None,
                    prompt_text="", completion_text=""):
    """Store token usage. When the provider does not report usage we store an
    estimate (≈4 characters per token) and flag it as estimated."""
    if not user_id:
        return
    usage = usage or {}
    estimated = not usage
    prompt_tokens = usage.get("prompt_tokens")
    completion_tokens = usage.get("completion_tokens")
    if prompt_tokens is None:
        prompt_tokens = max(1, len(prompt_text) // 4) if prompt_text else 0
    if completion_tokens is None:
        completion_tokens = len(completion_text) // 4 if completion_text else 0
    total = usage.get("total_tokens") or (prompt_tokens + completion_tokens)
    try:
        get_db().usage_events.insert_one({
            "user_id": user_id,
            "type": "llm",
            "feature": feature,
            "model": model,
            "prompt_tokens": int(prompt_tokens or 0),
            "completion_tokens": int(completion_tokens or 0),
            "total_tokens": int(total or 0),
            "estimated": estimated,
            "success": bool(success),
            "error": (str(error)[:300] if error else None),
            "created_at": datetime.utcnow(),
        })
    except Exception as exc:
        log.warning("usage record failed: %s", exc)


def _today_totals(user_id):
    since = _start_of_day()
    requests = get_db().usage_events.count_documents(
        {"user_id": user_id, "type": "request", "created_at": {"$gte": since}}
    )
    tokens = 0
    for event in get_db().usage_events.find(
        {"user_id": user_id, "type": "llm", "created_at": {"$gte": since}},
        {"total_tokens": 1},
    ):
        tokens += event.get("total_tokens", 0) or 0
    return requests, tokens


def check_quota(user_id, request_limit=None, token_limit=None):
    """Raise 429 when the user's daily allowance is spent."""
    request_limit = request_limit or Config.DAILY_REQUEST_LIMIT
    token_limit = token_limit or Config.DAILY_TOKEN_LIMIT
    requests, tokens = _today_totals(user_id)
    seconds_left = int((_start_of_day() + timedelta(days=1) - datetime.utcnow()).total_seconds())
    if requests >= request_limit:
        raise ApiError(
            f"Daily request limit reached ({request_limit}). It resets at midnight UTC.",
            429, "daily_request_limit", headers={"Retry-After": str(seconds_left)},
        )
    if tokens >= token_limit:
        raise ApiError(
            f"Daily token limit reached ({token_limit:,}). It resets at midnight UTC.",
            429, "daily_token_limit", headers={"Retry-After": str(seconds_left)},
        )


def usage_summary(user_id, days=14):
    db = get_db()
    today = _start_of_day()
    since = today - timedelta(days=days - 1)

    per_day = {}
    for i in range(days):
        day = (since + timedelta(days=i)).strftime("%Y-%m-%d")
        per_day[day] = {"date": day, "requests": 0, "tokens": 0}

    by_feature = {}
    totals = {"requests": 0, "llm_calls": 0, "tokens": 0, "prompt_tokens": 0,
              "completion_tokens": 0, "failed_calls": 0}
    today_totals = {"requests": 0, "tokens": 0}

    for event in db.usage_events.find({"user_id": user_id}):
        created = event.get("created_at") or today
        day_key = created.strftime("%Y-%m-%d")
        feature = event.get("feature", "other")
        bucket = by_feature.setdefault(feature, {"feature": feature, "requests": 0, "tokens": 0})
        if event.get("type") == "request":
            totals["requests"] += 1
            bucket["requests"] += 1
            if day_key in per_day:
                per_day[day_key]["requests"] += 1
            if created >= today:
                today_totals["requests"] += 1
        else:
            tokens = event.get("total_tokens", 0) or 0
            totals["llm_calls"] += 1
            totals["tokens"] += tokens
            totals["prompt_tokens"] += event.get("prompt_tokens", 0) or 0
            totals["completion_tokens"] += event.get("completion_tokens", 0) or 0
            if not event.get("success", True):
                totals["failed_calls"] += 1
            bucket["tokens"] += tokens
            if day_key in per_day:
                per_day[day_key]["tokens"] += tokens
            if created >= today:
                today_totals["tokens"] += tokens

    return {
        "today": today_totals,
        "limits": {
            "daily_requests": Config.DAILY_REQUEST_LIMIT,
            "daily_tokens": Config.DAILY_TOKEN_LIMIT,
            "chat_per_minute": Config.RATE_LIMIT_CHAT_PER_MINUTE,
            "heavy_per_minute": Config.RATE_LIMIT_HEAVY_PER_MINUTE,
        },
        "totals": totals,
        "by_feature": sorted(by_feature.values(), key=lambda b: -(b["requests"] + b["tokens"])),
        "daily": list(per_day.values()),
        "resets_at": (today + timedelta(days=1)).isoformat() + "Z",
    }
