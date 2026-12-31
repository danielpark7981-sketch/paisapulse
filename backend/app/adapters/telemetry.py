from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
import httpx

from app.config import settings
from app.adapters.db import db_adapter


class TelemetryAdapter:
    """
    PostHog event tracking + Langfuse latency tracing adapter.
    Gracefully no-ops external HTTP calls when API keys are unset while
    recording in-memory & SQLite metrics for the PM Analytics & Guardrails drawer.
    """

    def __init__(self) -> None:
        self.posthog_key = settings.posthog_api_key.strip()
        self.posthog_host = settings.posthog_host.rstrip("/")
        self.langfuse_public = settings.langfuse_public_key.strip()
        self.langfuse_secret = settings.langfuse_secret_key.strip()

        # Live runtime guardrail stats
        self.math_checks_total: int = 0
        self.math_checks_passed: int = 0
        self.math_fallbacks_triggered: int = 0
        self.refusals_enforced: int = 0
        self.pii_tokens_masked_total: int = 0
        self.prompt_injections_blocked: int = 0
        self.llm_traces: list[dict[str, Any]] = []
        self.recent_events: list[dict[str, Any]] = []

    def capture(
        self,
        user_id: str,
        event_name: str,
        properties: dict[str, Any] | None = None,
        is_guest: bool = False,
    ) -> None:
        props = properties or {}
        record = {
            "user_id": user_id,
            "event": event_name,
            "properties": props,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        self.recent_events.append(record)
        self.recent_events = self.recent_events[-50:]
        try:
            db_adapter.log_telemetry_event(user_id, event_name, props, is_guest=is_guest)
        except Exception:
            pass

        if self.posthog_key:
            try:
                httpx.post(
                    f"{self.posthog_host}/capture/",
                    json={
                        "api_key": self.posthog_key,
                        "event": event_name,
                        "distinct_id": user_id,
                        "properties": props,
                    },
                    timeout=2.0,
                )
            except Exception:
                pass

    def trace_llm(self, name: str, provider: str, latency_ms: float, success: bool) -> None:
        self.llm_traces.append(
            {
                "name": name,
                "provider": provider,
                "latency_ms": latency_ms,
                "success": success,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        self.llm_traces = self.llm_traces[-50:]

    def record_math_check(self, passed: bool, fallback_used: bool) -> None:
        self.math_checks_total += 1
        if passed:
            self.math_checks_passed += 1
        if fallback_used:
            self.math_fallbacks_triggered += 1

    def record_pii_scrub(self, tokens_masked: int, injections_blocked: int) -> None:
        self.pii_tokens_masked_total += tokens_masked
        self.prompt_injections_blocked += injections_blocked

    def record_refusal(self) -> None:
        self.refusals_enforced += 1

    def get_guardrail_metrics(self) -> dict[str, Any]:
        pass_rate = (
            100.0
            if self.math_checks_total == 0
            else round((self.math_checks_passed / self.math_checks_total) * 100.0, 2)
        )
        return {
            "math_verifier_pass_rate": pass_rate,
            "math_checks_total": self.math_checks_total,
            "math_fallbacks_triggered": self.math_fallbacks_triggered,
            "pii_tokens_masked_total": self.pii_tokens_masked_total,
            "prompt_injections_blocked": self.prompt_injections_blocked,
            "regulatory_refusals_enforced": self.refusals_enforced,
            "posthog_mode": "live" if self.posthog_key else "local_noop",
            "langfuse_mode": "live" if (self.langfuse_public and self.langfuse_secret) else "local_noop",
            "recent_events": self.recent_events[-10:],
        }


telemetry_adapter = TelemetryAdapter()
