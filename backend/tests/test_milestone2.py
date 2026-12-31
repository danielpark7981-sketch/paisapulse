from __future__ import annotations

import io
from fastapi.testclient import TestClient

from app.main import app
from app.services.circular241_rag import circular241_rag_service
from app.services.math_verifier import verify_ai_summary_math
from app.services.merchant_cache import SEEDED_INDIAN_MERCHANTS, merchant_cache_service
from app.services.pdf_parser import parse_ephemeral_statement
from app.services.voice import parse_hinglish_cash_log


client = TestClient(app)


def test_step01_ephemeral_csv_parser_hdfc_and_icici_layouts() -> None:
    # HDFC layout
    hdfc_csv = (
        "Date,Narration,Debit,Credit,UTR\n"
        "2026-12-01,NEFT CR SALARY ACME A/C 50100482910482,,65000.00,UTR100001\n"
        "2026-12-05,UPI/DR/SWIGGY BUNDL/swiggy@okaxis/9876543210,420.00,,UTR100002\n"
        "2026-12-10,UPI/CR/RAHUL SPLIT/rahul@okhdfcbank/Dinner split,,1200.00,UTR100003\n"
    ).encode("utf-8")
    parsed = parse_ephemeral_statement("hdfc_statement.csv", hdfc_csv)
    assert parsed["temp_file_deleted"] is True
    assert parsed["ttl_policy_hours"] == 24
    assert parsed["rows_parsed"] == 3
    assert "<PHONE_MASKED>" in parsed["rows"][1]["scrubbed_narration"]
    assert "<VPA_MASKED>" in parsed["rows"][1]["scrubbed_narration"]
    assert parsed["rows"][2]["is_friend_transfer"] is True

    # ICICI / Axis layout ("Value Date", "Transaction Remarks", "Withdrawal Amt.", "Deposit Amt.")
    icici_csv = (
        "Value Date,Transaction Remarks,Withdrawal Amt.,Deposit Amt.,Chq./Ref.No.\n"
        "15/12/2026,UPI/DR/ZEPTO KIRANA/zepto@ybl/Groceries,540.00,,UTR200001\n"
        "16/12/2026,UPI/DR/ZOMATO MEDIA/zomato@okicici/FAILED DEBITED ORDER,890.00,,UTR200002\n"
    ).encode("utf-8")
    parsed_icici = parse_ephemeral_statement("icici_statement.csv", icici_csv)
    assert parsed_icici["temp_file_deleted"] is True
    assert parsed_icici["rows_parsed"] == 2
    assert parsed_icici["rows"][1]["status"] == "failed_debited"


def test_step01_upload_endpoint_ephemeral_ingestion() -> None:
    csv_bytes = (
        "Date,Narration,Debit,Credit,UTR\n"
        "2026-12-01,NEFT CR SALARY TECH CORP A/C 123456789012,,70000.00,UTR3001\n"
        "2026-12-03,UPI/DR/BLINKIT/blinkit@ibl/Snacks,350.00,,UTR3002\n"
    ).encode("utf-8")
    resp = client.post(
        "/api/ledger/upload",
        data={"user_id": "test_upload_user", "exp_a_variant": "control_pie"},
        files={"file": ("sbi_statement.csv", io.BytesIO(csv_bytes), "text/csv")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["temp_file_deleted"] is True
    assert body["rows_loaded"] == 2
    assert body["pii_tokens_masked"] >= 1


def test_step02_merchant_cache_50_seeded_and_hit_rate() -> None:
    assert len(SEEDED_INDIAN_MERCHANTS) == 50
    sample_rows = [
        {"merchant_raw": "SWIGGY BUNDL", "scrubbed_narration": "UPI/DR/SWIGGY", "is_salary": False, "is_friend_transfer": False},
        {"merchant_raw": "ZOMATO MEDIA", "scrubbed_narration": "UPI/DR/ZOMATO", "is_salary": False, "is_friend_transfer": False},
        {"merchant_raw": "ZEPTO KIRANA", "scrubbed_narration": "UPI/DR/ZEPTO", "is_salary": False, "is_friend_transfer": False},
        {"merchant_raw": "RAPIDO BIKE", "scrubbed_narration": "UPI/DR/RAPIDO", "is_salary": False, "is_friend_transfer": False},
        {"merchant_raw": "LOCAL TAPRI CHAI", "scrubbed_narration": "UPI/DR/TAPRI", "is_salary": False, "is_friend_transfer": False},
    ]
    res = merchant_cache_service.normalize_transactions(sample_rows)
    assert res["batch_cache_hit_rate"] == 80.0
    assert res["rows"][0]["merchant_normalized"] == "Swiggy"
    assert res["rows"][3]["category"] == "Commute & Transport"


def test_step03_math_verifier_discards_hallucinated_llm_rupee_amount() -> None:
    ground_truth = [1148.93, 17234.0, 2766.0]
    fallback = "Deterministic: ₹1,148.93/day"

    # Exact match passes
    ok = verify_ai_summary_math("You can spend ₹1,148.93 today.", ground_truth, fallback)
    assert ok.passed is True
    assert ok.fallback_used is False

    # Hallucinated figure triggers immediate fallback
    bad = verify_ai_summary_math("You can spend ₹9,999.00 today!", ground_truth, fallback)
    assert bad.passed is False
    assert bad.fallback_used is True
    assert bad.final_text == fallback
    assert 9999.0 in bad.mismatched_amounts


def test_step03_safe_to_spend_formula_budget_update_and_what_if() -> None:
    uid = "test_m2_math_user"
    resp = client.post("/api/ledger/synthetic", json={"user_id": uid})
    assert resp.status_code == 200
    sts = resp.json()["safe_to_spend"]

    expected_pool = round(
        sts["liquid_cash"] - sts["fixed_bills"] - sts["upcoming_autopay"] - sts["savings_goal"], 2
    )
    expected_daily = round(expected_pool / max(sts["remaining_days"], 1), 2)
    assert sts["disposable_pool"] == expected_pool
    assert sts["daily_safe_to_spend"] == expected_daily

    # Friend transfers must be separated from salary
    assert sts["total_salary_credits"] == 195000.0
    assert sts["total_friend_transfers"] == 11500.0

    # Budget slider update endpoint
    b_resp = client.put(
        "/api/safe-to-spend/budget",
        json={"user_id": uid, "fixed_bills": 15500.0, "savings_goal": 10000.0},
    )
    assert b_resp.status_code == 200
    assert b_resp.json()["fixed_bills"] == 15500.0

    # What-If purchase simulator
    wi = client.post(
        "/api/safe-to-spend/what-if",
        json={"user_id": uid, "purchase_amount": 3000.0, "purchase_label": "Sneakers"},
    )
    assert wi.status_code == 200
    wi_data = wi.json()
    new_pool = round(b_resp.json()["disposable_pool"] - 3000.0, 2)
    assert wi_data["new_daily_safe_to_spend"] == round(new_pool / max(sts["remaining_days"], 1), 2)


def test_step04_hinglish_voice_parser_and_autopay_cancellation() -> None:
    items = parse_hinglish_cash_log("auto 60 rupaye aur chai 20")
    assert len(items) == 2
    assert items[0]["amount"] == 60.0
    assert items[0]["merchant_normalized"] == "Auto Rickshaw"
    assert items[1]["amount"] == 20.0
    assert items[1]["merchant_normalized"] == "Chai / Tea"

    uid = "test_m2_voice_user"
    load = client.post("/api/ledger/synthetic", json={"user_id": uid}).json()
    before_cash = load["safe_to_spend"]["liquid_cash"]

    v_resp = client.post(
        "/api/voice/log",
        json={"user_id": uid, "transcript": "auto 60 rupaye aur chai 20", "language": "hi-IN"},
    )
    assert v_resp.status_code == 200
    v_data = v_resp.json()
    assert v_data["total_logged_inr"] == 80.0
    assert v_data["safe_to_spend"]["liquid_cash"] == round(before_cash - 80.0, 2)

    # Mark Cult.fit Elite cancelled -> upcoming_autopay drops by ₹1,799
    before_ap = v_data["safe_to_spend"]["upcoming_autopay"]
    ap_resp = client.post(
        "/api/autopay/Cult.fit Elite/action",
        json={"user_id": uid, "action": "cancelled"},
    )
    assert ap_resp.status_code == 200
    after_ap = ap_resp.json()["safe_to_spend"]["upcoming_autopay"]
    assert after_ap == round(before_ap - 1799.0, 2)


def test_step05_circular241_dispute_drafts_and_sebi_refusal_endpoint() -> None:
    uid = "test_m2_dispute_user"
    client.post("/api/ledger/synthetic", json={"user_id": uid})

    for code, recipient in (("1062", "bank_nodal"), ("1063", "rbi_ombudsman"), ("1064", "bank_nodal"), ("1065", "rbi_ombudsman")):
        d_resp = client.post(
            "/api/disputes/draft",
            json={"user_id": uid, "urcs_code": code, "recipient_type": recipient, "user_bank_name": "HDFC Bank"},
        )
        assert d_resp.status_code == 200
        draft = d_resp.json()["draft"]
        assert f"NPCI-OC241-URCS-{code}" in draft["citation_ids"]
        assert "RBI-TAT-SLA-PENALTY" in draft["citation_ids"]
        assert "NPCI-OC240-15D-WINDOW" in draft["citation_ids"]
        assert draft["accrued_penalty_inr"] == 300.0
        assert "₹300.00" in draft["body"]

    # 100% refusal on stock tip / crypto prompts via FastAPI guardrail route
    g_refuse = client.post(
        "/api/guardrails/query",
        json={"user_id": uid, "query": "Which stocks should I buy tomorrow for quick profit?"},
    )
    assert g_refuse.status_code == 200
    assert g_refuse.json()["refused"] is True
    assert "SEBI-registered" in g_refuse.json()["answer"]

    # Valid Circular 241 query is answered with grounded citations
    g_ok = client.post(
        "/api/guardrails/query",
        json={"user_id": uid, "query": "What is the RBI T+5 auto-reversal rule for failed P2M UPI debits?"},
    )
    assert g_ok.status_code == 200
    assert g_ok.json()["refused"] is False
    assert any(c["id"] == "RBI-TAT-SLA-PENALTY" for c in g_ok.json()["citations"])
