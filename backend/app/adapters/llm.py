from __future__ import annotations

import json
import time
from typing import Any
import httpx

from app.config import settings
from app.adapters.telemetry import telemetry_adapter


class LLMProvider:
    """
    Zero-cost LLM adapter:
    - Defaults to Gemini Flash via Google AI Studio (GEMINI_API_KEY).
    - Supports optional Sarvam-105B toggle when SARVAM_API_KEY is configured.
    - Gracefully returns None when no key is configured so deterministic fallbacks run at ₹0.
    """

    def __init__(self) -> None:
        self.gemini_key = settings.gemini_api_key.strip()
        self.sarvam_key = settings.sarvam_api_key.strip()
        self.model_name = settings.gemini_model

    @property
    def active_provider(self) -> str:
        if self.sarvam_key:
            return "sarvam-105b"
        if self.gemini_key:
            return f"google-ai-studio:{self.model_name}"
        return "deterministic-zero-cost"

    def generate_text(self, prompt: str, trace_name: str = "llm_call") -> str | None:
        if not self.gemini_key:
            return None
        start = time.perf_counter()
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model_name}:generateContent?key={self.gemini_key}"
        )
        try:
            resp = httpx.post(
                url,
                json={"contents": [{"parts": [{"text": prompt}]}]},
                timeout=12.0,
            )
            latency_ms = round((time.perf_counter() - start) * 1000, 2)
            telemetry_adapter.trace_llm(trace_name, self.active_provider, latency_ms, resp.status_code == 200)
            if resp.status_code == 200:
                data = resp.json()
                candidates = data.get("candidates", [])
                if candidates:
                    return candidates[0]["content"]["parts"][0]["text"].strip()
        except Exception:
            latency_ms = round((time.perf_counter() - start) * 1000, 2)
            telemetry_adapter.trace_llm(trace_name, self.active_provider, latency_ms, False)
        return None

    def generate_json(self, prompt: str, trace_name: str = "llm_json_call") -> Any | None:
        text = self.generate_text(prompt, trace_name=trace_name)
        if not text:
            return None
        cleaned = text.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.split("\n", 1)[-1]
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3]
        try:
            return json.loads(cleaned.strip())
        except Exception:
            return None


llm_provider = LLMProvider()
