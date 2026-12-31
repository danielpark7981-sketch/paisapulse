from __future__ import annotations

import json
from typing import Any
import httpx

from app.config import settings


class CacheAdapter:
    """
    Zero-cost Cache adapter:
    - Uses Upstash Redis REST API when UPSTASH_REDIS_REST_URL and token are set.
    - Gracefully falls back to an in-memory dictionary otherwise.
    """

    def __init__(self) -> None:
        self._store: dict[str, str] = {}
        self.upstash_url = settings.upstash_redis_rest_url.strip().rstrip("/")
        self.upstash_token = settings.upstash_redis_rest_token.strip()
        self.backend = "upstash_redis" if (self.upstash_url and self.upstash_token) else "in_memory"

    def get_json(self, key: str) -> Any | None:
        if key in self._store:
            return json.loads(self._store[key])
        if self.backend == "upstash_redis":
            try:
                resp = httpx.get(
                    f"{self.upstash_url}/get/{key}",
                    headers={"Authorization": f"Bearer {self.upstash_token}"},
                    timeout=3.0,
                )
                if resp.status_code == 200:
                    result = resp.json().get("result")
                    if result is not None:
                        self._store[key] = result
                        return json.loads(result)
            except Exception:
                return None
        return None

    def set_json(self, key: str, value: Any) -> None:
        payload = json.dumps(value)
        self._store[key] = payload
        if self.backend == "upstash_redis":
            try:
                httpx.post(
                    f"{self.upstash_url}/set/{key}",
                    headers={"Authorization": f"Bearer {self.upstash_token}"},
                    content=payload,
                    timeout=3.0,
                )
            except Exception:
                pass


cache_adapter = CacheAdapter()
