from __future__ import annotations

from typing import Any

from app.adapters.telemetry import telemetry_adapter
from app.services.duckdb_engine import duckdb_engine


def list_autopay_leaks(user_id: str, is_guest: bool = False) -> dict[str, Any]:
    leaks = duckdb_engine.get_autopay_leaks(user_id, is_guest=is_guest)
    active_leaks = [l for l in leaks if l["status"] == "active"]
    total_annualized_leak = round(sum(l["annualized_leak_inr"] for l in active_leaks), 2)
    return {
        "user_id": user_id,
        "leaks": leaks,
        "active_leak_count": len(active_leaks),
        "total_annualized_leak_inr": total_annualized_leak,
        "verified_by": "Verified by DuckDB LAG() SQL • 0% LLM Math",
    }


def resolve_autopay_leak(
    user_id: str,
    merchant_normalized: str,
    action: str,
    is_guest: bool = False,
) -> dict[str, Any]:
    duckdb_engine.set_autopay_status(user_id, merchant_normalized, action, is_guest=is_guest)
    telemetry_adapter.capture(
        user_id,
        "autopay_resolved",
        {"merchant": merchant_normalized, "action": action},
        is_guest=is_guest,
    )
    return {
        "merchant_normalized": merchant_normalized,
        "status": action,
        "autopay": list_autopay_leaks(user_id, is_guest=is_guest),
        "safe_to_spend": duckdb_engine.compute_safe_to_spend(
            user_id, include_ai_summary=False, is_guest=is_guest
        ),
    }
