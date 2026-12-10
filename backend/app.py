import logging
import os

from flask import Flask, jsonify
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from pymongo.errors import PyMongoError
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
        raise RuntimeError(
            "JWT_SECRET_KEY is not set. Copy backend/.env.example to backend/.env "
            "and set JWT_SECRET_KEY to any long random text."
        )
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
        """Setup check. Reports what is configured, never the values."""
        from db import get_db

        try:
            get_db().command("ping")
            database = "connected"
        except Exception:
            database = "unreachable"
        return jsonify({
            "status": "ok",
            "version": "2.0.0",
            "database": database,
            "groq_configured": bool(Config.GROQ_API_KEY),
            "murf_configured": bool(os.getenv("MURF_API_KEY")),
        }), 200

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

    @app.errorhandler(PyMongoError)
    def _database_error(exc):
        log.error("Database error: %s", str(exc).split(",")[0])
        return jsonify({"error": "The database is unavailable. Please try again shortly.",
                        "code": "database_unavailable"}), 503

    @app.errorhandler(Exception)
    def _unhandled(exc):
        log.exception("Unhandled error")
        return jsonify({"error": "Internal server error", "code": "internal_error"}), 500

    if init_db:
        _startup_checks()

    return app


def _startup_checks():
    """Print a clear summary so local setup problems are obvious."""
    from db import ensure_indexes, get_db

    where = "local MongoDB" if "localhost" in Config.MONGO_URI or "127.0.0.1" in Config.MONGO_URI else "remote MongoDB"
    try:
        get_db().command("ping")
        ensure_indexes()
        log.info("MongoDB: connected (%s, database '%s')", where, Config.MONGO_DB_NAME)
    except Exception as exc:
        log.error(
            "MongoDB: NOT reachable (%s). Sign-up and login will fail until it is running. "
            "Local: install/start MongoDB Community Server. Atlas: check MONGO_URI. Details: %s",
            where, str(exc).split(",")[0],
        )
    if not Config.GROQ_API_KEY:
        log.warning("GROQ_API_KEY is not set: login works, but AI replies will return an error.")
    if not os.getenv("MURF_API_KEY"):
        log.warning("MURF_API_KEY is not set: the voice (speaker) button will not work.")


app = create_app(init_db=os.getenv("SKIP_DB_INIT") != "1")

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=Config.DEBUG, threaded=True)
