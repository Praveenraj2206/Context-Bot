"""Hybrid retrieval over a user's document chunks.

Score = 0.65 · dense cosine similarity + 0.35 · normalised BM25.
Dense vectors capture meaning, BM25 catches exact terms (names, codes,
numbers). Only chunks owned by the requesting user are ever loaded.
"""

import math
from collections import Counter

import numpy as np

from db import get_db
from services.embeddings import cosine_matrix, embed_query, embed_texts, get_embedder, tokenize


def bm25_scores(query, docs_tokens, k1=1.5, b=0.75):
    q_terms = set(tokenize(query))
    n = len(docs_tokens)
    if not n or not q_terms:
        return np.zeros(n)
    avgdl = sum(len(d) for d in docs_tokens) / n or 1.0
    df = Counter()
    for toks in docs_tokens:
        for term in set(toks) & q_terms:
            df[term] += 1
    scores = np.zeros(n)
    for i, toks in enumerate(docs_tokens):
        tf = Counter(toks)
        dl = len(toks) or 1
        s = 0.0
        for term in q_terms:
            if term not in tf:
                continue
            idf = math.log(1 + (n - df[term] + 0.5) / (df[term] + 0.5))
            s += idf * tf[term] * (k1 + 1) / (tf[term] + k1 * (1 - b + b * dl / avgdl))
        scores[i] = s
    return scores


def _refresh_stale_embeddings(collection, docs, model_name):
    """Re-embed items stored with a different embedding model (e.g. after the
    server switched from the hashing fallback to fastembed)."""
    stale = [d for d in docs if d.get("embedding_model") != model_name or not d.get("embedding")]
    if not stale:
        return
    name, vectors = embed_texts([d.get("text") or d.get("content", "") for d in stale])
    for doc, vec in zip(stale, vectors):
        doc["embedding"] = vec
        doc["embedding_model"] = name
        collection.update_one({"_id": doc["_id"]},
                              {"$set": {"embedding": vec, "embedding_model": name}})


def retrieve_chunks(user_id, query, document_ids=None, top_k=5):
    db = get_db()
    filt = {"user_id": user_id}
    if document_ids:
        filt["document_id"] = {"$in": list(document_ids)}
    chunks = list(db.document_chunks.find(filt))
    if not chunks:
        return []

    embedder = get_embedder()
    _refresh_stale_embeddings(db.document_chunks, chunks, embedder.name)
    _, q_vec = embed_query(query)
    dense = cosine_matrix(q_vec, [c["embedding"] for c in chunks])
    sparse = bm25_scores(query, [tokenize(c["text"]) for c in chunks])
    sparse_norm = sparse / sparse.max() if sparse.max() > 0 else sparse
    scores = 0.65 * np.clip(dense, 0, None) + 0.35 * sparse_norm

    order = np.argsort(-scores)[:top_k]
    doc_ids = {chunks[i]["document_id"] for i in order}
    names = {d["_id"]: d["filename"] for d in db.documents.find(
        {"_id": {"$in": list(doc_ids)}, "user_id": user_id}, {"filename": 1})}

    results = []
    for rank, i in enumerate(order, start=1):
        c = chunks[int(i)]
        results.append({
            "index": rank,
            "document_id": str(c["document_id"]),
            "filename": names.get(c["document_id"], "document"),
            "page": c.get("page"),
            "chunk_index": c.get("chunk_index"),
            "text": c["text"],
            "score": round(float(scores[int(i)]), 4),
            "dense": round(float(dense[int(i)]), 4),
            "keyword": round(float(sparse_norm[int(i)]), 4),
        })
    return results


def public_sources(sources):
    """Citation payload sent to the client / stored with the message."""
    return [{
        "index": s["index"],
        "document_id": s["document_id"],
        "filename": s["filename"],
        "page": s.get("page"),
        "snippet": (s["text"][:280] + "…") if len(s["text"]) > 280 else s["text"],
        "score": s["score"],
    } for s in sources]
