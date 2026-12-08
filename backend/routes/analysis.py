"""Conversation summaries and insights."""

from flask import Blueprint, jsonify
from flask_jwt_extended import get_jwt_identity, jwt_required

from config import Config
from services import analysis, llm, rate_limit, usage
from services.ownership import get_owned_session
from utils.http import ApiError, serialize

analysis_bp = Blueprint("analysis", __name__)

KINDS = {"summary": ("summaries", "summary", analysis.generate_summary),
         "insights": ("insights", "insights", analysis.generate_insights)}


def _get(kind, session_id):
    user_id = get_jwt_identity()
    session = get_owned_session(user_id, session_id)
    collection = KINDS[kind][0]
    doc = analysis.get_stored(collection, user_id, str(session["_id"]))
    return jsonify({kind: serialize(doc)}), 200


def _generate(kind, session_id):
    user_id = get_jwt_identity()
    session = get_owned_session(user_id, session_id)
    rate_limit.hit("heavy", user_id, Config.RATE_LIMIT_HEAVY_PER_MINUTE)
    usage.check_quota(user_id)
    usage.record_request(user_id, kind)
    try:
        doc = KINDS[kind][2](user_id, session)
    except llm.LLMError as exc:
        raise ApiError(exc.message, exc.status, exc.code)
    return jsonify({kind: serialize(doc)}), 200


@analysis_bp.route("/sessions/<session_id>/summary", methods=["GET"])
@jwt_required()
def get_summary(session_id):
    return _get("summary", session_id)


@analysis_bp.route("/sessions/<session_id>/summary", methods=["POST"])
@jwt_required()
def create_summary(session_id):
    return _generate("summary", session_id)


@analysis_bp.route("/sessions/<session_id>/insights", methods=["GET"])
@jwt_required()
def get_insights(session_id):
    return _get("insights", session_id)


@analysis_bp.route("/sessions/<session_id>/insights", methods=["POST"])
@jwt_required()
def create_insights(session_id):
    return _generate("insights", session_id)
