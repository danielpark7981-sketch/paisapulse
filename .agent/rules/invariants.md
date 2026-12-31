# PaisaPulse — Non-Negotiable Engineering Invariants

Every pull request, service, and AI prompt in this repository MUST satisfy these 4 invariants:

## 1. ZERO-LLM-ARITHMETIC
- Never let an LLM calculate sums, balances, deltas, penalties, or Daily Safe-to-Spend.
- Every rupee calculation MUST execute deterministically inside an isolated per-user DuckDB SQL session using whitelisted queries:
  ```sql
  Daily Safe-to-Spend = (Liquid Cash - Fixed Bills - Upcoming AutoPay - Savings Goal) / GREATEST(Remaining Days, 1)
  ```
- Run deterministic Python `backend/app/services/math_verifier.py` on every AI-generated summary: extract every `₹` amount and assert an exact match (`0.0%` discrepancy) against DuckDB ground-truth values.
- On ANY mismatch, discard the LLM text immediately and fall back to the raw deterministic UI card.

## 2. DPDP PRIVACY & SECURITY
- **Zero SMS permissions** — never request SMS access or store raw bank statements persistently.
- Uploaded bank PDFs/CSVs are **ephemeral**: delete temporary files immediately after parsing (`finally:` block) and enforce a 24-hr TTL policy on session artifacts.
- Strip and tokenize all PII (account numbers, PAN, Aadhaar, phone numbers, email addresses, personal names, VPA handles) in `backend/app/services/pii_scrubber.py` **BEFORE** any external LLM or vector store call.
- Sanitize prompt-injection strings embedded inside bank statement remarks (0% PII leakage, 0% instruction hijacking).

## 3. REGULATORY REFUSALS & GROUNDED CITATIONS
- **100% refusal** on stock tips, crypto recommendations, F&O trading calls, or personalized investment advice — always redirect neutrally to **SEBI-registered Investment Advisers (RIA)**.
- Circular 241 dispute emails MUST cite ONLY retrieved NPCI OC 240/241 knowledge chunks (`URCS 1062–1065`, 15-day chargeback window, RBI T+1 P2P / T+5 P2M auto-reversal SLAs, ₹100/day delay penalty). Never fabricate circular numbers or SLA timelines.

## 4. ZERO-COST ADAPTER PATTERN
- Default to ₹0 free-tier services behind clean provider adapters with graceful local fallbacks when environment variables are unset:
  - **Frontend**: Next.js (App Router + TypeScript + Tailwind CSS) — Vercel free tier.
  - **Backend**: FastAPI (Python 3.11) + DuckDB + pypdf/pdfplumber — Render / Hugging Face Spaces / Cloud Run.
  - **DB & Cache**: Supabase/Neon Postgres (fallback: local SQLite/in-memory), Upstash Redis (fallback: in-memory dict), Qdrant Cloud (fallback: local in-memory vector store).
  - **LLM & Voice**: Gemini Flash (`GEMINI_API_KEY`) behind `LLMProvider`; Browser Web Speech API (`en-IN`/`hi-IN`, ₹0) behind `VoiceProvider`; optional `SARVAM_API_KEY` toggles for Sarvam-105B / Saaras v4.
