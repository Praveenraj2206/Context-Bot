"""Document upload / management for RAG."""

from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from config import Config
from db import get_db
from services import documents, rate_limit, usage
from services.ownership import get_owned_document, owned_document_ids
from services.retrieval import public_sources, retrieve_chunks
from utils.http import ApiError, get_str, json_body, serialize

documents_bp = Blueprint("documents", __name__)


def _public(doc):
    return serialize(doc)


@documents_bp.route("/documents", methods=["GET"])
@jwt_required()
def list_documents():
    user_id = get_jwt_identity()
    docs = get_db().documents.find({"user_id": user_id}).sort("created_at", -1)
    return jsonify({"documents": [_public(d) for d in docs],
                    "limits": {"max_mb": Config.MAX_UPLOAD_MB,
                               "max_documents": Config.MAX_DOCUMENTS_PER_USER,
                               "types": sorted(documents.ALLOWED_EXTENSIONS)}}), 200


@documents_bp.route("/documents", methods=["POST"])
@jwt_required()
def upload_document():
    user_id = get_jwt_identity()
    rate_limit.hit("upload", user_id, Config.RATE_LIMIT_HEAVY_PER_MINUTE)
    file = request.files.get("file")
    if file is None:
        raise ApiError("No file uploaded (use the 'file' form field)", 400, "no_file")
    data = file.read(Config.MAX_UPLOAD_MB * 1024 * 1024 + 1)
    usage.record_request(user_id, "document_upload")
    doc = documents.ingest(user_id, file.filename, data)
    return jsonify({"document": _public(doc)}), 201


@documents_bp.route("/documents/<document_id>", methods=["GET"])
@jwt_required()
def get_document(document_id):
    user_id = get_jwt_identity()
    doc = get_owned_document(user_id, document_id)
    preview = [c["text"] for c in get_db().document_chunks.find(
        {"document_id": doc["_id"], "user_id": user_id}, {"text": 1}
    ).sort("chunk_index", 1).limit(2)]
    out = _public(doc)
    out["preview"] = "\n\n".join(preview)[:1500]
    return jsonify({"document": out}), 200


@documents_bp.route("/documents/<document_id>", methods=["DELETE"])
@jwt_required()
def delete_document(document_id):
    user_id = get_jwt_identity()
    doc = get_owned_document(user_id, document_id)
    db = get_db()
    db.document_chunks.delete_many({"document_id": doc["_id"], "user_id": user_id})
    db.documents.delete_one({"_id": doc["_id"], "user_id": user_id})
    return jsonify({"message": "Document deleted"}), 200


@documents_bp.route("/documents/search", methods=["POST"])
@jwt_required()
def search_documents():
    """Retrieval only (no LLM call): shows which passages match a query."""
    user_id = get_jwt_identity()
    rate_limit.hit("search", user_id, Config.RATE_LIMIT_CHAT_PER_MINUTE)
    data = json_body()
    query = get_str(data, "query", required=True, max_len=1000, label="Query")
    ids = owned_document_ids(user_id, data.get("document_ids") or [])
    results = retrieve_chunks(user_id, query, ids or None, top_k=Config.RAG_TOP_K)
    return jsonify({"results": public_sources(results)}), 200
