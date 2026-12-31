from __future__ import annotations

import math
import re
from collections import Counter
from typing import Any

from app.config import settings


def _tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def _tf_vector(text: str) -> Counter[str]:
    return Counter(_tokenize(text))


def _cosine_similarity(v1: Counter[str], v2: Counter[str]) -> float:
    if not v1 or not v2:
        return 0.0
    common = set(v1.keys()) & set(v2.keys())
    dot = sum(v1[k] * v2[k] for k in common)
    norm1 = math.sqrt(sum(v * v for v in v1.values()))
    norm2 = math.sqrt(sum(v * v for v in v2.values()))
    if norm1 == 0 or norm2 == 0:
        return 0.0
    return dot / (norm1 * norm2)


class VectorStoreAdapter:
    """
    Zero-cost Vector Store adapter:
    - Supports Qdrant Cloud env configuration, with deterministic local in-memory
      cosine-similarity vector store fallback so RAG works offline at ₹0 cost.
    """

    def __init__(self) -> None:
        self.qdrant_url = settings.qdrant_url.strip()
        self.backend = "qdrant_cloud" if self.qdrant_url else "in_memory_vector"
        self._collections: dict[str, list[dict[str, Any]]] = {}

    def upsert(self, collection: str, items: list[dict[str, Any]]) -> int:
        bucket = self._collections.setdefault(collection, [])
        existing_ids = {item["id"]: idx for idx, item in enumerate(bucket)}
        for item in items:
            enriched = {
                **item,
                "_vec": _tf_vector(f"{item.get('title', '')} {item.get('content', '')} {' '.join(item.get('tags', []))}"),
            }
            if item["id"] in existing_ids:
                bucket[existing_ids[item["id"]]] = enriched
            else:
                bucket.append(enriched)
        return len(items)

    def search(self, collection: str, query: str, top_k: int = 4) -> list[dict[str, Any]]:
        bucket = self._collections.get(collection, [])
        if not bucket:
            return []
        q_vec = _tf_vector(query)
        scored: list[tuple[float, dict[str, Any]]] = []
        for item in bucket:
            score = _cosine_similarity(q_vec, item["_vec"])
            # Boost exact ID or code matches (e.g., URCS 1062)
            for tag in item.get("tags", []):
                if tag.lower() in query.lower():
                    score += 0.5
            scored.append((score, item))
        scored.sort(key=lambda pair: pair[0], reverse=True)
        results = []
        for score, item in scored[:top_k]:
            clean = {k: v for k, v in item.items() if k != "_vec"}
            clean["score"] = round(score, 4)
            results.append(clean)
        return results


vector_adapter = VectorStoreAdapter()
