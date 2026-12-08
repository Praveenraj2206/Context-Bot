"""Inspect and manage persistent memory."""

from datetime import datetime

from bson import ObjectId
from flask import Blueprint, jsonify
from flask_jwt_extended import get_jwt_identity, jwt_required

from db import get_db
from services import memory as memory_service
from services.embeddings import embed_texts
from services.ownership import get_owned_memory
from utils.http import ApiError, get_str, json_body, serialize

memory_bp = Blueprint("memory", __name__)


def _public(m):
    return serialize(m, drop=("user_id", "embedding", "embedding_model"))


@memory_bp.route("/memories", methods=["GET"])
@jwt_required()
def list_memories():
    user_id = get_jwt_identity()
    items = get_db().memories.find({"user_id": user_id}).sort("updated_at", -1)
    return jsonify({"memories": [_public(m) for m in items],
                    "enabled": memory_service.is_enabled(user_id),
                    "categories": list(memory_service.CATEGORIES)}), 200


@memory_bp.route("/memories", methods=["POST"])
@jwt_required()
def create_memory():
    user_id = get_jwt_identity()
    data = json_body()
    content = get_str(data, "content", required=True, max_len=memory_service.MAX_MEMORY_CHARS,
                      label="Memory")
    doc = memory_service.add_memory(user_id, content, data.get("category", "other"),
                                    data.get("importance", 4), source="manual")
    if not doc:
        raise ApiError("Memory limit reached", 409, "memory_limit")
    return jsonify({"memory": _public(doc)}), 201


@memory_bp.route("/memories/<memory_id>", methods=["PUT"])
@jwt_required()
def update_memory(memory_id):
    user_id = get_jwt_identity()
    mem = get_owned_memory(user_id, memory_id)
    data = json_body()
    updates = {"updated_at": datetime.utcnow()}
    if "content" in data:
        content = get_str(data, "content", required=True,
                          max_len=memory_service.MAX_MEMORY_CHARS, label="Memory")
        name, (vec,) = embed_texts([content])
        updates.update(content=content, embedding=vec, embedding_model=name)
    if "category" in data:
        if data["category"] not in memory_service.CATEGORIES:
            raise ApiError("Unknown category", 400, "invalid_category")
        updates["category"] = data["category"]
    if "importance" in data:
        try:
            updates["importance"] = max(1, min(5, int(data["importance"])))
        except (TypeError, ValueError):
            raise ApiError("Importance must be 1-5", 400, "invalid_importance")
    get_db().memories.update_one({"_id": mem["_id"], "user_id": user_id}, {"$set": updates})
    return jsonify({"memory": _public(get_db().memories.find_one({"_id": mem["_id"]}))}), 200


@memory_bp.route("/memories/<memory_id>", methods=["DELETE"])
@jwt_required()
def delete_memory(memory_id):
    user_id = get_jwt_identity()
    mem = get_owned_memory(user_id, memory_id)
    get_db().memories.delete_one({"_id": mem["_id"], "user_id": user_id})
    return jsonify({"message": "Memory deleted"}), 200


@memory_bp.route("/memories", methods=["DELETE"])
@jwt_required()
def clear_memories():
    user_id = get_jwt_identity()
    result = get_db().memories.delete_many({"user_id": user_id})
    return jsonify({"message": "All memories cleared", "deleted": result.deleted_count}), 200


@memory_bp.route("/memories/settings", methods=["PUT"])
@jwt_required()
def memory_settings():
    user_id = get_jwt_identity()
    enabled = json_body().get("enabled")
    if not isinstance(enabled, bool):
        raise ApiError("'enabled' must be true or false", 400, "invalid_field")
    get_db().users.update_one({"_id": ObjectId(user_id)}, {"$set": {"memory_enabled": enabled}})
    return jsonify({"enabled": enabled}), 200
