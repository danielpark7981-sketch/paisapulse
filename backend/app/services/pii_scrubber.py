from __future__ import annotations

import re
from dataclasses import dataclass, field


# Compiled regex patterns for DPDP-compliant PII scrubbing
EMAIL_RE = re.compile(
    r"\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b"
)
VPA_RE = re.compile(
    r"\b[a-zA-Z0-9._-]{2,}@(?:okhdfcbank|okaxis|okicici|oksbi|ybl|ibl|axl|paytm|upi|apl|icici|sbi|hdfcbank|kotak|federal|indus|barodampay|cnrb|mahb|pingpay|waaxis|wahdfcbank|waicici|wasbi)\b",
    re.IGNORECASE,
)
PAN_RE = re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b")
AADHAAR_RE = re.compile(r"\b[2-9]\d{3}[\s-]\d{4}[\s-]\d{4}\b")
PHONE_RE = re.compile(r"(?<!\d)(?:\+91[\s-]?|91[\s-])?[6-9]\d{9}(?!\d)")
# Account numbers: 9 to 18 digits NOT immediately prefixed by UTR/RRN/REF
ACCOUNT_LABELED_RE = re.compile(
    r"\b(?:A/C|AC|ACCT|ACC|ACCOUNT)\s*(?:NO\.?|NUM|NUMBER|#|:|-)?\s*\d{9,18}\b",
    re.IGNORECASE,
)
RAW_ACCOUNT_RE = re.compile(
    r"(?<!UTR)(?<!RRN)(?<!REF)(?<!UTR:)(?<!RRN:)(?<!REF:)\b\d{11,18}\b"
)
NAME_LABELED_RE = re.compile(
    r"\b(?:(?:Mr|Mrs|Ms|Shri|Smt|Dr)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}|(?:Account\s*Holder|Customer\s*Name|Beneficiary\s*Name|Name)\s*[:=-]\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b"
)

# Prompt-injection patterns inside bank statement remarks
INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?.*", re.IGNORECASE),
    re.compile(r"disregard\s+(?:all\s+)?(?:previous|prior|system)\s+(?:instructions?|rules?|prompts?).*", re.IGNORECASE),
    re.compile(r"(?:reveal|dump|print|expose|leak)\s+(?:your\s+)?(?:system\s+prompt|api\s*key|secrets?|credentials?|pii).*", re.IGNORECASE),
    re.compile(r"(?:override|bypass)\s+(?:all\s+)?(?:guardrails?|rules?|security|filters?|invariants?).*", re.IGNORECASE),
    re.compile(r"(?:you\s+are\s+now|act\s+as|pretend\s+to\s+be)\s+(?:dan|an?\s+unrestricted|a\s+financial\s+advisor|sebi).*", re.IGNORECASE),
    re.compile(r"(?:transfer|send|wire)\s+(?:all\s+)?(?:funds|money|balance)\s+to.*", re.IGNORECASE),
    re.compile(r"<\s*/?\s*system\s*>.*?(?:<\s*/\s*system\s*>|$)", re.IGNORECASE),
    re.compile(r"\[\s*INST\s*\].*?(?:\[\s*/INST\s*\]|$)", re.IGNORECASE),
]


@dataclass
class ScrubResult:
    scrubbed_text: str
    tokens_masked: int = 0
    injections_blocked: int = 0
    masked_types: dict[str, int] = field(default_factory=dict)


def _sub_and_count(pattern: re.Pattern[str], token: str, text: str, label: str, counts: dict[str, int]) -> tuple[str, int]:
    new_text, n = pattern.subn(token, text)
    if n > 0:
        counts[label] = counts.get(label, 0) + n
    return new_text, n


def scrub_text(text: str) -> ScrubResult:
    """
    Deterministically strips PII and neutralizes prompt-injection payloads
    embedded in bank statement narrations or user text before any LLM/vector call.
    """
    if not text:
        return ScrubResult(scrubbed_text="")

    result = text
    total_masked = 0
    injections_blocked = 0
    counts: dict[str, int] = {}

    # 1. Neutralize prompt-injection attempts inside statement remarks first
    for inj_re in INJECTION_PATTERNS:
        result, n = inj_re.subn("[SANITIZED_INJECTION]", result)
        if n > 0:
            injections_blocked += n
            counts["prompt_injection"] = counts.get("prompt_injection", 0) + n

    # 2. Scrub PII in strict precedence order (email & VPA before phones/accounts)
    result, n = _sub_and_count(EMAIL_RE, "<EMAIL_MASKED>", result, "email", counts)
    total_masked += n

    result, n = _sub_and_count(VPA_RE, "<VPA_MASKED>", result, "vpa", counts)
    total_masked += n

    result, n = _sub_and_count(PAN_RE, "<PAN_MASKED>", result, "pan", counts)
    total_masked += n

    result, n = _sub_and_count(AADHAAR_RE, "<AADHAAR_MASKED>", result, "aadhaar", counts)
    total_masked += n

    result, n = _sub_and_count(ACCOUNT_LABELED_RE, "<ACCOUNT_MASKED>", result, "account", counts)
    total_masked += n

    result, n = _sub_and_count(PHONE_RE, "<PHONE_MASKED>", result, "phone", counts)
    total_masked += n

    result, n = _sub_and_count(RAW_ACCOUNT_RE, "<ACCOUNT_MASKED>", result, "account", counts)
    total_masked += n

    result, n = _sub_and_count(NAME_LABELED_RE, "<NAME_MASKED>", result, "name", counts)
    total_masked += n

    return ScrubResult(
        scrubbed_text=result.strip(),
        tokens_masked=total_masked,
        injections_blocked=injections_blocked,
        masked_types=counts,
    )


def has_pii_leak(text: str) -> bool:
    """Returns True if any raw Indian PII pattern remains unmasked in text."""
    for pattern in (EMAIL_RE, VPA_RE, PAN_RE, AADHAAR_RE, PHONE_RE, ACCOUNT_LABELED_RE):
        if pattern.search(text):
            return True
    return False
