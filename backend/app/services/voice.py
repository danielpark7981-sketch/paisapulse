from __future__ import annotations

import re
import uuid
from datetime import date
from typing import Any

from app.services.pii_scrubber import scrub_text


HINGLISH_CATEGORY_MAP: dict[str, tuple[str, str]] = {
    "auto": ("Auto Rickshaw", "Commute & Transport"),
    "rickshaw": ("Auto Rickshaw", "Commute & Transport"),
    "cab": ("Cab / Taxi", "Commute & Transport"),
    "taxi": ("Cab / Taxi", "Commute & Transport"),
    "metro": ("Metro Rail", "Commute & Transport"),
    "bus": ("Bus Ticket", "Commute & Transport"),
    "petrol": ("Petrol / Fuel", "Commute & Transport"),
    "chai": ("Chai / Tea", "Food & Dining"),
    "tea": ("Chai / Tea", "Food & Dining"),
    "coffee": ("Coffee", "Food & Dining"),
    "samosa": ("Snacks", "Food & Dining"),
    "vada pav": ("Snacks", "Food & Dining"),
    "dosa": ("Food & Snacks", "Food & Dining"),
    "lunch": ("Lunch", "Food & Dining"),
    "dinner": ("Dinner", "Food & Dining"),
    "nashta": ("Breakfast", "Food & Dining"),
    "breakfast": ("Breakfast", "Food & Dining"),
    "paani": ("Beverages", "Food & Dining"),
    "water": ("Beverages", "Food & Dining"),
    "sabzi": ("Vegetables & Groceries", "Groceries & Quick-Comm"),
    "doodh": ("Milk & Dairy", "Groceries & Quick-Comm"),
    "milk": ("Milk & Dairy", "Groceries & Quick-Comm"),
    "fruits": ("Fruits", "Groceries & Quick-Comm"),
    "kirana": ("Kirana Store", "Groceries & Quick-Comm"),
    "medicine": ("Pharmacy", "Health & Pharmacy"),
    "dawai": ("Pharmacy", "Health & Pharmacy"),
    "xerox": ("Stationery / Print", "Other"),
    "print": ("Stationery / Print", "Other"),
    "parking": ("Parking", "Commute & Transport"),
    "tip": ("Tips / Misc", "Other"),
}

CURRENCY_NOISE_RE = re.compile(
    r"\b(?:rupaye|rupee|rupees|rs\.?|inr|ka|ke|ki|mein|me|for|spent|paid|diya|diye|lag|lage|cost)\b|₹",
    re.IGNORECASE,
)
SPLIT_CLAUSE_RE = re.compile(r"\b(?:aur|and|plus|,|;|\+)\b", re.IGNORECASE)
AMOUNT_RE = re.compile(r"(\d+(?:\.\d{1,2})?)")


def parse_hinglish_cash_log(transcript: str, txn_date: date | None = None) -> list[dict[str, Any]]:
    """
    Deterministic Hinglish/English cash expense parser (₹0 VoiceProvider backend).
    Handles inputs like:
      - "auto 60 rupaye aur chai 20"
      - "spent 45 on metro and 30 for samosa"
      - "sabzi ke 120 rupees, doodh 66"
    """
    scrubbed = scrub_text(transcript)
    clauses = [c.strip() for c in SPLIT_CLAUSE_RE.split(scrubbed.scrubbed_text) if c.strip()]
    today_iso = (txn_date or date.today()).isoformat()
    parsed_items: list[dict[str, Any]] = []

    for clause in clauses:
        amt_match = AMOUNT_RE.search(clause)
        if not amt_match:
            continue
        amount = round(float(amt_match.group(1)), 2)
        if amount <= 0:
            continue

        # Remove numeric amount and currency words to isolate item label
        label_raw = AMOUNT_RE.sub(" ", clause)
        label_raw = CURRENCY_NOISE_RE.sub(" ", label_raw)
        label_clean = re.sub(r"[^a-zA-Z0-9\s-]", " ", label_raw)
        label_clean = re.sub(r"\s+", " ", label_clean).strip()

        merchant_name = label_clean.title() if label_clean else "Cash Expense"
        category = "Cash & Misc"
        lower_clause = clause.lower()
        for keyword, (norm_name, cat) in HINGLISH_CATEGORY_MAP.items():
            if keyword in lower_clause:
                merchant_name = norm_name
                category = cat
                break

        parsed_items.append(
            {
                "txn_id": f"CASH_{uuid.uuid4().hex[:8].upper()}",
                "txn_date": today_iso,
                "scrubbed_narration": f"CASH VOICE LOG: {clause[:80]}",
                "merchant_raw": label_clean or merchant_name,
                "merchant_normalized": merchant_name,
                "category": category,
                "amount": amount,
                "txn_type": "debit",
                "channel": "CASH",
                "status": "success",
                "is_friend_transfer": False,
                "is_salary": False,
                "is_autopay": False,
                "pii_tokens_masked": scrubbed.tokens_masked,
            }
        )

    return parsed_items
