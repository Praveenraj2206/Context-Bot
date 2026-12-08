"""Open-source embeddings, no paid API.

* FastEmbedEmbedder – local ONNX sentence-embedding model (default
  BAAI/bge-small-en-v1.5, 384 dims). Downloaded once from Hugging Face.
* HashingEmbedder   – dependency-free fallback (hashed word uni/bi-grams with
  sub-linear TF weighting). Used when fastembed is unavailable or when
  EMBEDDING_BACKEND=hashing (e.g. on very low-memory hosts).

Vectors are L2-normalised so cosine similarity is a dot product.
"""

import hashlib
import logging
import math
import re
import threading

import numpy as np

from config import Config

log = logging.getLogger(__name__)

TOKEN_RE = re.compile(r"[a-z0-9]+(?:'[a-z]+)?")
STOPWORDS = frozenset("""
a an and are as at be been but by can could did do does for from had has have he her
his how i if in into is it its me my of on or our she so than that the their them then
there these they this to was we were what when where which who why will with would you
your yours about also just not no yes very more most some any all each other such only
""".split())


def tokenize(text):
    return [t for t in TOKEN_RE.findall((text or "").lower()) if t not in STOPWORDS]


class HashingEmbedder:
    name = "hashing-v1"
    dim = 768
    min_relevance = 0.08

    def _index(self, token):
        h = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
        value = int.from_bytes(h, "little")
        return value % self.dim, (1.0 if (value >> 63) & 1 else -1.0)

    def embed_one(self, text):
        vec = np.zeros(self.dim, dtype=np.float32)
        tokens = tokenize(text)
        features = {}
        for tok in tokens:
            features[tok] = features.get(tok, 0) + 1
            if len(tok) > 5:  # light stemming signal: shared prefixes
                pre = "p:" + tok[:5]
                features[pre] = features.get(pre, 0) + 0.5
        for a, b in zip(tokens, tokens[1:]):
            key = a + "_" + b
            features[key] = features.get(key, 0) + 1
        for feat, tf in features.items():
            idx, sign = self._index(feat)
            vec[idx] += sign * (1.0 + math.log(tf))
        norm = np.linalg.norm(vec)
        return (vec / norm) if norm else vec

    def embed(self, texts):
        return [self.embed_one(t) for t in texts]


class FastEmbedEmbedder:
    min_relevance = 0.55  # bge-small scores unrelated text around 0.3-0.5

    def __init__(self, model_name):
        from fastembed import TextEmbedding  # imported lazily: optional, heavy

        self.model = TextEmbedding(model_name=model_name)
        self.name = f"fastembed:{model_name}"

    def embed(self, texts):
        out = []
        for vec in self.model.embed(list(texts)):
            v = np.asarray(vec, dtype=np.float32)
            n = np.linalg.norm(v)
            out.append(v / n if n else v)
        return out


_embedder = None
_lock = threading.Lock()


def get_embedder():
    global _embedder
    if _embedder is not None:
        return _embedder
    with _lock:
        if _embedder is None:
            backend = Config.EMBEDDING_BACKEND
            if backend in ("auto", "fastembed"):
                try:
                    _embedder = FastEmbedEmbedder(Config.FASTEMBED_MODEL)
                    log.info("Embeddings: %s", _embedder.name)
                except Exception as exc:
                    log.warning("fastembed unavailable (%s); using hashing embedder", exc)
            if _embedder is None:
                _embedder = HashingEmbedder()
    return _embedder


def set_embedder(embedder):
    global _embedder
    _embedder = embedder


def embed_texts(texts):
    """Return (model_name, list[list[float]])."""
    embedder = get_embedder()
    vectors = embedder.embed(texts)
    return embedder.name, [v.astype(float).tolist() for v in vectors]


def embed_query(text):
    embedder = get_embedder()
    return embedder.name, embedder.embed([text])[0]


def cosine_matrix(query_vec, vectors):
    if not len(vectors):
        return np.zeros(0)
    matrix = np.asarray(vectors, dtype=np.float32)
    return matrix @ np.asarray(query_vec, dtype=np.float32)
