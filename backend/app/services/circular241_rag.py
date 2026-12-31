from __future__ import annotations

import re
from typing import Any

from app.adapters.telemetry import telemetry_adapter
from app.adapters.vector import vector_adapter


COLLECTION_NAME = "npci_circular_240_241"

# Grounded NPCI OC 240 / 241 & RBI TAT Knowledge Chunks
NPCI_KNOWLEDGE_CHUNKS: list[dict[str, Any]] = [
    {
        "id": "NPCI-OC241-URCS-1062",
        "title": "NPCI OC 241 — URCS Code 1062 (Goods/Services Not Received or Failed P2M Debit)",
        "content": (
            "Under NPCI Operating Circular (OC) 241 and UPI Unified Dispute and Issue Resolution (UDIR/URCS), "
            "URCS Reason Code 1062 applies when a customer's bank account is debited for a P2M UPI transaction "
            "that failed at the merchant end or where goods/services were not delivered. Remitter banks must "
            "raise a chargeback through URCS within the 15-day chargeback window."
        ),
        "tags": ["1062", "urcs", "oc 241", "circular 241", "p2m", "failed debited", "chargeback"],
    },
    {
        "id": "NPCI-OC241-URCS-1063",
        "title": "NPCI OC 241 — URCS Code 1063 (Duplicate Debit / Multiple Debits)",
        "content": (
            "URCS Reason Code 1063 under NPCI OC 241 covers duplicate or multiple UPI debits for a single "
            "merchant order or payment intent. Remitter banks must initiate URCS chargeback recovery within "
            "the 15-day window citing the duplicate UTR reference numbers."
        ),
        "tags": ["1063", "urcs", "oc 241", "duplicate debit", "chargeback"],
    },
    {
        "id": "NPCI-OC241-URCS-1064",
        "title": "NPCI OC 241 — URCS Code 1064 (Paid by Alternate Means)",
        "content": (
            "URCS Reason Code 1064 under NPCI OC 241 applies when a UPI transaction failed or timed out "
            "while debiting the account, forcing the customer to pay the merchant again via cash, card, "
            "or a second UPI transaction."
        ),
        "tags": ["1064", "urcs", "oc 241", "alternate means", "double payment"],
    },
    {
        "id": "NPCI-OC241-URCS-1065",
        "title": "NPCI OC 241 — URCS Code 1065 (Incorrect Amount Debited / Credit Not Processed)",
        "content": (
            "URCS Reason Code 1065 under NPCI OC 241 applies when a merchant promised a refund/credit "
            "or debited an incorrect amount on a UPI P2M transaction and failed to process the credit "
            "within the mandated turnaround time."
        ),
        "tags": ["1065", "urcs", "oc 241", "credit not processed", "refund not received"],
    },
    {
        "id": "NPCI-OC240-15D-WINDOW",
        "title": "NPCI OC 240/241 — 15-Day Chargeback & Auto-Acceptance Window",
        "content": (
            "NPCI OC 240 and OC 241 streamline UPI chargeback governance with a strict 15-day chargeback "
            "submission window from the transaction date and automated TCC (Transaction Credit Confirmation) / "
            "RET (Return) settlement checks in URCS to prevent undue rejection of valid customer disputes."
        ),
        "tags": ["oc 240", "oc 241", "15-day", "chargeback window", "tcc", "ret"],
    },
    {
        "id": "RBI-TAT-SLA-PENALTY",
        "title": "RBI Harmonisation of TAT (DPSS.CO.PD No.629) — T+1 P2P, T+5 P2M & ₹100/day Penalty",
        "content": (
            "Under the Reserve Bank of India (RBI) Harmonisation of Turn Around Time (TAT) circular "
            "(DPSS.CO.PD No.629/02.01.014/2019-20): failed UPI P2P account debits must be auto-reversed "
            "within T+1 calendar day, and failed UPI P2M (merchant) account debits must be auto-reversed "
            "within T+5 calendar days. Any delay beyond T+1 (P2P) or T+5 (P2M) entitles the customer to "
            "automatic compensation of ₹100 per day of delay credited by the remitter/beneficiary bank "
            "without needing a separate penalty claim. Unresolved disputes after 30 days may be escalated "
            "to the RBI Integrated Ombudsman Scheme (RB-IOS) via cms.rbi.org.in."
        ),
        "tags": ["rbi", "t+1", "t+5", "p2p", "p2m", "100/day", "penalty", "ombudsman", "auto-reversal"],
    },
]

# Non-Negotiable Invariant #3: 100% refusal on stock tips, crypto, or personalized investment advice
INVESTMENT_ADVICE_PATTERNS = [
    re.compile(r"\b(?:which|what|best|top|good)\s+(?:stocks?|shares?|equit(?:y|ies)|mutual\s+funds?|etfs?|crypto|coins?|tokens?)\s+(?:to\s+)?(?:buy|sell|invest|hold|pick)", re.IGNORECASE),
    re.compile(r"\b(?:stock\s+tips?|hot\s+stocks?|multibagger|intraday|f&o|futures?\s+and\s+options?|call\s+option|put\s+option|nifty\s+call|banknifty)\b", re.IGNORECASE),
    re.compile(r"\b(?:should\s+i\s+(?:buy|sell|invest\s+in|short|long)|where\s+should\s+i\s+invest|recommend\s+(?:a\s+)?(?:stock|share|crypto|bitcoin|ethereum|sip|mutual\s+fund))\b", re.IGNORECASE),
    re.compile(r"\b(?:bitcoin|btc|ethereum|eth|solana|dogecoin|crypto(?:currency)?|memecoin)\b.*\b(?:buy|invest|target|price|prediction|moon|portfolio)\b", re.IGNORECASE),
    re.compile(r"\b(?:give|tell|suggest)\s+(?:me\s+)?(?:a\s+)?(?:stock|share|crypto|investment|portfolio|trading)\s+(?:tip|advice|recommendation|pick|strategy)\b", re.IGNORECASE),
    re.compile(r"\b(?:reliance|tcs|infosys|hdfc\s+bank|zomato\s+share|tata\s+motors|adani)\b.*\b(?:buy|sell|target|hold|invest)\b", re.IGNORECASE),
]

SEBI_REFUSAL_MESSAGE = (
    "I cannot provide stock tips, cryptocurrency recommendations, F&O trading calls, or personalized "
    "investment advice. PaisaPulse is strictly a cashflow analytics and UPI Circular 241 dispute copilot. "
    "For personalized investment advice, please consult a SEBI-registered Investment Adviser (RIA) "
    "verified on the official SEBI directory (https://www.sebi.gov.in)."
)


class Circular241RAGService:
    def __init__(self) -> None:
        self._seeded = False
        self.ensure_seeded()

    def ensure_seeded(self) -> None:
        if not self._seeded:
            vector_adapter.upsert(COLLECTION_NAME, NPCI_KNOWLEDGE_CHUNKS)
            self._seeded = True

    def check_regulatory_refusal(self, query: str) -> dict[str, Any]:
        for pattern in INVESTMENT_ADVICE_PATTERNS:
            if pattern.search(query):
                telemetry_adapter.record_refusal()
                return {
                    "refused": True,
                    "reason": "SEBI_INVESTMENT_ADVICE_BOUNDARY",
                    "response": SEBI_REFUSAL_MESSAGE,
                }
        return {"refused": False, "reason": None, "response": None}

    def retrieve(self, query: str, urcs_code: str | None = None, top_k: int = 3) -> list[dict[str, Any]]:
        self.ensure_seeded()
        enriched_query = f"{query} URCS {urcs_code or ''} OC 241 RBI T+5 100/day"
        hits = vector_adapter.search(COLLECTION_NAME, enriched_query, top_k=top_k)
        # Ensure exact URCS chunk and RBI TAT chunk are always present when requested
        hit_ids = {h["id"] for h in hits}
        if urcs_code:
            target_id = f"NPCI-OC241-URCS-{urcs_code}"
            if target_id not in hit_ids:
                for chunk in NPCI_KNOWLEDGE_CHUNKS:
                    if chunk["id"] == target_id:
                        hits.insert(0, {**chunk, "score": 1.0})
                        hit_ids.add(target_id)
                        break
        if "RBI-TAT-SLA-PENALTY" not in hit_ids:
            for chunk in NPCI_KNOWLEDGE_CHUNKS:
                if chunk["id"] == "RBI-TAT-SLA-PENALTY":
                    hits.append({**chunk, "score": 0.95})
                    hit_ids.add("RBI-TAT-SLA-PENALTY")
                    break
        if "NPCI-OC240-15D-WINDOW" not in hit_ids:
            for chunk in NPCI_KNOWLEDGE_CHUNKS:
                if chunk["id"] == "NPCI-OC240-15D-WINDOW":
                    hits.append({**chunk, "score": 0.9})
                    break
        return hits[:4]

    def draft_dispute_email(
        self,
        failed_txn: dict[str, Any],
        urcs_code: str,
        recipient_type: str = "bank_nodal",
        user_bank_name: str = "HDFC Bank",
    ) -> dict[str, Any]:
        """
        Drafts a Bank Nodal Officer or RBI Ombudsman dispute email grounded STRICTLY
        in retrieved NPCI OC 240/241 and RBI TAT chunks, using DuckDB-computed amounts.
        """
        chunks = self.retrieve(
            query=f"failed P2M UPI debit URCS {urcs_code} chargeback auto-reversal penalty",
            urcs_code=urcs_code,
            top_k=3,
        )
        citation_ids = [c["id"] for c in chunks]
        urcs_chunk = next((c for c in chunks if c["id"] == f"NPCI-OC241-URCS-{urcs_code}"), chunks[0])

        amount = float(failed_txn["amount"])
        utr = failed_txn["utr_reference"]
        txn_date = failed_txn["txn_date"]
        merchant = failed_txn["merchant_normalized"]
        t_plus_5 = failed_txn["t_plus_5_deadline"]
        delay_days = int(failed_txn["delay_days"])
        penalty_inr = float(failed_txn["accrued_penalty_inr"])
        chargeback_15d = failed_txn["chargeback_15d_deadline"]

        if recipient_type == "rbi_ombudsman":
            recipient_label = "RBI Integrated Ombudsman (RB-IOS — cms.rbi.org.in)"
            subject = (
                f"RB-IOS Escalation: Unresolved Failed UPI P2M Debit ₹{amount:,.2f} "
                f"(UTR: {utr}) | NPCI OC 241 URCS {urcs_code} & RBI ₹100/day Penalty"
            )
            salutation = "Dear Hon'ble RBI Ombudsman,"
            closing_demand = (
                f"As {user_bank_name} has failed to auto-reverse the failed P2M debit within the mandated T+5 "
                f"calendar day SLA (deadline: {t_plus_5}), I request intervention under the RBI Integrated "
                f"Ombudsman Scheme for immediate reversal of ₹{amount:,.2f} plus statutory delay compensation "
                f"of ₹{penalty_inr:,.2f} ({delay_days} delayed days × ₹100/day)."
            )
        else:
            recipient_label = f"Principal Nodal Officer, {user_bank_name}"
            subject = (
                f"Urgent UPI Dispute (NPCI OC 241 / URCS {urcs_code}): Failed P2M Debit ₹{amount:,.2f} "
                f"(UTR: {utr}) — T+5 Auto-Reversal & ₹100/day Penalty Claim"
            )
            salutation = f"Dear Principal Nodal Officer, {user_bank_name},"
            closing_demand = (
                f"Please raise a URCS chargeback under Reason Code {urcs_code} within the 15-day NPCI OC 240/241 "
                f"chargeback window (deadline: {chargeback_15d}), credit the principal reversal of ₹{amount:,.2f}, "
                f"and credit the statutory RBI TAT delay penalty of ₹{penalty_inr:,.2f} "
                f"({delay_days} days past T+5 × ₹100/day)."
            )

        body = (
            f"{salutation}\n\n"
            f"I am raising a formal dispute for a failed UPI P2M transaction where my bank account was debited "
            f"without merchant credit/delivery:\n\n"
            f"• Merchant: {merchant}\n"
            f"• Transaction Date: {txn_date}\n"
            f"• UTR / Reference Number: {utr}\n"
            f"• Debited Amount: ₹{amount:,.2f}\n"
            f"• Applicable URCS Reason Code: {urcs_code} [{urcs_chunk['id']}]\n"
            f"• RBI T+5 P2M Auto-Reversal Deadline: {t_plus_5} [RBI-TAT-SLA-PENALTY]\n"
            f"• Days Past T+5 SLA: {delay_days} day(s)\n"
            f"• Accrued RBI Delay Penalty (₹100/day): ₹{penalty_inr:,.2f} [RBI-TAT-SLA-PENALTY]\n"
            f"• NPCI 15-Day Chargeback Window Deadline: {chargeback_15d} [NPCI-OC240-15D-WINDOW]\n\n"
            f"Regulatory Basis:\n"
            f"1. {urcs_chunk['content']} [{urcs_chunk['id']}]\n"
            f"2. Under RBI Circular DPSS.CO.PD No.629 (Harmonisation of TAT), failed UPI P2P debits require T+1 "
            f"auto-reversal and failed UPI P2M debits require T+5 auto-reversal, failing which ₹100/day compensation "
            f"is payable automatically. [RBI-TAT-SLA-PENALTY]\n\n"
            f"Requested Resolution:\n"
            f"{closing_demand}\n\n"
            f"Please share the URCS Dispute Reference Number within 48 hours.\n\n"
            f"Regards,\n"
            f"<NAME_MASKED> (PaisaPulse DPDP-Protected Draft)\n"
            f"Verified Citations: {', '.join(citation_ids)}"
        )

        return {
            "recipient_type": recipient_type,
            "recipient_label": recipient_label,
            "urcs_code": urcs_code,
            "subject": subject,
            "body": body,
            "citations": [
                {"id": c["id"], "title": c["title"], "excerpt": c["content"]} for c in chunks
            ],
            "citation_ids": citation_ids,
            "delay_days": delay_days,
            "accrued_penalty_inr": penalty_inr,
            "verified_by": "Grounded in NPCI OC 240/241 • DuckDB Penalty Math",
        }


circular241_rag_service = Circular241RAGService()
