from __future__ import annotations

import io
import time
import uuid
from fastapi.testclient import TestClient
import jwt

from app.config import settings
from app.main import app


client = TestClient(app)


def _mint_supabase_jwt(user_uuid: str, email: str, secret: str | None = None) -> str:
    now = int(time.time())
    payload = {
        "sub": user_uuid,
        "email": email,
        "aud": "authenticated",
        "role": "authenticated",
        "iat": now,
        "exp": now + 3600,
    }
    signing_secret = secret or settings.supabase_jwt_secret
    return jwt.encode(payload, signing_secret, algorithm="HS256")


def test_user_a_cannot_access_or_calculate_on_user_b_data_and_dpdp_erasure() -> None:
    user_a = str(uuid.uuid4())
    user_b = str(uuid.uuid4())
    token_a = _mint_supabase_jwt(user_a, "alice@example.in")
    token_b = _mint_supabase_jwt(user_b, "bob@example.in")
    headers_a = {"Authorization": f"Bearer {token_a}"}
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # 1. User A uploads an HDFC CSV with Closing Balance ₹1,51,624.00 and 1 failed debit
    csv_a = (
        "Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n"
        "01/10/2026,NEFT CR-ACME SALARY,NEFT01,01/10/2026,,65000.00,154074.00\n"
        "18/12/2026,UPI/DR/MYNTRA/FAILED TXN NOT REVERSED,UTR991,18/12/2026,2450.00,,151624.00\n"
    ).encode("utf-8")
    res_a = client.post(
        "/api/ledger/upload",
        headers=headers_a,
        files={"file": ("alice_hdfc.csv", io.BytesIO(csv_a), "application/vnd.ms-excel")},
    )
    assert res_a.status_code == 200
    assert res_a.json()["user_id"] == user_a
    assert res_a.json()["stored_on_disk"] is False
    assert res_a.json()["safe_to_spend"]["liquid_cash"] == 151624.0
    assert len(res_a.json()["failed_upi_debits"]) == 1

    # 2. User B uploads a different CSV with Closing Balance ₹42,000.00 and 0 failed debits
    csv_b = (
        "Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n"
        "01/12/2026,NEFT CR-BETA CORP SALARY,NEFT02,01/12/2026,,50000.00,42500.00\n"
        "10/12/2026,UPI/DR/SWIGGY/Dinner,UTR992,10/12/2026,500.00,,42000.00\n"
    ).encode("utf-8")
    res_b = client.post(
        "/api/ledger/upload",
        headers=headers_b,
        files={"file": ("bob_hdfc.csv", io.BytesIO(csv_b), "application/vnd.ms-excel")},
    )
    assert res_b.status_code == 200
    assert res_b.json()["user_id"] == user_b
    assert res_b.json()["safe_to_spend"]["liquid_cash"] == 42000.0
    assert len(res_b.json()["failed_upi_debits"]) == 0

    # 3. Spoofing attempt: User A passes `user_id=user_b` in query & JSON body -> MUST still compute ONLY User A's data
    spoof_sts = client.get(f"/api/safe-to-spend?user_id={user_b}", headers=headers_a)
    assert spoof_sts.status_code == 200
    assert spoof_sts.json()["user_id"] == user_a
    assert spoof_sts.json()["liquid_cash"] == 151624.0

    spoof_whatif = client.post(
        "/api/safe-to-spend/what-if",
        headers=headers_a,
        json={"user_id": user_b, "purchase_amount": 1500.0, "purchase_label": "Spoof Test"},
    )
    assert spoof_whatif.status_code == 200
    # User A's disposable pool uses 151624, NOT User B's 42000
    assert spoof_whatif.json()["new_disposable_pool"] > 100000.0

    # 4. Guest sandbox has ZERO access to User A's or User B's Postgres/SQLite data
    guest_state = client.get(
        f"/api/ledger/state?user_id={user_a}",
        headers={"X-Guest-Session": f"iso_guest_{uuid.uuid4().hex[:8]}"},
    )
    assert guest_state.status_code == 200
    assert guest_state.json()["is_guest"] is True
    assert guest_state.json()["ledger_loaded"] is False

    # 5. Tampered / invalid JWT MUST return 401 Unauthorized (never silently downgrade to guest)
    bad_jwt = _mint_supabase_jwt(user_a, "alice@example.in", secret="wrong-secret-key")
    bad_resp = client.get("/api/safe-to-spend", headers={"Authorization": f"Bearer {bad_jwt}"})
    assert bad_resp.status_code == 401

    # 6. DPDP Right to Erasure: User A erases all data; User B's data remains 100% intact
    del_a = client.delete("/api/account/data", headers=headers_a)
    assert del_a.status_code == 200
    assert del_a.json()["erased"] is True

    after_a = client.get("/api/ledger/state", headers=headers_a)
    assert after_a.status_code == 200
    assert after_a.json()["ledger_loaded"] is False

    after_b = client.get("/api/ledger/state", headers=headers_b)
    assert after_b.status_code == 200
    assert after_b.json()["ledger_loaded"] is True
    assert after_b.json()["safe_to_spend"]["liquid_cash"] == 42000.0

    # Clean up User B test data
    client.delete("/api/account/data", headers=headers_b)


def test_es256_jwks_verification_and_supabase_user_api_fallback(monkeypatch) -> None:
    from types import SimpleNamespace
    from cryptography.hazmat.primitives.asymmetric import ec
    from app import auth

    # 1. Verify ES256 asymmetric token via PyJWKClient path
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()
    uid_es = str(uuid.uuid4())
    now = int(time.time())
    es_token = jwt.encode(
        {
            "sub": uid_es,
            "email": "es256-user@example.in",
            "aud": "authenticated",
            "role": "authenticated",
            "iat": now,
            "exp": now + 3600,
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "supabase-es256-key-1"},
    )

    class _FakeJWKSClient:
        def get_signing_key_from_jwt(self, _tok: str):
            return SimpleNamespace(key=public_key)

    monkeypatch.setattr(auth, "_get_jwks_client", lambda _url: _FakeJWKSClient())
    verified_es = auth.verify_supabase_jwt(es_token)
    assert verified_es.user_id == uid_es
    assert verified_es.email == "es256-user@example.in"
    assert verified_es.is_guest is False

    # 2. Verify /auth/v1/user fallback when local decode fails
    uid_fb = str(uuid.uuid4())

    class _FakeResp:
        status_code = 200
        text = '{"id":"ok"}'

        def json(self):
            return {"id": uid_fb, "email": "fallback@example.in"}

    monkeypatch.setattr(auth.httpx, "get", lambda *args, **kwargs: _FakeResp())
    verified_fb = auth.verify_supabase_jwt("opaque-or-rotated-token")
    assert verified_fb.user_id == uid_fb
    assert verified_fb.email == "fallback@example.in"

