from __future__ import annotations

import re
from typing import Iterable

from app.adapters.telemetry import telemetry_adapter
from app.models import MathVerificationResult


# Matches ₹1,234.56, ₹ 500, Rs. 1,499, INR 2450.00
RUPEE_AMOUNT_RE = re.compile(
    r"(?:₹|Rs\.?|INR)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
    re.IGNORECASE,
)


def extract_rupee_amounts(text: str) -> list[float]:
    amounts: list[float] = []
    for match in RUPEE_AMOUNT_RE.finditer(text):
        raw_num = match.group(1).replace(",", "")
        try:
            amounts.append(round(float(raw_num), 2))
        except ValueError:
            continue
    return amounts


def verify_ai_summary_math(
    ai_text: str | None,
    ground_truth_values: Iterable[float],
    deterministic_fallback_text: str,
) -> MathVerificationResult:
    """
    NON-NEGOTIABLE INVARIANT #1 (ZERO-LLM-ARITHMETIC):
    Extracts every ₹ amount from any AI-generated summary and asserts an exact
    match (0.0% discrepancy) against DuckDB ground-truth values.
    On ANY mismatch (or empty AI text), discards the LLM text and falls back
    to the raw deterministic UI summary.
    """
    allowed = {round(float(v), 2) for v in ground_truth_values}
    # Also allow rounded whole-rupee equivalents only if exact integer matches
    if not ai_text or not ai_text.strip():
        telemetry_adapter.record_math_check(passed=True, fallback_used=True)
        return MathVerificationResult(
            passed=True,
            extracted_amounts=[],
            mismatched_amounts=[],
            fallback_used=True,
            final_text=deterministic_fallback_text,
        )

    extracted = extract_rupee_amounts(ai_text)
    mismatched = [amt for amt in extracted if amt not in allowed]

    if mismatched:
        telemetry_adapter.record_math_check(passed=False, fallback_used=True)
        return MathVerificationResult(
            passed=False,
            extracted_amounts=extracted,
            mismatched_amounts=mismatched,
            fallback_used=True,
            final_text=deterministic_fallback_text,
        )

    telemetry_adapter.record_math_check(passed=True, fallback_used=False)
    return MathVerificationResult(
        passed=True,
        extracted_amounts=extracted,
        mismatched_amounts=[],
        fallback_used=False,
        final_text=ai_text,
    )
