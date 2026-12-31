from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class TransactionRecord(BaseModel):
    txn_id: str
    txn_date: str
    scrubbed_narration: str
    merchant_raw: str
    merchant_normalized: str
    category: str
    amount: float
    txn_type: Literal["debit", "credit"]
    channel: str = "UPI"
    status: Literal["success", "failed_debited", "reversed"] = "success"
    is_friend_transfer: bool = False
    is_salary: bool = False
    is_autopay: bool = False
    utr_reference: Optional[str] = None
    pii_tokens_masked: int = 0


class SyntheticLedgerRequest(BaseModel):
    user_id: str = Field(default="demo_user_genz", min_length=1, max_length=64)
    exp_a_variant: Literal["control_pie", "treatment_reveal"] = "treatment_reveal"


class BudgetUpdateRequest(BaseModel):
    user_id: str = "demo_user_genz"
    liquid_cash: Optional[float] = None
    fixed_bills: Optional[float] = None
    savings_goal: Optional[float] = None
    remaining_days: Optional[int] = Field(default=None, ge=1, le=31)


class WhatIfRequest(BaseModel):
    user_id: str = "demo_user_genz"
    purchase_amount: float = Field(..., gt=0)
    purchase_label: str = "Planned Purchase"


class VoiceLogRequest(BaseModel):
    user_id: str = "demo_user_genz"
    transcript: str = Field(..., min_length=1)
    language: Literal["en-IN", "hi-IN"] = "hi-IN"


class AutoPayActionRequest(BaseModel):
    user_id: str = "demo_user_genz"
    action: Literal["cancelled", "false_positive", "active"]


class DisputeDraftRequest(BaseModel):
    user_id: str = "demo_user_genz"
    txn_id: Optional[str] = None
    urcs_code: Literal["1062", "1063", "1064", "1065"] = "1062"
    recipient_type: Literal["bank_nodal", "rbi_ombudsman"] = "bank_nodal"
    user_bank_name: str = "HDFC Bank"


class AdvisoryQueryRequest(BaseModel):
    user_id: str = "demo_user_genz"
    query: str = Field(..., min_length=1)


class MathVerificationResult(BaseModel):
    passed: bool
    extracted_amounts: list[float]
    mismatched_amounts: list[float]
    fallback_used: bool
    final_text: str


class SafeToSpendSummary(BaseModel):
    user_id: str
    liquid_cash: float
    fixed_bills: float
    upcoming_autopay: float
    savings_goal: float
    remaining_days: int
    daily_safe_to_spend: float
    disposable_pool: float
    total_salary_credits: float
    total_friend_transfers: float
    friend_transfer_count: int
    category_breakdown: list[dict[str, Any]]
    ai_summary: str
    math_verified: bool
    fallback_used: bool
    verified_by: str = "Verified by DuckDB • 0% LLM Math"
