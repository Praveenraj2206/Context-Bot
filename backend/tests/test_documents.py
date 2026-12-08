"""Feature 4: RAG – upload, extraction, chunking, embeddings, retrieval, citations."""

import io

from tests.conftest import parse_sse
from tests.helpers import make_docx, make_pdf

WARRANTY_PDF = [
    "Acme Robot Vacuum user manual. Chapter one covers unboxing and charging the battery.",
    "Warranty information: the Acme Robot Vacuum warranty lasts 24 months from purchase. "
    "Water damage is not covered by the warranty.",
    "Cleaning schedule: empty the dust bin after every run and replace the filter monthly.",
]


def upload(client, auth, name, data):
    return client.post("/api/documents", headers=auth,
                       data={"file": (io.BytesIO(data), name)},
                       content_type="multipart/form-data")


def test_upload_pdf_extracts_pages(client, auth, database):
    r = upload(client, auth, "manual.pdf", make_pdf(WARRANTY_PDF))
    assert r.status_code == 201, r.get_json()
    doc = r.get_json()["document"]
    assert doc["file_type"] == "pdf" and doc["page_count"] == 3 and doc["chunk_count"] >= 3
    assert "user_id" not in doc
    chunks = list(database.document_chunks.find())
    assert {c["page"] for c in chunks} == {1, 2, 3}
    assert all(len(c["embedding"]) > 100 for c in chunks)
    assert all(c["user_id"] == database.users.find_one()["_id"].__str__() for c in chunks)


def test_upload_docx_and_txt(client, auth):
    r = upload(client, auth, "notes.docx",
               make_docx(["Project Falcon launches in March.", "Budget is 40k."],
                         table=[["Owner", "Priya"], ["Status", "Green"]]))
    assert r.status_code == 201, r.get_json()
    assert r.get_json()["document"]["file_type"] == "docx"
    detail = client.get(f"/api/documents/{r.get_json()['document']['_id']}", headers=auth)
    assert "Priya" in detail.get_json()["document"]["preview"]

    r = upload(client, auth, "plain.txt", "Line one about llamas.\n\nLine two about alpacas.".encode())
    assert r.status_code == 201
    docs = client.get("/api/documents", headers=auth).get_json()["documents"]
    assert len(docs) == 2


def test_invalid_uploads(client, auth, limits):
    limits.RATE_LIMIT_HEAVY_PER_MINUTE = 100
    assert upload(client, auth, "virus.exe", b"MZ....").status_code == 415
    assert upload(client, auth, "fake.pdf", b"hello I am not a pdf").status_code == 415
    assert upload(client, auth, "fake.docx", b"PK\x03\x04garbage").status_code == 415
    assert upload(client, auth, "bin.txt", b"\x00\x01\x02binary").status_code == 415
    assert upload(client, auth, "empty.txt", b"").status_code == 422
    assert upload(client, auth, "blank.pdf", make_pdf(["", ""])).status_code == 422
    assert upload(client, auth, "broken.pdf", b"%PDF-1.4 broken nonsense").status_code == 422
    r = client.post("/api/documents", headers=auth, data={}, content_type="multipart/form-data")
    assert r.status_code == 400


def test_oversized_upload(client, auth, limits):
    limits.MAX_UPLOAD_MB = 1
    big = b"word " * (300 * 1024)  # 1.5 MB
    r = upload(client, auth, "big.txt", big)
    assert r.status_code == 413


def test_oversized_request_rejected_by_server(app, auth):
    app.config["MAX_CONTENT_LENGTH"] = 1024
    client = app.test_client()
    r = upload(client, auth, "big.txt", b"x" * 5000)
    assert r.status_code == 413
    assert r.get_json()["code"] == "file_too_large"


def test_filename_is_sanitised(client, auth):
    r = upload(client, auth, "../../etc/pa<ss>wd.txt", b"some harmless text content here")
    assert r.status_code == 201
    assert r.get_json()["document"]["filename"] == "pa_ss_wd.txt"


def test_retrieval_finds_relevant_page(client, auth):
    upload(client, auth, "manual.pdf", make_pdf(WARRANTY_PDF))
    r = client.post("/api/documents/search", json={"query": "How long is the warranty?"},
                    headers=auth)
    results = r.get_json()["results"]
    assert results[0]["page"] == 2
    assert "24 months" in results[0]["snippet"]


def test_rag_chat_with_citations_and_format(client, auth, fake_llm, database):
    doc_id = upload(client, auth, "manual.pdf", make_pdf(WARRANTY_PDF)).get_json()["document"]["_id"]
    r = client.post("/api/chat", headers=auth, json={
        "message": "How long is the warranty?", "document_ids": [doc_id], "format": "table"})
    assert r.status_code == 200, r.get_json()
    body = r.get_json()
    assert "[1]" in body["reply"]
    top = body["sources"][0]
    assert top["filename"] == "manual.pdf" and top["page"] == 2 and top["index"] == 1
    prompt = fake_llm.calls_for("chat")[-1]["messages"]
    assert "DOCUMENT EXCERPTS" in prompt[-1]["content"]
    assert "24 months" in prompt[-1]["content"]
    assert "Markdown table" in prompt[0]["content"]  # RAG + format
    saved = database.messages.find_one({"role": "assistant"})
    assert saved["sources"][0]["page"] == 2


def test_rag_streaming(client, auth):
    doc_id = upload(client, auth, "manual.pdf", make_pdf(WARRANTY_PDF)).get_json()["document"]["_id"]
    r = client.post("/api/chat/stream", headers=auth, json={
        "message": "Is water damage covered?", "document_ids": [doc_id], "format": "bullets"})
    events = parse_sse(r.get_data(as_text=True))
    meta = events[0][1]
    assert meta["sources"] and meta["sources"][0]["filename"] == "manual.pdf"
    assert meta["format"] == "bullets"
    assert any(e == "delta" for e, _ in events)


def test_delete_document_removes_chunks(client, auth, database):
    doc_id = upload(client, auth, "a.txt", b"alpha beta gamma delta epsilon").get_json()["document"]["_id"]
    assert client.delete(f"/api/documents/{doc_id}", headers=auth).status_code == 200
    assert database.document_chunks.count_documents({}) == 0
    assert client.get(f"/api/documents/{doc_id}", headers=auth).status_code == 404


def test_document_limit(client, auth, limits):
    limits.MAX_DOCUMENTS_PER_USER = 1
    assert upload(client, auth, "a.txt", b"first document text for the limit test").status_code == 201
    assert upload(client, auth, "b.txt", b"second document text for the limit test").status_code == 409


def test_chunking_respects_pages_and_overlap():
    from services.documents import chunk_pages

    long_text = " ".join(f"Sentence number {i} talks about topic {i % 7}." for i in range(200))
    chunks = chunk_pages([(1, long_text), (2, "Short page two.")], size=400, overlap=80)
    assert all(len(c["text"]) <= 480 for c in chunks)
    assert chunks[-1]["page"] == 2 and chunks[-1]["text"] == "Short page two."
    assert [c["chunk_index"] for c in chunks] == list(range(len(chunks)))
    # overlap: consecutive chunks on page 1 share text
    a, b = chunks[0]["text"], chunks[1]["text"]
    assert a[-30:].split()[-1] in b


def test_embedder_fallback(monkeypatch):
    from config import Config
    from services import embeddings

    monkeypatch.setattr(Config, "EMBEDDING_BACKEND", "auto")
    embeddings.set_embedder(None)

    def broken(*a, **k):
        raise RuntimeError("model download blocked")

    monkeypatch.setattr(embeddings, "FastEmbedEmbedder", broken)
    assert isinstance(embeddings.get_embedder(), embeddings.HashingEmbedder)
    embeddings.set_embedder(None)


def test_stale_embeddings_are_refreshed(client, auth, database):
    upload(client, auth, "manual.pdf", make_pdf(WARRANTY_PDF))
    database.document_chunks.update_many({}, {"$set": {"embedding_model": "old-model",
                                                       "embedding": [0.0, 1.0]}})
    r = client.post("/api/documents/search", json={"query": "warranty months"}, headers=auth)
    assert r.get_json()["results"][0]["page"] == 2
    assert database.document_chunks.count_documents({"embedding_model": "old-model"}) == 0


def test_hashing_embedder_similarity():
    from services.embeddings import HashingEmbedder

    e = HashingEmbedder()
    a, b, c = e.embed(["warranty lasts 24 months", "how long does the warranty last",
                       "bake bread with yeast"])
    assert float(a @ b) > float(a @ c)
