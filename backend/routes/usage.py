"""Usage dashboard data."""

from flask import Blueprint, jsonify
from flask_jwt_extended import get_jwt_identity, jwt_required

from services import usage

usage_bp = Blueprint("usage", __name__)


@usage_bp.route("/usage", methods=["GET"])
@jwt_required()
def get_usage():
    return jsonify(usage.usage_summary(get_jwt_identity())), 200
