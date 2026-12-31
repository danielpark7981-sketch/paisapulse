from __future__ import annotations

from app.services.analytics_runner import run_weekly_cohort_retention_demo
from app.services.duckdb_engine import duckdb_engine
from app.services.merchant_cache import merchant_cache_service
from app.services.synthetic_ledger import generate_synthetic_indian_ledger


def test_autopay_price_creep_sql_detects_hike_and_trial_conversion() -> None:
    rows, budget = generate_synthetic_indian_ledger()
    rows = merchant_cache_service.normalize_transactions(rows)["rows"]
    uid = "test_sql_autopay_user"
    duckdb_engine.load_ledger(uid, rows, budget)

    leaks = duckdb_engine.get_autopay_leaks(uid)
    by_merchant = {l["merchant_normalized"]: l for l in leaks}

    assert "Cult.fit Elite" in by_merchant
    assert by_merchant["Cult.fit Elite"]["hike_pct"] == 20.01
    assert by_merchant["Cult.fit Elite"]["cycle_days"] == 30
    assert by_merchant["Cult.fit Elite"]["annualized_leak_inr"] == 3600.0

    assert "Adobe Creative Cloud" in by_merchant
    assert by_merchant["Adobe Creative Cloud"]["leak_type"] == "trial_conversion"
    assert by_merchant["Adobe Creative Cloud"]["annualized_leak_inr"] == 7788.0


def test_weekly_cohort_retention_sql_executes_cleanly() -> None:
    rows = run_weekly_cohort_retention_demo()
    assert len(rows) == 10  # 2 segments x weeks 0..4
    leak_w1 = next(r for r in rows if r["cohort_segment"] == "day0_leak_surfaced" and r["week_number"] == 1)
    noleak_w1 = next(r for r in rows if r["cohort_segment"] == "no_leak_surfaced" and r["week_number"] == 1)
    assert leak_w1["retention_pct"] == 80.0
    assert noleak_w1["retention_pct"] == 40.0
    assert leak_w1["retention_pct"] > noleak_w1["retention_pct"]
