from __future__ import annotations

import re
from contextlib import contextmanager
from datetime import date, timedelta
from typing import Any, Iterator
import duckdb

from app.adapters.db import db_adapter
from app.adapters.llm import llm_provider
from app.config import REPO_ROOT
from app.services.math_verifier import verify_ai_summary_math


SAFE_USER_ID_RE = re.compile(r"[^a-zA-Z0-9_-]")


class DuckDBEngine:
    """
    Isolated Per-Request In-Memory DuckDB SQL Engine:
    - Opens a fresh `duckdb.connect(":memory:")` per request.
    - Hydrates ONLY the verified `user_id`'s scrubbed transactions, budget, and autopay statuses
      from Supabase Postgres (real users) or the isolated guest memory bucket (sandbox).
    - Closes immediately after calculation: 0% cross-user leakage, 0% on-disk DuckDB files, 0% LLM math.
    """

    def __init__(self) -> None:
        self._schema_sql = (REPO_ROOT / "db" / "duckdb_schema.sql").read_text(encoding="utf-8")
        self._autopay_sql = (REPO_ROOT / "analytics" / "sql" / "autopay_price_creep.sql").read_text(encoding="utf-8")

    @contextmanager
    def _ephemeral_session(self, user_id: str, is_guest: bool = False) -> Iterator[duckdb.DuckDBPyConnection]:
        rows = db_adapter.get_transactions(user_id, is_guest=is_guest)
        budget = db_adapter.get_budget(user_id, is_guest=is_guest)
        statuses = db_adapter.get_autopay_statuses(user_id, is_guest=is_guest)

        conn = duckdb.connect(":memory:")
        try:
            conn.execute(self._schema_sql)
            if rows:
                conn.executemany(
                    """
                    INSERT INTO transactions (
                        txn_id, txn_date, scrubbed_narration, merchant_raw, merchant_normalized,
                        category, amount, txn_type, channel, status,
                        is_friend_transfer, is_salary, is_autopay, utr_reference
                    ) VALUES (?, CAST(? AS DATE), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    [
                        (
                            r["txn_id"],
                            r["txn_date"],
                            r["scrubbed_narration"],
                            r["merchant_raw"],
                            r["merchant_normalized"],
                            r["category"],
                            round(float(r["amount"]), 2),
                            r["txn_type"],
                            r.get("channel", "UPI"),
                            r.get("status", "success"),
                            bool(r.get("is_friend_transfer", False)),
                            bool(r.get("is_salary", False)),
                            bool(r.get("is_autopay", False)),
                            r.get("utr_reference"),
                        )
                        for r in rows
                    ],
                )
            if budget:
                conn.execute(
                    """
                    INSERT INTO budget_config (id, liquid_cash, fixed_bills, savings_goal, remaining_days)
                    VALUES (1, ?, ?, ?, ?)
                    """,
                    (
                        round(float(budget["liquid_cash"]), 2),
                        round(float(budget["fixed_bills"]), 2),
                        round(float(budget["savings_goal"]), 2),
                        max(int(budget["remaining_days"]), 1),
                    ),
                )
            if statuses:
                conn.executemany(
                    "INSERT INTO autopay_status (merchant_normalized, status) VALUES (?, ?)",
                    list(statuses.items()),
                )
            yield conn
        finally:
            conn.close()

    def load_ledger(
        self,
        user_id: str,
        rows: list[dict[str, Any]],
        budget: dict[str, Any],
        is_guest: bool = False,
    ) -> int:
        db_adapter.upsert_user(user_id, is_guest=is_guest)
        count = db_adapter.sync_transactions(user_id, rows, replace=True, is_guest=is_guest)
        db_adapter.upsert_budget(
            user_id=user_id,
            liquid_cash=round(float(budget.get("liquid_cash", 48500.0)), 2),
            fixed_bills=round(float(budget.get("fixed_bills", 18500.0)), 2),
            savings_goal=round(float(budget.get("savings_goal", 10000.0)), 2),
            remaining_days=max(int(budget.get("remaining_days", 15)), 1),
            is_guest=is_guest,
        )
        return count

    def insert_cash_expenses(
        self,
        user_id: str,
        items: list[dict[str, Any]],
        is_guest: bool = False,
    ) -> float:
        total_deducted = round(sum(float(item["amount"]) for item in items), 2)
        db_adapter.sync_transactions(user_id, items, replace=False, is_guest=is_guest)
        current = db_adapter.get_budget(user_id, is_guest=is_guest) or {
            "liquid_cash": 0.0,
            "fixed_bills": 15000.0,
            "savings_goal": 8000.0,
            "remaining_days": 15,
        }
        db_adapter.upsert_budget(
            user_id=user_id,
            liquid_cash=round(float(current["liquid_cash"]) - total_deducted, 2),
            fixed_bills=float(current["fixed_bills"]),
            savings_goal=float(current["savings_goal"]),
            remaining_days=int(current["remaining_days"]),
            is_guest=is_guest,
        )
        return total_deducted

    def update_budget(
        self,
        user_id: str,
        liquid_cash: float | None = None,
        fixed_bills: float | None = None,
        savings_goal: float | None = None,
        remaining_days: int | None = None,
        is_guest: bool = False,
    ) -> None:
        current = db_adapter.get_budget(user_id, is_guest=is_guest) or {
            "liquid_cash": 48500.0,
            "fixed_bills": 18500.0,
            "savings_goal": 10000.0,
            "remaining_days": 15,
        }
        db_adapter.upsert_budget(
            user_id=user_id,
            liquid_cash=round(liquid_cash if liquid_cash is not None else float(current["liquid_cash"]), 2),
            fixed_bills=round(fixed_bills if fixed_bills is not None else float(current["fixed_bills"]), 2),
            savings_goal=round(savings_goal if savings_goal is not None else float(current["savings_goal"]), 2),
            remaining_days=max(remaining_days if remaining_days is not None else int(current["remaining_days"]), 1),
            is_guest=is_guest,
        )

    def set_autopay_status(
        self,
        user_id: str,
        merchant_normalized: str,
        status: str,
        is_guest: bool = False,
    ) -> None:
        db_adapter.set_autopay_status(user_id, merchant_normalized, status, is_guest=is_guest)

    def get_autopay_leaks(self, user_id: str, is_guest: bool = False) -> list[dict[str, Any]]:
        with self._ephemeral_session(user_id, is_guest=is_guest) as conn:
            rows = conn.execute(self._autopay_sql).fetchall()
            cols = [desc[0] for desc in conn.description]
            status_map = dict(conn.execute("SELECT merchant_normalized, status FROM autopay_status").fetchall())

        leaks: list[dict[str, Any]] = []
        for idx, r in enumerate(rows, start=1):
            rec = dict(zip(cols, r))
            merchant = rec["merchant_normalized"]
            leaks.append(
                {
                    "mandate_id": f"AP_{idx:02d}_{SAFE_USER_ID_RE.sub('_', merchant.lower())}",
                    "merchant_normalized": merchant,
                    "prev_date": str(rec["prev_date"]),
                    "curr_date": str(rec["curr_date"]),
                    "cycle_days": int(rec["cycle_days"]),
                    "prev_amount": round(float(rec["prev_amount"]), 2),
                    "curr_amount": round(float(rec["curr_amount"]), 2),
                    "hike_pct": round(float(rec["hike_pct"]), 2),
                    "leak_type": rec["leak_type"],
                    "annualized_leak_inr": round(float(rec["annualized_leak_inr"]), 2),
                    "status": status_map.get(merchant, "active"),
                }
            )
        return leaks

    def compute_safe_to_spend(
        self,
        user_id: str,
        include_ai_summary: bool = True,
        is_guest: bool = False,
    ) -> dict[str, Any]:
        with self._ephemeral_session(user_id, is_guest=is_guest) as conn:
            b_row = conn.execute(
                "SELECT liquid_cash, fixed_bills, savings_goal, remaining_days FROM budget_config WHERE id = 1"
            ).fetchone()
            if not b_row:
                return {
                    "user_id": user_id,
                    "ledger_loaded": False,
                    "liquid_cash": 0.0,
                    "fixed_bills": 0.0,
                    "upcoming_autopay": 0.0,
                    "savings_goal": 0.0,
                    "remaining_days": 15,
                    "daily_safe_to_spend": 0.0,
                    "disposable_pool": 0.0,
                    "total_salary_credits": 0.0,
                    "total_friend_transfers": 0.0,
                    "friend_transfer_count": 0,
                    "category_breakdown": [],
                    "ai_summary": "Load your ledger to compute Daily Safe-to-Spend.",
                    "math_verified": True,
                    "fallback_used": True,
                    "verified_by": "Verified by DuckDB • 0% LLM Math",
                }

            upcoming_autopay = conn.execute(
                """
                WITH latest_autopay AS (
                    SELECT
                        t.merchant_normalized,
                        t.amount,
                        ROW_NUMBER() OVER (PARTITION BY t.merchant_normalized ORDER BY t.txn_date DESC) AS rn
                    FROM transactions t
                    LEFT JOIN autopay_status s ON t.merchant_normalized = s.merchant_normalized
                    WHERE t.txn_type = 'debit'
                      AND t.status = 'success'
                      AND (t.is_autopay = TRUE OR t.channel = 'AUTOPAY')
                      AND COALESCE(s.status, 'active') != 'cancelled'
                )
                SELECT COALESCE(ROUND(SUM(amount), 2), 0.0)
                FROM latest_autopay
                WHERE rn = 1
                """
            ).fetchone()[0]

            sts_row = conn.execute(
                """
                SELECT
                    ROUND(liquid_cash, 2) AS liquid_cash,
                    ROUND(fixed_bills, 2) AS fixed_bills,
                    ROUND(?, 2) AS upcoming_autopay,
                    ROUND(savings_goal, 2) AS savings_goal,
                    remaining_days,
                    ROUND(liquid_cash - fixed_bills - ? - savings_goal, 2) AS disposable_pool,
                    ROUND(
                        (liquid_cash - fixed_bills - ? - savings_goal) / GREATEST(remaining_days, 1),
                        2
                    ) AS daily_safe_to_spend
                FROM budget_config
                WHERE id = 1
                """,
                (upcoming_autopay, upcoming_autopay, upcoming_autopay),
            ).fetchone()

            inc_row = conn.execute(
                """
                SELECT total_salary_credits, total_friend_transfers, friend_transfer_count
                FROM v_true_income_vs_friend_splits
                """
            ).fetchone()

            cat_rows = conn.execute(
                """
                SELECT category, ROUND(SUM(amount), 2) AS total_amount, COUNT(*) AS txn_count
                FROM transactions
                WHERE txn_type = 'debit' AND status = 'success'
                GROUP BY category
                ORDER BY total_amount DESC
                """
            ).fetchall()

        liquid_cash = float(sts_row[0])
        fixed_bills = float(sts_row[1])
        upcoming_ap = float(sts_row[2])
        savings_goal = float(sts_row[3])
        remaining_days = int(sts_row[4])
        disposable_pool = float(sts_row[5])
        daily_sts = float(sts_row[6])
        total_salary = round(float(inc_row[0]), 2)
        total_friends = round(float(inc_row[1]), 2)
        friend_count = int(inc_row[2])

        deterministic_summary = (
            f"You can safely spend ₹{daily_sts:,.2f}/day for the next {remaining_days} days "
            f"(₹{disposable_pool:,.2f} disposable after ₹{fixed_bills:,.2f} fixed bills, "
            f"₹{upcoming_ap:,.2f} upcoming AutoPay, and ₹{savings_goal:,.2f} savings goal)."
        )

        ai_text = None
        if include_ai_summary:
            prompt = (
                "Write a 1-sentence encouraging Indian personal-finance summary using ONLY these exact "
                f"rupee figures: Daily Safe-to-Spend ₹{daily_sts:,.2f}, Disposable ₹{disposable_pool:,.2f}, "
                f"Upcoming AutoPay ₹{upcoming_ap:,.2f}, Savings Goal ₹{savings_goal:,.2f}. "
                "Do NOT invent or calculate any other rupee amounts."
            )
            ai_text = llm_provider.generate_text(prompt, trace_name="safe_to_spend_summary")

        verification = verify_ai_summary_math(
            ai_text=ai_text,
            ground_truth_values=[
                liquid_cash,
                fixed_bills,
                upcoming_ap,
                savings_goal,
                disposable_pool,
                daily_sts,
                total_salary,
                total_friends,
            ],
            deterministic_fallback_text=deterministic_summary,
        )

        return {
            "user_id": user_id,
            "ledger_loaded": True,
            "liquid_cash": liquid_cash,
            "fixed_bills": fixed_bills,
            "upcoming_autopay": upcoming_ap,
            "savings_goal": savings_goal,
            "remaining_days": remaining_days,
            "daily_safe_to_spend": daily_sts,
            "disposable_pool": disposable_pool,
            "total_salary_credits": total_salary,
            "total_friend_transfers": total_friends,
            "friend_transfer_count": friend_count,
            "category_breakdown": [
                {"category": c[0], "total_amount": float(c[1]), "txn_count": int(c[2])} for c in cat_rows
            ],
            "ai_summary": verification.final_text,
            "math_verified": verification.passed,
            "fallback_used": verification.fallback_used,
            "verified_by": "Verified by DuckDB • 0% LLM Math",
        }

    def simulate_what_if(
        self,
        user_id: str,
        purchase_amount: float,
        purchase_label: str,
        is_guest: bool = False,
    ) -> dict[str, Any]:
        current = self.compute_safe_to_spend(user_id, include_ai_summary=False, is_guest=is_guest)
        with self._ephemeral_session(user_id, is_guest=is_guest) as conn:
            row = conn.execute(
                """
                SELECT
                    ROUND(
                        ((liquid_cash - ?) - fixed_bills - ? - savings_goal) / GREATEST(remaining_days, 1),
                        2
                    ) AS new_daily_sts,
                    ROUND((liquid_cash - ?) - fixed_bills - ? - savings_goal, 2) AS new_disposable_pool
                FROM budget_config
                WHERE id = 1
                """,
                (
                    purchase_amount,
                    current["upcoming_autopay"],
                    purchase_amount,
                    current["upcoming_autopay"],
                ),
            ).fetchone()
        new_daily = float(row[0]) if row else 0.0
        new_pool = float(row[1]) if row else 0.0
        daily_delta = round(new_daily - current["daily_safe_to_spend"], 2)
        return {
            "purchase_label": purchase_label,
            "purchase_amount": round(purchase_amount, 2),
            "current_daily_safe_to_spend": current["daily_safe_to_spend"],
            "new_daily_safe_to_spend": new_daily,
            "daily_delta": daily_delta,
            "new_disposable_pool": new_pool,
            "affordable": new_daily >= 0,
            "verified_by": "Verified by DuckDB • 0% LLM Math",
        }

    def get_failed_upi_debits(
        self,
        user_id: str,
        reference_date: date | None = None,
        is_guest: bool = False,
    ) -> list[dict[str, Any]]:
        today = reference_date or date.today()
        with self._ephemeral_session(user_id, is_guest=is_guest) as conn:
            rows = conn.execute(
                """
                SELECT txn_id, txn_date, scrubbed_narration, merchant_normalized, amount, utr_reference
                FROM transactions
                WHERE status = 'failed_debited'
                ORDER BY txn_date DESC
                """
            ).fetchall()

        results: list[dict[str, Any]] = []
        for r in rows:
            txn_dt = r[1] if isinstance(r[1], date) else date.fromisoformat(str(r[1]))
            t_plus_5_deadline = txn_dt + timedelta(days=5)
            delay_days = max((today - t_plus_5_deadline).days, 0)
            penalty_inr = round(delay_days * 100.0, 2)
            chargeback_deadline = txn_dt + timedelta(days=15)
            days_left_15d = max((chargeback_deadline - today).days, 0)
            results.append(
                {
                    "txn_id": r[0],
                    "txn_date": txn_dt.isoformat(),
                    "scrubbed_narration": r[2],
                    "merchant_normalized": r[3],
                    "amount": round(float(r[4]), 2),
                    "utr_reference": r[5] or "UTR_UNAVAILABLE",
                    "sla_type": "P2M (T+5 days)",
                    "t_plus_5_deadline": t_plus_5_deadline.isoformat(),
                    "delay_days": delay_days,
                    "penalty_rate_per_day": 100.0,
                    "accrued_penalty_inr": penalty_inr,
                    "chargeback_15d_deadline": chargeback_deadline.isoformat(),
                    "chargeback_days_remaining": days_left_15d,
                }
            )
        return results

    def get_recent_transactions(
        self,
        user_id: str,
        limit: int = 25,
        is_guest: bool = False,
    ) -> list[dict[str, Any]]:
        with self._ephemeral_session(user_id, is_guest=is_guest) as conn:
            rows = conn.execute(
                """
                SELECT txn_id, txn_date, merchant_normalized, category, amount, txn_type,
                       channel, status, is_friend_transfer, is_salary, is_autopay
                FROM transactions
                ORDER BY txn_date DESC, txn_id DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            cols = [desc[0] for desc in conn.description]
        return [{**dict(zip(cols, r)), "txn_date": str(r[1])} for r in rows]


duckdb_engine = DuckDBEngine()
