import logging
import os

from flask import Flask, jsonify
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from werkzeug.exceptions import HTTPException

from config import Config
from routes.analysis import analysis_bp
from routes.auth import auth_bp
from routes.chat import chat_bp
from routes.documents import documents_bp
from routes.memory import memory_bp
from routes.usage import usage_bp
from services.llm import LLMError
from utils.http import ApiError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("contextbot")


def create_app(init_db=True):
    app = Flask(__name__)
    if not Config.JWT_SECRET_KEY:
        raise RuntimeError("JWT_SECRET_KEY is not set. Add it to backend/.env")
    app.config["JWT_SECRET_KEY"] = Config.JWT_SECRET_KEY
    app.config["JWT_ACCESS_TOKEN_EXPIRES"] = Config.JWT_ACCESS_TOKEN_EXPIRES
    # Uploads larger than this are rejected by Werkzeug before reaching our code.
    app.config["MAX_CONTENT_LENGTH"] = (Config.MAX_UPLOAD_MB + 1) * 1024 * 1024

    origins = [o.strip() for o in Config.CORS_ORIGINS.split(",")] if Config.CORS_ORIGINS != "*" else "*"
    CORS(app, resources={r"/api/*": {"origins": origins}})

    jwt = JWTManager(app)

    @jwt.unauthorized_loader
    def _missing_token(reason):
        return jsonify({"error": "Authentication required", "code": "auth_required"}), 401

    @jwt.invalid_token_loader
    def _invalid_token(reason):
        return jsonify({"error": "Invalid session. Please log in again.",
                        "code": "invalid_token"}), 401

    @jwt.expired_token_loader
    def _expired_token(header, payload):
        return jsonify({"error": "Your session expired. Please log in again.",
                        "code": "token_expired"}), 401

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(chat_bp, url_prefix="/api")
    app.register_blueprint(analysis_bp, url_prefix="/api")
    app.register_blueprint(documents_bp, url_prefix="/api")
    app.register_blueprint(memory_bp, url_prefix="/api")
    app.register_blueprint(usage_bp, url_prefix="/api")

    @app.route("/api/health")
    def health():
        return jsonify({"status": "ok", "version": "2.0.0"}), 200

    @app.errorhandler(ApiError)
    def _api_error(exc):
        return exc.to_response()

    @app.errorhandler(LLMError)
    def _llm_error(exc):
        return jsonify({"error": exc.message, "code": exc.code}), exc.status

    @app.errorhandler(413)
    def _too_large(exc):
        return jsonify({"error": f"File is too large (max {Config.MAX_UPLOAD_MB} MB).",
                        "code": "file_too_large"}), 413

    @app.errorhandler(HTTPException)
    def _http_error(exc):
        return jsonify({"error": exc.description or exc.name,
                        "code": exc.name.lower().replace(" ", "_")}), exc.code

    @app.errorhandler(Exception)
    def _unhandled(exc):
        log.exception("Unhandled error")
        return jsonify({"error": "Internal server error", "code": "internal_error"}), 500

    if init_db:
        try:
            from db import ensure_indexes

            ensure_indexes()
        except Exception as exc:
            log.warning("Database not ready at start-up: %s", exc)

    return app


app = create_app(init_db=os.getenv("SKIP_DB_INIT") != "1")

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=Config.DEBUG, threaded=True)
