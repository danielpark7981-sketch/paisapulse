from __future__ import annotations

from datetime import date, timedelta
from typing import Any
import duckdb

from app.config import REPO_ROOT
from app.services.duckdb_engine import duckdb_engine


def run_weekly_cohort_retention_demo() -> list[dict[str, Any]]:
    """
    Executes analytics/sql/weekly_cohort_retention.sql in an in-memory DuckDB instance
    seeded with Experiment A cohort telemetry to power the PM Analytics drawer & pytest.
    """
    sql = (REPO_ROOT / "analytics" / "sql" / "weekly_cohort_retention.sql").read_text(encoding="utf-8")
    today = date.today()
    start = today - timedelta(days=28)

    with duckdb.connect(":memory:") as conn:
        conn.execute(
            """
            CREATE TABLE users (
                user_id VARCHAR,
                created_at DATE,
                day0_leak_surfaced BOOLEAN
            );
            CREATE TABLE telemetry_events (
                event_id VARCHAR,
                user_id VARCHAR,
                event_name VARCHAR,
                created_at DATE
            );
            """
        )
        # 10 users with Day-0 leak surfaced (high retention: W0=100%, W1=80%, W2=70%, W3=60%, W4=50%)
        for i in range(1, 11):
            uid = f"u_leak_{i}"
            conn.execute("INSERT INTO users VALUES (?, ?, TRUE)", (uid, start))
            conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'ledger_loaded', ?)", (f"e0_{i}", uid, start))
            if i <= 8:
                conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'safe_to_spend_checked', ?)", (f"e1_{i}", uid, start + timedelta(days=7)))
            if i <= 7:
                conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'safe_to_spend_checked', ?)", (f"e2_{i}", uid, start + timedelta(days=14)))
            if i <= 6:
                conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'autopay_resolved', ?)", (f"e3_{i}", uid, start + timedelta(days=21)))
            if i <= 5:
                conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'safe_to_spend_checked', ?)", (f"e4_{i}", uid, start + timedelta(days=28)))

        # 10 users without Day-0 leak surfaced (lower retention: W0=100%, W1=40%, W2=30%, W3=20%, W4=10%)
        for i in range(1, 11):
            uid = f"u_noleak_{i}"
            conn.execute("INSERT INTO users VALUES (?, ?, FALSE)", (uid, start))
            conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'ledger_loaded', ?)", (f"n0_{i}", uid, start))
            if i <= 4:
                conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'safe_to_spend_checked', ?)", (f"n1_{i}", uid, start + timedelta(days=7)))
            if i <= 3:
                conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'safe_to_spend_checked', ?)", (f"n2_{i}", uid, start + timedelta(days=14)))
            if i <= 2:
                conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'safe_to_spend_checked', ?)", (f"n3_{i}", uid, start + timedelta(days=21)))
            if i <= 1:
                conn.execute("INSERT INTO telemetry_events VALUES (?, ?, 'safe_to_spend_checked', ?)", (f"n4_{i}", uid, start + timedelta(days=28)))

        rows = conn.execute(sql).fetchall()
        cols = [d[0] for d in conn.description]
    return [dict(zip(cols, r)) for r in rows]


def get_pm_analytics_snapshot(user_id: str, is_guest: bool = False) -> dict[str, Any]:
    autopay_sql_rows = duckdb_engine.get_autopay_leaks(user_id, is_guest=is_guest)
    cohort_rows = run_weekly_cohort_retention_demo()
    return {
        "autopay_price_creep_sql": autopay_sql_rows,
        "weekly_cohort_retention_sql": cohort_rows,
    }
