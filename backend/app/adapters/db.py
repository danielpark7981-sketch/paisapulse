from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any

from app.config import REPO_ROOT, settings


DEFAULT_BUDGET = {
    "liquid_cash": 0.0,
    "fixed_bills": 15000.0,
    "savings_goal": 8000.0,
    "remaining_days": 15,
}


class RelationalDBAdapter:
    """
    Production Multi-User Data Store:
    - Real signed-in users (`is_guest=False`):
        Uses Supabase Postgres (Transaction Pooler port 6543, unprepared protocol via psycopg2)
        when DATABASE_URL is configured with a real password; falls back to local SQLite otherwise.
        Every query is strictly scoped by `WHERE user_id = %s` (matching Supabase RLS).
    - Guest / Recruiter Sandbox (`is_guest=True`):
        Completely isolated in an ephemeral per-session in-memory dictionary with ZERO access
        to real users' Postgres/SQLite tables.
    """

    def __init__(self, sqlite_path: str | None = None) -> None:
        self.database_url = settings.database_url.strip()
        self.sqlite_path = sqlite_path or settings.sqlite_path
        self._guest_sessions: dict[str, dict[str, Any]] = {}

        has_real_pg = (
            self.database_url.startswith(("postgres://", "postgresql://"))
            and "[YOUR-DATABASE-PASSWORD]" not in self.database_url
        )
        self.backend = "supabase_postgres" if has_real_pg else "sqlite"
        self._init_local_sqlite()

    def _connect_sqlite(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.sqlite_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _connect_pg(self) -> Any:
        import psycopg2  # type: ignore
        import psycopg2.extras  # type: ignore

        url = self.database_url
        if "sslmode=" not in url:
            sep = "&" if "?" in url else "?"
            url = f"{url}{sep}sslmode=require"
        # psycopg2 uses simple query protocol (no server-side prepared statements),
        # which is fully compatible with Supabase PgBouncer Transaction Pooler (port 6543).
        return psycopg2.connect(url, connect_timeout=6, cursor_factory=psycopg2.extras.RealDictCursor)

    def _init_local_sqlite(self) -> None:
        schema_path = REPO_ROOT / "db" / "postgres_schema.sql"
        sql = schema_path.read_text(encoding="utf-8")
        with self._connect_sqlite() as conn:
            conn.executescript(sql)
            # Ensure autopay_status table exists in local SQLite fallback
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS autopay_status_local (
                    user_id TEXT NOT NULL,
                    merchant_normalized TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'active',
                    PRIMARY KEY (user_id, merchant_normalized)
                )
                """
            )

    def _guest_bucket(self, user_id: str) -> dict[str, Any]:
        return self._guest_sessions.setdefault(
            user_id,
            {
                "transactions": [],
                "budget": None,
                "autopay_status": {},
                "exp_a_variant": "treatment_reveal",
                "day0_leak_surfaced": False,
                "disputes": [],
                "events": [],
            },
        )

    # ------------------------------------------------------------------
    # User & Budget Operations
    # ------------------------------------------------------------------
    def upsert_user(
        self,
        user_id: str,
        exp_a_variant: str = "treatment_reveal",
        day0_leak_surfaced: bool = False,
        is_guest: bool = False,
    ) -> None:
        if is_guest:
            b = self._guest_bucket(user_id)
            b["exp_a_variant"] = exp_a_variant
            b["day0_leak_surfaced"] = bool(day0_leak_surfaced)
            return

        if self.backend == "supabase_postgres":
            try:
                conn = self._connect_pg()
                try:
                    with conn, conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO public.users (user_id, exp_a_variant, day0_leak_surfaced)
                            VALUES (%s, %s, %s)
                            ON CONFLICT (user_id) DO UPDATE SET
                                exp_a_variant = EXCLUDED.exp_a_variant,
                                day0_leak_surfaced = EXCLUDED.day0_leak_surfaced,
                                updated_at = NOW()
                            """,
                            (user_id, exp_a_variant, bool(day0_leak_surfaced)),
                        )
                    return
                finally:
                    conn.close()
            except Exception:
                pass

        with self._connect_sqlite() as conn:
            conn.execute(
                """
                INSERT INTO users (user_id, exp_a_variant, day0_leak_surfaced)
                VALUES (?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    exp_a_variant = excluded.exp_a_variant,
                    day0_leak_surfaced = excluded.day0_leak_surfaced
                """,
                (user_id, exp_a_variant, int(day0_leak_surfaced)),
            )

    def upsert_budget(
        self,
        user_id: str,
        liquid_cash: float,
        fixed_bills: float,
        savings_goal: float,
        remaining_days: int,
        is_guest: bool = False,
    ) -> None:
        budget_doc = {
            "liquid_cash": round(float(liquid_cash), 2),
            "fixed_bills": round(float(fixed_bills), 2),
            "savings_goal": round(float(savings_goal), 2),
            "remaining_days": max(int(remaining_days), 1),
        }
        if is_guest:
            self._guest_bucket(user_id)["budget"] = budget_doc
            return

        if self.backend == "supabase_postgres":
            try:
                conn = self._connect_pg()
                try:
                    with conn, conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO public.users (user_id, liquid_cash, fixed_bills, savings_goal, remaining_days)
                            VALUES (%s, %s, %s, %s, %s)
                            ON CONFLICT (user_id) DO UPDATE SET
                                liquid_cash = EXCLUDED.liquid_cash,
                                fixed_bills = EXCLUDED.fixed_bills,
                                savings_goal = EXCLUDED.savings_goal,
                                remaining_days = EXCLUDED.remaining_days,
                                updated_at = NOW()
                            """,
                            (
                                user_id,
                                budget_doc["liquid_cash"],
                                budget_doc["fixed_bills"],
                                budget_doc["savings_goal"],
                                budget_doc["remaining_days"],
                            ),
                        )
                    return
                finally:
                    conn.close()
            except Exception:
                pass

        with self._connect_sqlite() as conn:
            conn.execute(
                """
                INSERT INTO user_budgets (user_id, liquid_cash, fixed_bills, savings_goal, remaining_days)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    liquid_cash = excluded.liquid_cash,
                    fixed_bills = excluded.fixed_bills,
                    savings_goal = excluded.savings_goal,
                    remaining_days = excluded.remaining_days,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (
                    user_id,
                    budget_doc["liquid_cash"],
                    budget_doc["fixed_bills"],
                    budget_doc["savings_goal"],
                    budget_doc["remaining_days"],
                ),
            )

    def get_budget(self, user_id: str, is_guest: bool = False) -> dict[str, Any] | None:
        if is_guest:
            b = self._guest_bucket(user_id)["budget"]
            return dict(b) if b else None

        if self.backend == "supabase_postgres":
            try:
                conn = self._connect_pg()
                try:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT liquid_cash, fixed_bills, savings_goal, remaining_days
                            FROM public.users
                            WHERE user_id = %s
                            """,
                            (user_id,),
                        )
                        row = cur.fetchone()
                        if row:
                            return {
                                "liquid_cash": float(row["liquid_cash"]),
                                "fixed_bills": float(row["fixed_bills"]),
                                "savings_goal": float(row["savings_goal"]),
                                "remaining_days": int(row["remaining_days"]),
                            }
                        return None
                finally:
                    conn.close()
            except Exception:
                pass

        with self._connect_sqlite() as conn:
            row = conn.execute(
                "SELECT liquid_cash, fixed_bills, savings_goal, remaining_days FROM user_budgets WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            if not row:
                return None
            return {
                "liquid_cash": float(row["liquid_cash"]),
                "fixed_bills": float(row["fixed_bills"]),
                "savings_goal": float(row["savings_goal"]),
                "remaining_days": int(row["remaining_days"]),
            }

    # ------------------------------------------------------------------
    # Transactions & Upload Audit Operations
    # ------------------------------------------------------------------
    def sync_transactions(
        self,
        user_id: str,
        rows: list[dict[str, Any]],
        replace: bool = True,
        is_guest: bool = False,
    ) -> int:
        clean_rows = [
            {
                "txn_id": r["txn_id"],
                "txn_date": str(r["txn_date"]),
                "scrubbed_narration": r["scrubbed_narration"],
                "merchant_raw": r["merchant_raw"],
                "merchant_normalized": r["merchant_normalized"],
                "category": r["category"],
                "amount": round(float(r["amount"]), 2),
                "txn_type": r["txn_type"],
                "channel": r.get("channel", "UPI"),
                "status": r.get("status", "success"),
                "is_friend_transfer": bool(r.get("is_friend_transfer", False)),
                "is_salary": bool(r.get("is_salary", False)),
                "is_autopay": bool(r.get("is_autopay", False)),
                "utr_reference": r.get("utr_reference"),
                "pii_tokens_masked": int(r.get("pii_tokens_masked", 0)),
            }
            for r in rows
        ]

        if is_guest:
            b = self._guest_bucket(user_id)
            if replace:
                b["transactions"] = clean_rows
                b["autopay_status"] = {}
            else:
                b["transactions"].extend(clean_rows)
            return len(clean_rows)

        if self.backend == "supabase_postgres":
            try:
                conn = self._connect_pg()
                try:
                    with conn, conn.cursor() as cur:
                        if replace:
                            cur.execute("DELETE FROM public.transactions WHERE user_id = %s", (user_id,))
                            cur.execute("DELETE FROM public.autopay_alerts WHERE user_id = %s", (user_id,))
                        for r in clean_rows:
                            cur.execute(
                                """
                                INSERT INTO public.transactions (
                                    txn_id, user_id, txn_date, scrubbed_narration, merchant_raw,
                                    merchant_normalized, category, amount, txn_type, channel, status,
                                    is_friend_transfer, is_salary, is_autopay, utr_reference, pii_tokens_masked
                                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                                ON CONFLICT (user_id, txn_id) DO UPDATE SET
                                    amount = EXCLUDED.amount,
                                    status = EXCLUDED.status
                                """,
                                (
                                    r["txn_id"],
                                    user_id,
                                    r["txn_date"],
                                    r["scrubbed_narration"],
                                    r["merchant_raw"],
                                    r["merchant_normalized"],
                                    r["category"],
                                    r["amount"],
                                    r["txn_type"],
                                    r["channel"],
                                    r["status"],
                                    r["is_friend_transfer"],
                                    r["is_salary"],
                                    r["is_autopay"],
                                    r["utr_reference"],
                                    r["pii_tokens_masked"],
                                ),
                            )
                    return len(clean_rows)
                finally:
                    conn.close()
            except Exception:
                pass

        with self._connect_sqlite() as conn:
            if replace:
                conn.execute("DELETE FROM ledger_transactions WHERE user_id = ?", (user_id,))
                conn.execute("DELETE FROM autopay_status_local WHERE user_id = ?", (user_id,))
            for r in clean_rows:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO ledger_transactions (
                        txn_id, user_id, txn_date, scrubbed_narration, merchant_raw,
                        merchant_normalized, category, amount, txn_type, channel, status,
                        is_friend_transfer, is_salary, is_autopay, utr_reference, pii_tokens_masked
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        r["txn_id"],
                        user_id,
                        r["txn_date"],
                        r["scrubbed_narration"],
                        r["merchant_raw"],
                        r["merchant_normalized"],
                        r["category"],
                        r["amount"],
                        r["txn_type"],
                        r["channel"],
                        r["status"],
                        int(r["is_friend_transfer"]),
                        int(r["is_salary"]),
                        int(r["is_autopay"]),
                        r["utr_reference"],
                        r["pii_tokens_masked"],
                    ),
                )
        return len(clean_rows)

    def get_transactions(self, user_id: str, is_guest: bool = False) -> list[dict[str, Any]]:
        if is_guest:
            return list(self._guest_bucket(user_id)["transactions"])

        if self.backend == "supabase_postgres":
            try:
                conn = self._connect_pg()
                try:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT txn_id, txn_date, scrubbed_narration, merchant_raw, merchant_normalized,
                                   category, amount, txn_type, channel, status,
                                   is_friend_transfer, is_salary, is_autopay, utr_reference, pii_tokens_masked
                            FROM public.transactions
                            WHERE user_id = %s
                            ORDER BY txn_date DESC, txn_id DESC
                            """,
                            (user_id,),
                        )
                        return [
                            {**dict(r), "txn_date": str(r["txn_date"]), "amount": float(r["amount"])}
                            for r in cur.fetchall()
                        ]
                finally:
                    conn.close()
            except Exception:
                pass

        with self._connect_sqlite() as conn:
            rows = conn.execute(
                """
                SELECT txn_id, txn_date, scrubbed_narration, merchant_raw, merchant_normalized,
                       category, amount, txn_type, channel, status,
                       is_friend_transfer, is_salary, is_autopay, utr_reference, pii_tokens_masked
                FROM ledger_transactions
                WHERE user_id = ?
                ORDER BY txn_date DESC, txn_id DESC
                """,
                (user_id,),
            ).fetchall()
            return [
                {
                    "txn_id": r["txn_id"],
                    "txn_date": str(r["txn_date"]),
                    "scrubbed_narration": r["scrubbed_narration"],
                    "merchant_raw": r["merchant_raw"],
                    "merchant_normalized": r["merchant_normalized"],
                    "category": r["category"],
                    "amount": float(r["amount"]),
                    "txn_type": r["txn_type"],
                    "channel": r["channel"],
                    "status": r["status"],
                    "is_friend_transfer": bool(r["is_friend_transfer"]),
                    "is_salary": bool(r["is_salary"]),
                    "is_autopay": bool(r["is_autopay"]),
                    "utr_reference": r["utr_reference"],
                    "pii_tokens_masked": int(r["pii_tokens_masked"]),
                }
                for r in rows
            ]

    def set_autopay_status(
        self,
        user_id: str,
        merchant_normalized: str,
        status: str,
        is_guest: bool = False,
    ) -> None:
        if is_guest:
            self._guest_bucket(user_id)["autopay_status"][merchant_normalized] = status
            return

        if self.backend == "supabase_postgres":
            try:
                conn = self._connect_pg()
                try:
                    with conn, conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO public.autopay_alerts (user_id, merchant_normalized, status)
                            VALUES (%s, %s, %s)
                            ON CONFLICT (user_id, merchant_normalized) DO UPDATE SET
                                status = EXCLUDED.status,
                                updated_at = NOW()
                            """,
                            (user_id, merchant_normalized, status),
                        )
                    return
                finally:
                    conn.close()
            except Exception:
                pass

        with self._connect_sqlite() as conn:
            conn.execute(
                """
                INSERT INTO autopay_status_local (user_id, merchant_normalized, status)
                VALUES (?, ?, ?)
                ON CONFLICT(user_id, merchant_normalized) DO UPDATE SET status = excluded.status
                """,
                (user_id, merchant_normalized, status),
            )

    def get_autopay_statuses(self, user_id: str, is_guest: bool = False) -> dict[str, str]:
        if is_guest:
            return dict(self._guest_bucket(user_id)["autopay_status"])

        if self.backend == "supabase_postgres":
            try:
                conn = self._connect_pg()
                try:
                    with conn.cursor() as cur:
                        cur.execute(
                            "SELECT merchant_normalized, status FROM public.autopay_alerts WHERE user_id = %s",
                            (user_id,),
                        )
                        return {r["merchant_normalized"]: r["status"] for r in cur.fetchall()}
                finally:
                    conn.close()
            except Exception:
                pass

        with self._connect_sqlite() as conn:
            rows = conn.execute(
                "SELECT merchant_normalized, status FROM autopay_status_local WHERE user_id = ?",
                (user_id,),
            ).fetchall()
            return {r["merchant_normalized"]: r["status"] for r in rows}

    def log_statement_upload(
        self,
        user_id: str,
        source_type: str,
        rows_parsed: int,
        pii_tokens_masked: int,
        injections_blocked: int,
        cache_hit_rate: float,
        is_guest: bool = False,
    ) -> None:
        if is_guest or self.backend != "supabase_postgres":
            return
        try:
            conn = self._connect_pg()
            try:
                with conn, conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO public.statement_uploads (
                            user_id, source_type, rows_parsed, pii_tokens_masked,
                            injections_blocked, cache_hit_rate
                        ) VALUES (%s, %s, %s, %s, %s, %s)
                        """,
                        (user_id, source_type, rows_parsed, pii_tokens_masked, injections_blocked, cache_hit_rate),
                    )
            finally:
                conn.close()
        except Exception:
            pass

    def log_telemetry_event(
        self,
        user_id: str,
        event_name: str,
        properties: dict[str, Any] | None = None,
        is_guest: bool = False,
    ) -> str:
        event_id = f"evt_{uuid.uuid4().hex[:12]}"
        if is_guest:
            self._guest_bucket(user_id)["events"].append(
                {"event_id": event_id, "event_name": event_name, "properties": properties or {}}
            )
            return event_id

        if self.backend == "supabase_postgres":
            try:
                conn = self._connect_pg()
                try:
                    with conn, conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO public.product_events (user_id, event_name, properties_json)
                            VALUES (%s, %s, %s::jsonb)
                            """,
                            (user_id, event_name, json.dumps(properties or {})),
                        )
                    return event_id
                finally:
                    conn.close()
            except Exception:
                pass

        with self._connect_sqlite() as conn:
            conn.execute(
                """
                INSERT INTO telemetry_events (event_id, user_id, event_name, properties_json)
                VALUES (?, ?, ?, ?)
                """,
                (event_id, user_id, event_name, json.dumps(properties or {})),
            )
        return event_id

    # ------------------------------------------------------------------
    # DPDP Right to Erasure: DELETE /api/account/data
    # ------------------------------------------------------------------
    def delete_all_user_data(self, user_id: str, is_guest: bool = False) -> dict[str, Any]:
        if is_guest:
            existed = user_id in self._guest_sessions
            self._guest_sessions.pop(user_id, None)
            return {"user_id": user_id, "erased": True, "store": "guest_ephemeral_memory", "had_data": existed}

        if self.backend == "supabase_postgres":
            try:
                conn = self._connect_pg()
                try:
                    with conn, conn.cursor() as cur:
                        for tbl in (
                            "product_events",
                            "upi_disputes",
                            "autopay_alerts",
                            "transactions",
                            "statement_uploads",
                            "users",
                        ):
                            cur.execute(f"DELETE FROM public.{tbl} WHERE user_id = %s", (user_id,))
                    return {"user_id": user_id, "erased": True, "store": "supabase_postgres"}
                finally:
                    conn.close()
            except Exception:
                pass

        with self._connect_sqlite() as conn:
            for tbl in (
                "telemetry_events",
                "dispute_drafts",
                "autopay_mandates",
                "autopay_status_local",
                "ledger_transactions",
                "user_budgets",
                "users",
            ):
                conn.execute(f"DELETE FROM {tbl} WHERE user_id = ?", (user_id,))
        return {"user_id": user_id, "erased": True, "store": "sqlite"}


db_adapter = RelationalDBAdapter()
