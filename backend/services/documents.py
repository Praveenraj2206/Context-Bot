"""Document ingestion for RAG: validate → extract → chunk → embed → store."""

import io
import logging
import os
import re
import zipfile
from datetime import datetime

from config import Config
from db import get_db
from services.embeddings import embed_texts
from utils.http import ApiError

log = logging.getLogger(__name__)

ALLOWED_EXTENSIONS = {"pdf", "docx", "txt"}
_SAFE_NAME = re.compile(r"[^\w\-. ()\[\]]+", re.UNICODE)


def safe_filename(name):
    base = os.path.basename((name or "").replace("\\", "/")).strip()
    base = _SAFE_NAME.sub("_", base)[:120]
    return base or "document"


def validate_upload(filename, data):
    """Check extension, size and file signature (not just the extension)."""
    if not filename:
        raise ApiError("No file selected", 400, "no_file")
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise ApiError("Unsupported file type. Upload a PDF, DOCX or TXT file.", 415,
                       "unsupported_type")
    max_bytes = Config.MAX_UPLOAD_MB * 1024 * 1024
    if len(data) == 0:
        raise ApiError("The file is empty.", 422, "empty_file")
    if len(data) > max_bytes:
        raise ApiError(f"File is too large (max {Config.MAX_UPLOAD_MB} MB).", 413, "file_too_large")
    if ext == "pdf" and not data.lstrip()[:5].startswith(b"%PDF"):
        raise ApiError("This file is not a valid PDF.", 415, "invalid_file")
    if ext == "docx":
        if not data.startswith(b"PK"):
            raise ApiError("This file is not a valid DOCX document.", 415, "invalid_file")
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                if "word/document.xml" not in zf.namelist():
                    raise ApiError("This file is not a valid DOCX document.", 415, "invalid_file")
        except zipfile.BadZipFile:
            raise ApiError("This file is not a valid DOCX document.", 415, "invalid_file")
    if ext == "txt" and b"\x00" in data[:4096]:
        raise ApiError("This does not look like a text file.", 415, "invalid_file")
    return ext


def _clean(text):
    text = (text or "").replace("\x00", "")
    text = re.sub(r"[ \t\f\v]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def extract_pages(ext, data):
    """Return a list of (page_number_or_None, text)."""
    try:
        if ext == "pdf":
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                try:
                    reader.decrypt("")
                except Exception:
                    raise ApiError("This PDF is password protected.", 422, "encrypted_pdf")
            pages = []
            for i, page in enumerate(reader.pages, start=1):
                try:
                    pages.append((i, _clean(page.extract_text() or "")))
                except Exception as exc:  # one bad page should not kill the upload
                    log.warning("PDF page %s extraction failed: %s", i, exc)
            return pages
        if ext == "docx":
            import docx

            document = docx.Document(io.BytesIO(data))
            parts = [p.text for p in document.paragraphs if p.text.strip()]
            for table in document.tables:
                for row in table.rows:
                    cells = [c.text.strip() for c in row.cells if c.text.strip()]
                    if cells:
                        parts.append(" | ".join(cells))
            return [(None, _clean("\n\n".join(parts)))]
        for encoding in ("utf-8-sig", "utf-16", "latin-1"):
            try:
                return [(None, _clean(data.decode(encoding)))]
            except UnicodeDecodeError:
                continue
    except ApiError:
        raise
    except Exception as exc:
        log.warning("Extraction failed: %s", exc)
        raise ApiError("Could not read text from this file. It may be corrupted.", 422,
                       "extraction_failed")
    raise ApiError("Could not decode this text file.", 422, "extraction_failed")


_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+")


def _split_units(text, max_len):
    """Paragraphs, falling back to sentences and finally hard cuts."""
    units = []
    for para in re.split(r"\n\s*\n", text):
        para = para.strip()
        if not para:
            continue
        if len(para) <= max_len:
            units.append(para)
            continue
        for sentence in _SENTENCE_SPLIT.split(para):
            while len(sentence) > max_len:
                units.append(sentence[:max_len])
                sentence = sentence[max_len:]
            if sentence.strip():
                units.append(sentence.strip())
    return units


def chunk_pages(pages, size=None, overlap=None):
    """Greedy paragraph-aware chunking with character overlap. Chunks never
    cross a page boundary so each chunk keeps an exact page number."""
    size = size or Config.CHUNK_SIZE
    overlap = min(overlap if overlap is not None else Config.CHUNK_OVERLAP, size // 2)
    chunks = []
    for page, text in pages:
        if not text:
            continue
        current = ""
        for unit in _split_units(text, size):
            if current and len(current) + len(unit) + 1 > size:
                chunks.append({"page": page, "text": current.strip()})
                tail = current[-overlap:] if overlap else ""
                if tail and " " in tail:
                    tail = tail[tail.index(" ") + 1:]
                current = (tail + " " + unit).strip() if tail else unit
            else:
                current = (current + "\n" + unit).strip() if current else unit
        if current.strip():
            chunks.append({"page": page, "text": current.strip()})
    for i, c in enumerate(chunks):
        c["chunk_index"] = i
    return chunks


def ingest(user_id, filename, data):
    db = get_db()
    if db.documents.count_documents({"user_id": user_id}) >= Config.MAX_DOCUMENTS_PER_USER:
        raise ApiError(
            f"Document limit reached ({Config.MAX_DOCUMENTS_PER_USER}). Delete a document first.",
            409, "document_limit",
        )
    name = safe_filename(filename)
    ext = validate_upload(name, data)
    pages = extract_pages(ext, data)
    char_count = sum(len(t) for _, t in pages)
    if char_count < 20:
        raise ApiError(
            "No readable text was found in this document. Scanned PDFs (images) are not "
            "supported yet.", 422, "empty_document",
        )
    chunks = chunk_pages(pages)
    model_name, vectors = embed_texts([c["text"] for c in chunks])

    now = datetime.utcnow()
    doc = {
        "user_id": user_id,
        "filename": name,
        "file_type": ext,
        "size_bytes": len(data),
        "page_count": len(pages) if ext == "pdf" else None,
        "char_count": char_count,
        "chunk_count": len(chunks),
        "embedding_model": model_name,
        "status": "ready",
        "created_at": now,
    }
    doc_id = db.documents.insert_one(doc).inserted_id
    try:
        db.document_chunks.insert_many([{
            "user_id": user_id,
            "document_id": doc_id,
            "chunk_index": c["chunk_index"],
            "page": c["page"],
            "text": c["text"],
            "embedding": vec,
            "embedding_model": model_name,
        } for c, vec in zip(chunks, vectors)])
    except Exception:
        db.documents.delete_one({"_id": doc_id})
        db.document_chunks.delete_many({"document_id": doc_id})
        raise
    doc["_id"] = doc_id
    return doc
