"""Chat sessions, messages, streaming, guest chat and text-to-speech."""

import json
import logging

from flask import Blueprint, Response, jsonify, stream_with_context
from flask_jwt_extended import get_jwt_identity, jwt_required

from config import Config
from db import get_db
from models.chat import create_chat_session
from services import chat_service, llm, rate_limit, usage
from services.ownership import get_owned_session
from services.prompts import VALID_CONTEXTS, VALID_FORMATS
from services.retrieval import public_sources
from utils.http import ApiError, get_str, guest_identity, json_body, serialize
from utils.murf import generate_speech, strip_markdown

log = logging.getLogger(__name__)
chat_bp = Blueprint("chat", __name__)

_chat_limit = lambda: Config.RATE_LIMIT_CHAT_PER_MINUTE  # noqa: E731
_heavy_limit = lambda: Config.RATE_LIMIT_HEAVY_PER_MINUTE  # noqa: E731
_guest_limit = lambda: Config.RATE_LIMIT_GUEST_PER_MINUTE  # noqa: E731


# ── Sessions ──────────────────────────────────────────────────────────────────

@chat_bp.route("/sessions", methods=["GET"])
@jwt_required()
def get_sessions():
    user_id = get_jwt_identity()
    sessions = get_db().chat_sessions.find({"user_id": user_id}).sort("updated_at", -1).limit(200)
    return jsonify([serialize(s) for s in sessions]), 200


@chat_bp.route("/sessions", methods=["POST"])
@jwt_required()
def create_session():
    user_id = get_jwt_identity()
    data = json_body()
    context = data.get("context", "generic")
    if context not in VALID_CONTEXTS:
        context = "generic"
    title = get_str(data, "title", default="New Chat", max_len=80) or "New Chat"
    session = create_chat_session(user_id=user_id, title=title, context=context)
    if title != "New Chat":
        session["title_source"] = "user"
    result = get_db().chat_sessions.insert_one(session)
    return jsonify({"session_id": str(result.inserted_id), "title": title,
                    "context": context}), 201


@chat_bp.route("/sessions/<session_id>", methods=["GET"])
@jwt_required()
def get_session(session_id):
    session = get_owned_session(get_jwt_identity(), session_id)
    return jsonify(serialize(session)), 200


@chat_bp.route("/history/<session_id>", methods=["GET"])
@jwt_required()
def get_history(session_id):
    user_id = get_jwt_identity()
    session = get_owned_session(user_id, session_id)  # V1 had no ownership check here
    messages = get_db().messages.find(
        {"session_id": str(session["_id"])}, {"user_id": 0}).sort("timestamp", 1)
    return jsonify({"messages": [serialize(m) for m in messages],
                    "session": serialize(session)}), 200


@chat_bp.route("/sessions/<session_id>", methods=["DELETE"])
@jwt_required()
def delete_session(session_id):
    user_id = get_jwt_identity()
    session = get_owned_session(user_id, session_id)
    sid = str(session["_id"])
    db = get_db()
    db.messages.delete_many({"session_id": sid, "user_id": user_id})
    db.summaries.delete_many({"session_id": sid, "user_id": user_id})
    db.insights.delete_many({"session_id": sid, "user_id": user_id})
    db.chat_sessions.delete_one({"_id": session["_id"], "user_id": user_id})
    return jsonify({"message": "Session deleted"}), 200


@chat_bp.route("/sessions/<session_id>/rename", methods=["PUT"])
@jwt_required()
def rename_session(session_id):
    user_id = get_jwt_identity()
    session = get_owned_session(user_id, session_id)
    new_title = get_str(json_body(), "title", required=True, max_len=80, label="Title")
    get_db().chat_sessions.update_one(
        {"_id": session["_id"], "user_id": user_id},
        {"$set": {"title": new_title, "title_source": "user"}})
    return jsonify({"message": "Session renamed", "title": new_title}), 200


# ── Chat (non-streaming, V1 compatible) ───────────────────────────────────────

def _begin_request(user_id, data):
    rate_limit.hit("chat", user_id, _chat_limit())
    usage.check_quota(user_id)
    # Validate first (cheap, no AI call) so a rejected request never blocks a corrected retry.
    message = chat_service.parse_request(user_id, data)[0]
    rate_limit.check_duplicate(user_id, message, Config.DUPLICATE_WINDOW_SECONDS)


@chat_bp.route("/chat", methods=["POST"])
@jwt_required()
def chat():
    user_id = get_jwt_identity()
    data = json_body()
    _begin_request(user_id, data)
    turn = chat_service.prepare_turn(user_id, data)
    usage.record_request(user_id, "rag_chat" if turn.document_ids else "chat")
    try:
        reply = llm.complete(turn.prompt_messages, user_id=user_id, feature="chat")
    except llm.LLMError as exc:
        raise ApiError(exc.message, exc.status, exc.code)
    sources = chat_service.finalize_turn(turn, reply)
    extra = chat_service.post_process(turn)
    session = get_db().chat_sessions.find_one({"_id": turn.session["_id"]})
    return jsonify({
        "reply": reply,
        "mood": turn.mood,
        "context": turn.context,
        "format": turn.response_format,
        "session_id": turn.session_id,
        "title": session.get("title"),
        "sources": sources,
        "memories_used": len(turn.memories),
        "memories_added": extra["memories_added"],
    }), 200


# ── Chat streaming (Server-Sent Events over POST) ─────────────────────────────

def _sse(event, payload):
    return f"event: {event}\ndata: {json.dumps(payload, default=str)}\n\n"


@chat_bp.route("/chat/stream", methods=["POST"])
@jwt_required()
def chat_stream():
    user_id = get_jwt_identity()
    data = json_body()
    _begin_request(user_id, data)
    slot = rate_limit.StreamSlot(user_id).acquire()
    try:
        turn = chat_service.prepare_turn(user_id, data)
    except Exception:
        slot.release()
        raise
    usage.record_request(user_id, "rag_chat" if turn.document_ids else "chat")

    def generate():
        parts = []
        completed = False
        try:
            if turn.session is None:
                chat_service.ensure_session(turn)
            yield _sse("meta", {
                "session_id": turn.session_id,
                "context": turn.context,
                "format": turn.response_format,
                "mood": turn.mood,
                "title": turn.session.get("title"),
                "is_new_session": turn.is_new_session,
                "memories_used": len(turn.memories),
                "sources": public_sources(turn.sources),
            })
            try:
                for delta in llm.stream(turn.prompt_messages, user_id=user_id, feature="chat"):
                    parts.append(delta)
                    yield _sse("delta", {"text": delta})
            except llm.LLMError as exc:
                if parts:
                    chat_service.finalize_turn(turn, "".join(parts), interrupted=True)
                elif turn.is_new_session:
                    get_db().chat_sessions.delete_one({"_id": turn.session["_id"]})
                yield _sse("error", {"error": exc.message, "code": exc.code,
                                     "partial_saved": bool(parts)})
                return
            reply = "".join(parts).strip() or "I couldn't generate a response. Please try again."
            chat_service.finalize_turn(turn, reply)
            completed = True
            yield _sse("done", {"session_id": turn.session_id})
            extra = chat_service.post_process(turn)
            if extra["title"]:
                yield _sse("title", {"session_id": turn.session_id, "title": extra["title"]})
            if extra["memories_added"]:
                yield _sse("memory", {"added": extra["memories_added"]})
            yield _sse("end", {})
        except GeneratorExit:
            # Client disconnected: keep whatever was generated so history stays consistent.
            if not completed and parts:
                try:
                    chat_service.finalize_turn(turn, "".join(parts), interrupted=True)
                except Exception as exc:
                    log.warning("could not save interrupted reply: %s", exc)
            raise
        except Exception:
            log.exception("stream failed")
            yield _sse("error", {"error": "Something went wrong while generating the reply.",
                                 "code": "stream_failed"})
        finally:
            slot.release()

    return Response(stream_with_context(generate()), mimetype="text/event-stream", headers={
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        "Connection": "keep-alive",
    })


# ── Guest chat (no account; strictly rate limited) ────────────────────────────

@chat_bp.route("/guest-chat", methods=["POST"])
def guest_chat():
    identity = guest_identity()
    rate_limit.hit("guest", identity, _guest_limit())
    rate_limit.hit("guest_day", identity, Config.GUEST_DAILY_LIMIT, window=86400)
    data = json_body()
    message = get_str(data, "message", required=True, max_len=1000, label="Message")
    context = data.get("context", "generic")
    if context not in VALID_CONTEXTS:
        context = "generic"
    fmt = data.get("format") or "normal"
    if fmt not in VALID_FORMATS:
        fmt = "normal"
    mood = chat_service.detect_mood(message, identity)
    try:
        reply = chat_service.guest_reply(message, context, fmt, identity)
    except llm.LLMError as exc:
        raise ApiError(exc.message, exc.status, exc.code)
    return jsonify({"reply": reply, "mood": mood, "context": context}), 200


# ── Text-to-speech (Murf, unchanged behaviour + limits) ───────────────────────

@chat_bp.route("/tts", methods=["POST"])
@jwt_required()
def text_to_speech():
    user_id = get_jwt_identity()
    rate_limit.hit("tts", user_id, _heavy_limit() * 2)
    data = json_body()
    text = strip_markdown(get_str(data, "text", required=True, label="Text"))
    if not text:
        raise ApiError("Text required", 400, "missing_field")
    text = text[:Config.TTS_MAX_CHARS]
    context = data.get("context", "generic")
    usage.record_request(user_id, "tts")
    audio_url = generate_speech(text, context)
    if not audio_url:
        return jsonify({"error": "Voice generation is temporarily unavailable.",
                        "code": "tts_unavailable"}), 503
    return jsonify({"audio_url": audio_url}), 200
