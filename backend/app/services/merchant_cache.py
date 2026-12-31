from __future__ import annotations

import json
from typing import Any

from app.adapters.cache import cache_adapter
from app.adapters.llm import llm_provider


# 50 Seeded Indian UPI Merchants -> normalized at ₹0 LLM cost
SEEDED_INDIAN_MERCHANTS: dict[str, dict[str, str]] = {
    "swiggy": {"name": "Swiggy", "category": "Food & Dining"},
    "zomato": {"name": "Zomato", "category": "Food & Dining"},
    "zepto": {"name": "Zepto", "category": "Groceries & Quick-Comm"},
    "blinkit": {"name": "Blinkit", "category": "Groceries & Quick-Comm"},
    "grofers": {"name": "Blinkit", "category": "Groceries & Quick-Comm"},
    "instamart": {"name": "Swiggy Instamart", "category": "Groceries & Quick-Comm"},
    "bigbasket": {"name": "BigBasket", "category": "Groceries & Quick-Comm"},
    "dmart": {"name": "DMart", "category": "Groceries & Quick-Comm"},
    "rapido": {"name": "Rapido", "category": "Commute & Transport"},
    "uber": {"name": "Uber", "category": "Commute & Transport"},
    "ola": {"name": "Ola", "category": "Commute & Transport"},
    "namma yatri": {"name": "Namma Yatri", "category": "Commute & Transport"},
    "blu smart": {"name": "BluSmart", "category": "Commute & Transport"},
    "irctc": {"name": "IRCTC", "category": "Travel"},
    "makemytrip": {"name": "MakeMyTrip", "category": "Travel"},
    "indigo": {"name": "IndiGo", "category": "Travel"},
    "airtel": {"name": "Airtel", "category": "Telecom & Bills"},
    "jio": {"name": "Jio", "category": "Telecom & Bills"},
    "vodafone": {"name": "Vi", "category": "Telecom & Bills"},
    "act fibernet": {"name": "ACT Fibernet", "category": "Telecom & Bills"},
    "bescom": {"name": "BESCOM", "category": "Telecom & Bills"},
    "cultfit": {"name": "Cult.fit Elite", "category": "Fitness & Wellness"},
    "cult.fit": {"name": "Cult.fit Elite", "category": "Fitness & Wellness"},
    "netflix": {"name": "Netflix", "category": "Subscriptions"},
    "spotify": {"name": "Spotify", "category": "Subscriptions"},
    "hotstar": {"name": "Disney+ Hotstar", "category": "Subscriptions"},
    "youtube": {"name": "YouTube Premium", "category": "Subscriptions"},
    "adobe": {"name": "Adobe Creative Cloud", "category": "Subscriptions"},
    "apple": {"name": "Apple Services", "category": "Subscriptions"},
    "google play": {"name": "Google Play", "category": "Subscriptions"},
    "amazon": {"name": "Amazon", "category": "Shopping"},
    "flipkart": {"name": "Flipkart", "category": "Shopping"},
    "myntra": {"name": "Myntra", "category": "Shopping"},
    "nykaa": {"name": "Nykaa", "category": "Shopping"},
    "ajio": {"name": "Ajio", "category": "Shopping"},
    "meesho": {"name": "Meesho", "category": "Shopping"},
    "decathlon": {"name": "Decathlon", "category": "Shopping"},
    "croma": {"name": "Croma", "category": "Shopping"},
    "starbucks": {"name": "Starbucks", "category": "Food & Dining"},
    "third wave": {"name": "Third Wave Coffee", "category": "Food & Dining"},
    "blue tokai": {"name": "Blue Tokai", "category": "Food & Dining"},
    "dominos": {"name": "Domino's", "category": "Food & Dining"},
    "mcdonalds": {"name": "McDonald's", "category": "Food & Dining"},
    "bookmyshow": {"name": "BookMyShow", "category": "Entertainment"},
    "pvr": {"name": "PVR INOX", "category": "Entertainment"},
    "cred": {"name": "CRED", "category": "Bills & Credit"},
    "phonepe": {"name": "PhonePe", "category": "UPI Transfer"},
    "paytm": {"name": "Paytm", "category": "UPI Transfer"},
    "1mg": {"name": "Tata 1mg", "category": "Health & Pharmacy"},
    "apollo": {"name": "Apollo Pharmacy", "category": "Health & Pharmacy"},
}


class MerchantCacheService:
    def __init__(self) -> None:
        self.total_lookups: int = 0
        self.cache_hits: int = 0
        self.llm_batches: int = 0
        self._seed_cache()

    def _seed_cache(self) -> None:
        for key, val in SEEDED_INDIAN_MERCHANTS.items():
            cache_adapter.set_json(f"merchant:{key}", val)

    @property
    def cache_hit_rate(self) -> float:
        if self.total_lookups == 0:
            return 100.0
        return round((self.cache_hits / self.total_lookups) * 100.0, 2)

    def _match_seeded(self, raw_text: str) -> dict[str, str] | None:
        lower = raw_text.lower()
        # Direct cache key check first
        cached = cache_adapter.get_json(f"merchant:{lower.strip()}")
        if cached:
            return cached
        # Substring match across the 50 seeded Indian UPI merchants
        for key in SEEDED_INDIAN_MERCHANTS:
            if key in lower:
                hit = cache_adapter.get_json(f"merchant:{key}") or SEEDED_INDIAN_MERCHANTS[key]
                return hit
        return None

    def normalize_transactions(self, rows: list[dict[str, Any]]) -> dict[str, Any]:
        """
        Normalizes merchant names & categories:
        - Checks 50-merchant Redis/in-memory cache first (₹0 LLM cost).
        - Batches unmatched strings (20 rows/call) to Gemini Flash strict JSON.
        - Returns live cache_hit_rate.
        """
        unmatched_indices: list[int] = []
        batch_hits = 0

        for i, row in enumerate(rows):
            self.total_lookups += 1
            if row.get("is_salary"):
                row["merchant_normalized"] = "Employer Salary"
                row["category"] = "Salary"
                self.cache_hits += 1
                batch_hits += 1
                continue
            if row.get("is_friend_transfer"):
                row["merchant_normalized"] = row["merchant_raw"].title()
                row["category"] = "Friend Transfer"
                self.cache_hits += 1
                batch_hits += 1
                continue

            hit = self._match_seeded(f"{row.get('merchant_raw', '')} {row.get('scrubbed_narration', '')}")
            if hit:
                row["merchant_normalized"] = hit["name"]
                row["category"] = hit["category"]
                self.cache_hits += 1
                batch_hits += 1
            else:
                unmatched_indices.append(i)

        # Batch unmatched strings (20 rows per Gemini Flash call)
        for start in range(0, len(unmatched_indices), 20):
            chunk_indices = unmatched_indices[start : start + 20]
            raw_list = [rows[idx]["merchant_raw"] for idx in chunk_indices]
            prompt = (
                "Normalize these Indian UPI merchant strings into strict JSON array of objects "
                'with keys "raw", "name", "category". Categories: Food & Dining, Groceries & Quick-Comm, '
                "Commute & Transport, Subscriptions, Shopping, Telecom & Bills, Entertainment, Other.\n"
                f"Input: {json.dumps(raw_list)}"
            )
            llm_result = llm_provider.generate_json(prompt, trace_name="merchant_batch_normalize")
            if isinstance(llm_result, list):
                self.llm_batches += 1
                mapped = {item.get("raw", ""): item for item in llm_result if isinstance(item, dict)}
                for idx in chunk_indices:
                    raw_m = rows[idx]["merchant_raw"]
                    item = mapped.get(raw_m)
                    if item and item.get("name"):
                        norm_val = {"name": item["name"], "category": item.get("category", "Other")}
                        rows[idx]["merchant_normalized"] = norm_val["name"]
                        rows[idx]["category"] = norm_val["category"]
                        cache_adapter.set_json(f"merchant:{raw_m.lower().strip()}", norm_val)
                    else:
                        rows[idx]["merchant_normalized"] = raw_m.title()
                        rows[idx]["category"] = "Other"
            else:
                # Zero-cost deterministic fallback when GEMINI_API_KEY is unset
                for idx in chunk_indices:
                    raw_m = rows[idx]["merchant_raw"]
                    rows[idx]["merchant_normalized"] = raw_m.title()
                    rows[idx]["category"] = "Other"

        local_hit_rate = round((batch_hits / len(rows)) * 100.0, 2) if rows else 100.0
        return {
            "rows": rows,
            "seeded_merchants_count": len(SEEDED_INDIAN_MERCHANTS),
            "batch_cache_hit_rate": local_hit_rate,
            "cumulative_cache_hit_rate": self.cache_hit_rate,
            "unmatched_count": len(unmatched_indices),
            "llm_batches_called": self.llm_batches,
        }


merchant_cache_service = MerchantCacheService()
