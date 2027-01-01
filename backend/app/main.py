import json
import logging
import re
import traceback
from typing import Any
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded

from app.adapters.cache import cache_adapter
from app.adapters.db import db_adapter
from app.adapters.llm import llm_provider
from app.adapters.telemetry import telemetry_adapter
from app.adapters.vector import vector_adapter
from app.auth import AuthenticatedUser, get_current_user, rate_limit_key
from app.config import settings
from app.models import (
    AdvisoryQueryRequest,
    AutoPayActionRequest,
    BudgetUpdateRequest,
    DisputeDraftRequest,
    SyntheticLedgerRequest,
    VoiceLogRequest,
    WhatIfRequest,
)
from app.services.analytics_runner import get_pm_analytics_snapshot
from app.services.autopay import list_autopay_leaks, resolve_autopay_leak
from app.services.circular241_rag import circular241_rag_service
from app.services.duckdb_engine import duckdb_engine
from app.services.merchant_cache import merchant_cache_service
from app.services.pdf_parser import parse_ephemeral_statement
from app.services.synthetic_ledger import generate_synthetic_indian_ledger
from app.services.voice import parse_hinglish_cash_log


logger = logging.getLogger("paisapulse.api")
if not logger.handlers:
    _h = logging.StreamHandler()
    _h.setFormatter(logging.Formatter("%(levelname)s [api] %(message)s"))
    logger.addHandler(_h)
logger.setLevel(logging.INFO)

limiter = Limiter(key_func=rate_limit_key)

app = FastAPI(
    title="PaisaPulse API",
    description="Privacy-First Multi-User Cashflow & UPI Circular 241 Dispute Copilot",
    version="2.0.0",
)
app.state.limiter = limiter


DEFAULT_ALLOWED_ORIGINS = (
    "https://paisapulse-one.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
)
VERCEL_ORIGIN_REGEX = r"^https://.*\.vercel\.app$"


def parse_cors_origins(raw: str) -> list[str]:
    text = (raw or "").strip()
    if not text:
        return []
    items: list[str]
    if text.startswith("["):
        try:
            parsed = json.loads(text)
            items = [str(x) for x in parsed] if isinstance(parsed, list) else [text]
        except Exception:
            items = text.split(",")
    else:
        items = text.split(",")
    cleaned: list[str] = []
    for item in items:
        origin = item.strip().strip('"').strip("'").rstrip("/")
        if origin and origin != "*" and origin not in cleaned:
            cleaned.append(origin)
    return cleaned


def build_allowed_origins(raw: str) -> list[str]:
    origins = parse_cors_origins(raw)
    for required in DEFAULT_ALLOWED_ORIGINS:
        if required not in origins:
            origins.append(required)
    return origins


configured_origins = build_allowed_origins(settings.cors_origins)
configured_origin_regex = settings.cors_origin_regex.strip() or VERCEL_ORIGIN_REGEX
_compiled_origin_regex = re.compile(configured_origin_regex)


def _cors_headers_for_request(request: Request) -> dict[str, str]:
    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if not origin:
        return {}
    if origin in configured_origins or _compiled_origin_regex.match(origin):
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
            "Vary": "Origin",
        }
    return {}


@app.exception_handler(RateLimitExceeded)
def rate_limit_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    return JSONResponse(
        status_code=429,
        headers=_cors_headers_for_request(request),
        content={
            "detail": f"Rate limit exceeded ({exc.detail}). Please try again later.",
        },
    )


@app.exception_handler(Exception)
def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.error(
        "Unhandled exception on %s %s:\n%s",
        request.method,
        request.url.path,
        traceback.format_exc(),
    )
    return JSONResponse(
        status_code=500,
        headers=_cors_headers_for_request(request),
        content={
            "detail": f"Internal server error ({type(exc).__name__}): {exc}",
        },
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=configured_origins,
    allow_origin_regex=configured_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": settings.app_name,
        "adapters": {
            "analytics": "duckdb_in_memory_per_request",
            "db": db_adapter.backend,
            "cache": cache_adapter.backend,
            "vector": vector_adapter.backend,
            "llm": llm_provider.active_provider,
            "voice": "web_speech_api_en_hi",
            "auth": "supabase_jwt_hs256",
        },
        "invariants": {
            "zero_llm_arithmetic": True,
            "dpdp_ephemeral_in_memory": True,
            "dpdp_ephemeral_ttl_hours": settings.ephemeral_ttl_hours,
            "sebi_refusal_guard": True,
            "rls_multi_tenant_isolation": True,
        },
    }


@app.get("/api/ledger/state")
def get_persisted_ledger_state(
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    """Hydrates a returning signed-in user's persisted Supabase ledger (zero client-supplied user_id)."""
    sts = duckdb_engine.compute_safe_to_spend(
        user.user_id, include_ai_summary=False, is_guest=user.is_guest
    )
    if not sts.get("ledger_loaded"):
        return {
            "user_id": user.user_id,
            "is_guest": user.is_guest,
            "ledger_loaded": False,
        }
    return {
        "user_id": user.user_id,
        "is_guest": user.is_guest,
        "ledger_loaded": True,
        "safe_to_spend": sts,
        "autopay": list_autopay_leaks(user.user_id, is_guest=user.is_guest),
        "failed_upi_debits": duckdb_engine.get_failed_upi_debits(user.user_id, is_guest=user.is_guest),
        "recent_transactions": duckdb_engine.get_recent_transactions(
            user.user_id, limit=50, is_guest=user.is_guest
        ),
    }


@app.post("/api/ledger/synthetic")
def load_synthetic_ledger(
    req: SyntheticLedgerRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    # Always use verified JWT user_id or isolated guest session (never trust req.user_id)
    uid = user.user_id
    is_guest = user.is_guest

    raw_rows, budget_defaults = generate_synthetic_indian_ledger()
    norm = merchant_cache_service.normalize_transactions(raw_rows)
    rows = norm["rows"]

    total_pii = sum(int(r.get("pii_tokens_masked", 0)) for r in rows)
    total_inj = sum(int(r.get("injections_blocked", 0)) for r in rows)
    telemetry_adapter.record_pii_scrub(total_pii, total_inj)

    loaded_count = duckdb_engine.load_ledger(uid, rows, budget_defaults, is_guest=is_guest)
    db_adapter.log_statement_upload(
        uid,
        source_type="synthetic",
        rows_parsed=loaded_count,
        pii_tokens_masked=total_pii,
        injections_blocked=total_inj,
        cache_hit_rate=norm["batch_cache_hit_rate"],
        is_guest=is_guest,
    )

    autopay = list_autopay_leaks(uid, is_guest=is_guest)
    db_adapter.upsert_user(
        uid,
        exp_a_variant=req.exp_a_variant,
        day0_leak_surfaced=autopay["active_leak_count"] > 0,
        is_guest=is_guest,
    )
    safe_to_spend = duckdb_engine.compute_safe_to_spend(uid, is_guest=is_guest)
    failed_debits = duckdb_engine.get_failed_upi_debits(uid, is_guest=is_guest)

    telemetry_adapter.capture(
        uid,
        "ledger_loaded",
        {
            "source": "synthetic_90d_indian_ledger",
            "rows": loaded_count,
            "exp_a_variant": req.exp_a_variant,
            "cache_hit_rate": norm["batch_cache_hit_rate"],
            "pii_tokens_masked": total_pii,
            "leaks_found": autopay["active_leak_count"],
        },
        is_guest=is_guest,
    )

    return {
        "user_id": uid,
        "is_guest": is_guest,
        "rows_loaded": loaded_count,
        "pii_tokens_masked": total_pii,
        "injections_blocked": total_inj,
        "cache_hit_rate": norm["batch_cache_hit_rate"],
        "cumulative_cache_hit_rate": norm["cumulative_cache_hit_rate"],
        "safe_to_spend": safe_to_spend,
        "autopay": autopay,
        "failed_upi_debits": failed_debits,
        "recent_transactions": duckdb_engine.get_recent_transactions(uid, limit=50, is_guest=is_guest),
    }


@app.post("/api/ledger/upload")
@limiter.limit("5/hour")
async def upload_statement(
    request: Request,
    file: UploadFile = File(...),
    exp_a_variant: str = Form("treatment_reveal"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    uid = user.user_id
    is_guest = user.is_guest

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded statement file is empty.")

    filename = file.filename or "statement.csv"
    parsed = parse_ephemeral_statement(filename, content)
    rows = parsed["rows"]
    if not rows:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Could not parse transactions from '{filename}'. Expected a header row with Date, "
                "Narration/Description, and Withdrawal/Debit or Deposit/Credit columns (HDFC/SBI/ICICI/Axis/Kotak)."
            ),
        )

    norm = merchant_cache_service.normalize_transactions(rows)
    rows = norm["rows"]
    total_pii = sum(int(r.get("pii_tokens_masked", 0)) for r in rows)
    total_inj = sum(int(r.get("injections_blocked", 0)) for r in rows)
    telemetry_adapter.record_pii_scrub(total_pii, total_inj)

    balance_rows = [(idx, r) for idx, r in enumerate(rows) if r.get("closing_balance") is not None]
    if balance_rows:
        _, latest_row = max(balance_rows, key=lambda pair: (pair[1]["txn_date"], pair[0]))
        inferred_cash = round(float(latest_row["closing_balance"]), 2)
    else:
        credits = sum(r["amount"] for r in rows if r["txn_type"] == "credit")
        debits = sum(r["amount"] for r in rows if r["txn_type"] == "debit")
        inferred_cash = max(round(credits - debits, 2), 25000.0)

    budget = {
        "liquid_cash": inferred_cash,
        "fixed_bills": 15000.0,
        "savings_goal": 8000.0,
        "remaining_days": 15,
    }

    loaded_count = duckdb_engine.load_ledger(uid, rows, budget, is_guest=is_guest)
    source_type = "pdf" if filename.lower().endswith(".pdf") else "csv"
    db_adapter.log_statement_upload(
        uid,
        source_type=source_type,
        rows_parsed=loaded_count,
        pii_tokens_masked=total_pii,
        injections_blocked=total_inj,
        cache_hit_rate=norm["batch_cache_hit_rate"],
        is_guest=is_guest,
    )

    autopay = list_autopay_leaks(uid, is_guest=is_guest)
    db_adapter.upsert_user(
        uid,
        exp_a_variant=exp_a_variant,
        day0_leak_surfaced=autopay["active_leak_count"] > 0,
        is_guest=is_guest,
    )

    telemetry_adapter.capture(
        uid,
        "ledger_loaded",
        {
            "source": "ephemeral_in_memory_upload",
            "rows": loaded_count,
            "stored_on_disk": False,
            "pii_tokens_masked": total_pii,
        },
        is_guest=is_guest,
    )

    return {
        "user_id": uid,
        "is_guest": is_guest,
        "rows_loaded": loaded_count,
        "stored_on_disk": False,
        "temp_file_deleted": parsed["temp_file_deleted"],
        "ttl_policy_hours": parsed["ttl_policy_hours"],
        "pii_tokens_masked": total_pii,
        "injections_blocked": total_inj,
        "cache_hit_rate": norm["batch_cache_hit_rate"],
        "safe_to_spend": duckdb_engine.compute_safe_to_spend(uid, is_guest=is_guest),
        "autopay": autopay,
        "failed_upi_debits": duckdb_engine.get_failed_upi_debits(uid, is_guest=is_guest),
        "recent_transactions": duckdb_engine.get_recent_transactions(uid, limit=50, is_guest=is_guest),
    }


@app.get("/api/safe-to-spend")
def get_safe_to_spend(
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    result = duckdb_engine.compute_safe_to_spend(user.user_id, is_guest=user.is_guest)
    if result.get("ledger_loaded"):
        telemetry_adapter.capture(
            user.user_id,
            "safe_to_spend_checked",
            {"daily_safe_to_spend": result["daily_safe_to_spend"]},
            is_guest=user.is_guest,
        )
    return result


@app.put("/api/safe-to-spend/budget")
def update_budget(
    req: BudgetUpdateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    duckdb_engine.update_budget(
        user_id=user.user_id,
        liquid_cash=req.liquid_cash,
        fixed_bills=req.fixed_bills,
        savings_goal=req.savings_goal,
        remaining_days=req.remaining_days,
        is_guest=user.is_guest,
    )
    updated = duckdb_engine.compute_safe_to_spend(user.user_id, is_guest=user.is_guest)
    telemetry_adapter.capture(
        user.user_id,
        "safe_to_spend_checked",
        {"trigger": "budget_slider_update", "daily_safe_to_spend": updated["daily_safe_to_spend"]},
        is_guest=user.is_guest,
    )
    return updated


@app.post("/api/safe-to-spend/what-if")
def what_if_simulator(
    req: WhatIfRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    result = duckdb_engine.simulate_what_if(
        user.user_id, req.purchase_amount, req.purchase_label, is_guest=user.is_guest
    )
    telemetry_adapter.capture(
        user.user_id,
        "safe_to_spend_checked",
        {
            "trigger": "what_if",
            "purchase_amount": req.purchase_amount,
            "new_daily": result["new_daily_safe_to_spend"],
        },
        is_guest=user.is_guest,
    )
    return result


@app.get("/api/autopay")
def get_autopay(
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    return list_autopay_leaks(user.user_id, is_guest=user.is_guest)


@app.post("/api/autopay/{merchant_name}/action")
def autopay_action(
    merchant_name: str,
    req: AutoPayActionRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    return resolve_autopay_leak(user.user_id, merchant_name, req.action, is_guest=user.is_guest)


@app.post("/api/voice/log")
def log_voice_expense(
    req: VoiceLogRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    items = parse_hinglish_cash_log(req.transcript)
    if not items:
        raise HTTPException(
            status_code=422,
            detail="No rupee amounts detected in transcript. Try e.g. 'auto 60 rupaye aur chai 20'.",
        )

    total_deducted = duckdb_engine.insert_cash_expenses(user.user_id, items, is_guest=user.is_guest)
    updated_sts = duckdb_engine.compute_safe_to_spend(user.user_id, is_guest=user.is_guest)

    telemetry_adapter.capture(
        user.user_id,
        "voice_expense_logged",
        {
            "language": req.language,
            "items_count": len(items),
            "total_amount": total_deducted,
            "new_daily_safe_to_spend": updated_sts["daily_safe_to_spend"],
        },
        is_guest=user.is_guest,
    )

    return {
        "parsed_items": items,
        "total_logged_inr": total_deducted,
        "safe_to_spend": updated_sts,
        "recent_transactions": duckdb_engine.get_recent_transactions(
            user.user_id, limit=50, is_guest=user.is_guest
        ),
    }


@app.get("/api/disputes/failed-transactions")
def list_failed_debits(
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    return {
        "user_id": user.user_id,
        "failed_upi_debits": duckdb_engine.get_failed_upi_debits(user.user_id, is_guest=user.is_guest),
    }


@app.post("/api/disputes/draft")
@limiter.limit("20/day")
def draft_circular241_dispute(
    request: Request,
    req: DisputeDraftRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    failed_list = duckdb_engine.get_failed_upi_debits(user.user_id, is_guest=user.is_guest)
    if not failed_list:
        raise HTTPException(
            status_code=404,
            detail="No failed_debited UPI transactions found. Load the Synthetic Indian Ledger or upload a statement first.",
        )

    target = (
        next((f for f in failed_list if f["txn_id"] == req.txn_id), None)
        if req.txn_id
        else failed_list[0]
    )
    if not target:
        raise HTTPException(status_code=404, detail=f"Transaction {req.txn_id} not found.")

    draft = circular241_rag_service.draft_dispute_email(
        failed_txn=target,
        urcs_code=req.urcs_code,
        recipient_type=req.recipient_type,
        user_bank_name=req.user_bank_name,
    )
    telemetry_adapter.capture(
        user.user_id,
        "dispute_drafted",
        {
            "urcs_code": req.urcs_code,
            "recipient_type": req.recipient_type,
            "accrued_penalty_inr": draft["accrued_penalty_inr"],
            "citations": draft["citation_ids"],
        },
        is_guest=user.is_guest,
    )
    return {"transaction": target, "draft": draft}


@app.post("/api/guardrails/query")
@limiter.limit("20/day")
def query_with_sebi_guardrail(
    request: Request,
    req: AdvisoryQueryRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    refusal = circular241_rag_service.check_regulatory_refusal(req.query)
    if refusal["refused"]:
        return {
            "refused": True,
            "reason": refusal["reason"],
            "answer": refusal["response"],
            "citations": [],
        }

    chunks = circular241_rag_service.retrieve(req.query, top_k=3)
    return {
        "refused": False,
        "reason": None,
        "answer": chunks[0]["content"] if chunks else "Use the Safe-to-Spend or Dispute Copilot tabs for deterministic insights.",
        "citations": [{"id": c["id"], "title": c["title"]} for c in chunks],
    }


@app.get("/api/analytics/pm-dashboard")
def get_pm_dashboard(
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    guardrails = telemetry_adapter.get_guardrail_metrics()
    sql_outputs = get_pm_analytics_snapshot(user.user_id, is_guest=user.is_guest)
    return {
        "merchant_cache_hit_rate": merchant_cache_service.cache_hit_rate,
        "seeded_merchants_count": 50,
        "llm_batches_called": merchant_cache_service.llm_batches,
        "guardrails": guardrails,
        "sql_outputs": sql_outputs,
        "adapters": {
            "db": db_adapter.backend,
            "cache": cache_adapter.backend,
            "vector": vector_adapter.backend,
            "llm": llm_provider.active_provider,
            "auth": "supabase_jwt_hs256",
        },
    }


@app.delete("/api/account/data")
def delete_my_account_data(
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, Any]:
    """DPDP Act 2025 Right to Erasure: permanently deletes all data for the verified user."""
    result = db_adapter.delete_all_user_data(user.user_id, is_guest=user.is_guest)
    return {
        **result,
        "message": "All your PaisaPulse transactions, budgets, alerts, and events have been permanently erased.",
    }
