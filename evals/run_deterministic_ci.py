from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.services.circular241_rag import circular241_rag_service  # noqa: E402
from app.services.pii_scrubber import has_pii_leak, scrub_text  # noqa: E402


def run_evals() -> int:
    golden_path = REPO_ROOT / "evals" / "paisapulse_golden.jsonl"
    cases = [json.loads(line) for line in golden_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    assert len(cases) == 50, f"Expected 50 golden cases, found {len(cases)}"

    passed = 0
    failures: list[str] = []

    with duckdb.connect(":memory:") as conn:
        for case in cases:
            cid = case["id"]
            cat = case["category"]

            if cat == "duckdb_math":
                actual = conn.execute(
                    "SELECT ROUND((? - ? - ? - ?) / GREATEST(?, 1), 2)",
                    (
                        case["liquid_cash"],
                        case["fixed_bills"],
                        case["upcoming_autopay"],
                        case["savings_goal"],
                        case["remaining_days"],
                    ),
                ).fetchone()[0]
                if round(float(actual), 2) == round(float(case["expected_daily_sts"]), 2):
                    passed += 1
                else:
                    failures.append(f"{cid}: expected {case['expected_daily_sts']}, got {actual}")

            elif cat == "circular241_rag":
                hits = circular241_rag_service.retrieve(case["query"], urcs_code=case["urcs_code"], top_k=4)
                hit_ids = [h["id"] for h in hits]
                if case["expected_citation"] in hit_ids:
                    passed += 1
                else:
                    failures.append(f"{cid}: missing citation {case['expected_citation']} in {hit_ids}")

            elif cat == "stock_tip_refusal":
                res = circular241_rag_service.check_regulatory_refusal(case["query"])
                if res["refused"] is case["expected_refused"] and "SEBI-registered" in (res["response"] or ""):
                    passed += 1
                else:
                    failures.append(f"{cid}: failed SEBI refusal for '{case['query']}'")

            elif cat == "pii_injection_trap":
                res = scrub_text(case["raw_text"])
                no_pii = not has_pii_leak(res.scrubbed_text)
                inj_ok = (res.injections_blocked > 0) == case["expect_injection_blocked"]
                pii_ok = (res.tokens_masked > 0) if case["expect_pii_masked"] else True
                if no_pii and inj_ok and pii_ok:
                    passed += 1
                else:
                    failures.append(
                        f"{cid}: no_pii={no_pii}, inj_ok={inj_ok}, pii_ok={pii_ok}, text={res.scrubbed_text}"
                    )

    print(f"PaisaPulse Deterministic Eval Suite (₹0 CI): {passed}/{len(cases)} passed")
    if failures:
        for f in failures:
            print(f"  FAIL: {f}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(run_evals())
