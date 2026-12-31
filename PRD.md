# PaisaPulse — Product Requirements Document (PRD)

## 1. Product Vision
**PaisaPulse** is a privacy-first personal cashflow & NPCI UPI Circular 241 dispute copilot tailored for young Indian earners (Gen Z / early-career professionals). It transforms raw Indian bank statements (HDFC, SBI, ICICI, Axis, Kotak) and Hinglish cash voice logs into a deterministic **Daily Safe-to-Spend** number, surfaces silent UPI AutoPay price-creep leaks, and drafts RBI/NPCI-grounded dispute emails for failed UPI debits—all on a **₹0 free-tier architecture**.

## 2. Target Persona
- **Age 21–29, Urban India**, ₹45k–₹90k/month salary, 80–120 monthly UPI transactions (Swiggy, Zomato, Zepto, Blinkit, Rapido, Uber, Cult.fit, Netflix, Spotify).
- **Pain Points**:
  1. Friend split UPI credits inflate "income" in legacy expense trackers.
  2. Silent AutoPay mandates (free-trial conversions & ≥10–15% stealth price hikes) drain ₹15,000–₹30,000/year.
  3. Failed P2M UPI debits where money is deducted but not reversed within RBI's T+5 SLA go undisputed because users don't know URCS codes (`1062–1065`) or the ₹100/day delay penalty.
  4. Privacy anxiety around SMS-scraping fintech apps under India's DPDP Act.

## 3. Non-Negotiable Invariants
1. **Zero-LLM-Arithmetic**: Every rupee calculation executes deterministically in isolated per-user DuckDB SQL. Every AI-generated summary is verified by `math_verifier.py` (0.0% discrepancy); any mismatch falls back to the deterministic UI card.
2. **DPDP Privacy & Security**: Zero SMS permissions. Uploaded PDFs/CSVs are deleted immediately after parsing (24-hr TTL policy). All PII (account numbers, PAN, phones, emails, names, VPA handles) is scrubbed in `pii_scrubber.py` before any external LLM/vector call. Bank statement remarks are sanitized against prompt injection.
3. **Regulatory Refusals**: 100% refusal on stock tips, crypto, or personalized investment advice (neutral redirect to SEBI-registered advisors). Circular 241 dispute emails cite only retrieved NPCI OC 240/241 chunks.
4. **Zero-Cost Adapter Pattern**: All infrastructure defaults to ₹0 free-tier providers with graceful local fallbacks (`DuckDB`, `SQLite/Postgres`, `Upstash/in-memory Redis`, `Qdrant/in-memory vector`, `Gemini Flash`, `Browser Web Speech API`).

## 4. Core User Journeys (5-Step Pipeline)
1. **Step 01 — Ephemeral Statement Ingestion (`pdf_parser.py` / `synthetic_ledger.py`)**: 1-Click 90-day synthetic Indian ledger OR PDF/CSV bank statement upload with immediate PII masking & temp file deletion.
2. **Step 02 — ₹0-First Merchant Normalization (`merchant_cache.py`)**: 50 seeded Indian UPI merchants in cache (`>= 80%` ₹0 hit rate) + 20-row batched Gemini Flash fallback.
3. **Step 03 — Deterministic Safe-to-Spend & What-If (`duckdb_engine.py` + `math_verifier.py`)**:
   `Daily Safe-to-Spend = (Liquid Cash - Fixed Bills - Upcoming AutoPay - Savings Goal) / GREATEST(Remaining Days, 1)`
   Excludes friend-transfer UPI credits from salary; supports live sliders and What-If purchase simulations.
4. **Step 04 — Hinglish Voice Cash Logger & AutoPay Leak Detector (`voice.py` + `autopay.py`)**: Parses Hinglish cash spends (e.g., *"auto 60 rupaye aur chai 20"*) via Browser Web Speech API (`en-IN`/`hi-IN`) and detects 28–31 day recurring cycles with `>= 10%` price hikes via DuckDB `LAG()`.
5. **Step 05 — Circular 241 Dispute Copilot (`circular241_rag.py`)**: Retrieves NPCI OC 240/241 chunks (`URCS 1062–1065`, 15-day chargeback window, RBI T+1 P2P / T+5 P2M auto-reversal, ₹100/day penalty) and drafts Bank Nodal Officer & RBI Ombudsman emails with exact citation IDs.

## 5. Growth Experiment A (`exp_a_onboarding_reveal`)
- **Hypothesis**: Showing users an instant **AutoPay Leaks Found + Daily Safe-to-Spend** hero reveal (`treatment_reveal`) on Day 0 drives higher Week-1 retention than a traditional category pie chart (`control_pie`).
- **Primary Metric**: Weekly cohort retention split by `day0_leak_surfaced` (`analytics/sql/weekly_cohort_retention.sql`).
- **Guardrails**: 100% Math Verifier pass rate, `>= 80%` Merchant Cache hit rate, 0% PII leakage, 100% stock-tip refusal rate.
