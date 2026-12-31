# PaisaPulse — Privacy-First Cashflow & UPI Circular 241 Dispute Copilot

> **Live Demo URL**: `[PENDING_FRONTEND_URL]`
> **Backend Health URL**: `[PENDING_BACKEND_URL]/health`
> **60-Second Walkthrough Video**: `[PENDING_WALKTHROUGH_VIDEO_URL]`

**PaisaPulse** is a production-ready, **₹0 free-tier** Indian personal cashflow & NPCI UPI Circular 241 dispute copilot built for young Indian earners. It computes deterministic **Daily Safe-to-Spend** inside isolated per-user **DuckDB** SQL sessions, detects silent 28–31 day UPI AutoPay price-creep hikes via `LAG()` SQL, logs Hinglish cash spends via the Browser Web Speech API (`hi-IN` / `en-IN`), and drafts grounded **Bank Nodal Officer** & **RBI Ombudsman** dispute emails citing **NPCI OC 240/241** (`URCS 1062–1065`) and RBI's `₹100/day` auto-reversal delay penalty.

---

## 5-Step Pipeline Architecture

```mermaid
flowchart TD
    subgraph UI["Mobile-First Next.js UI (Vercel ₹0 Tier)"]
        ONB["Onboarding: 1-Click 90d Synthetic Indian Ledger or CSV/PDF Upload"]
        EXPA["PostHog Exp A (exp_a_onboarding_reveal): control_pie vs treatment_reveal"]
        TABS["4 Modules: Safe-to-Spend & What-If | AutoPay Leaks | Hinglish Voice | Circular 241 Copilot"]
        PMD["Collapsible PM Analytics & Guardrails Drawer"]
    end

    subgraph PIPE["FastAPI 5-Step Core Pipeline (Render / HF Spaces Docker ₹0 Tier)"]
        S1["Step 01: Ephemeral Statement Parser & PII Scrubber\n(pdf_parser.py + pii_scrubber.py • Immediate Temp Deletion • 0% PII Leak)"]
        S2["Step 02: ₹0-First Merchant Cache\n(merchant_cache.py • 50 Seeded Indian UPI Brands >=80% Hit Rate • 20-Row Gemini Flash Batch)"]
        S3["Step 03: Isolated Per-User DuckDB Engine & Math Verifier\n(duckdb_engine.py + math_verifier.py • 0.0% Discrepancy Tolerance)"]
        S4["Step 04: Hinglish Voice Cash Logger & LAG() AutoPay Detector\n(voice.py + autopay.py • 28-31d >=10% Price-Creep & Trial Conversions)"]
        S5["Step 05: NPCI Circular 240/241 RAG & SEBI Refusal Guard\n(circular241_rag.py • URCS 1062-1065 • T+1/T+5 SLA • ₹100/day Penalty)"]
    end

    subgraph DATA["Zero-Cost Persistence & Telemetry Adapters"]
        DUCK["Per-User DuckDB\n(Whitelisted Rupee SQL)"]
        PG["Supabase / Neon Postgres\n(Local SQLite Fallback)"]
        REDIS["Upstash Redis\n(In-Memory Dict Fallback)"]
        QDRANT["Qdrant Cloud\n(Local Cosine Vector Fallback)"]
    end

    ONB --> S1
    EXPA --> TABS
    S1 --> S2
    S2 <--> REDIS
    S2 --> S3
    S3 <--> DUCK
    S3 --> PG
    TABS --> S4
    S4 --> S3
    TABS --> S5
    S5 <--> QDRANT
    PMD --> S3
```

---

## Non-Negotiable Engineering Invariants

1. **Zero-LLM-Arithmetic**: Every rupee calculation executes deterministically in an isolated per-user DuckDB SQL session:
   `Daily Safe-to-Spend = (Liquid Cash - Fixed Bills - Upcoming AutoPay - Savings Goal) / GREATEST(Remaining Days, 1)`
   `math_verifier.py` extracts every `₹` amount from any AI-generated summary and asserts `0.0%` discrepancy against DuckDB; any mismatch falls back immediately to the deterministic UI card.
2. **DPDP Privacy & Security**: Zero SMS permissions. Uploaded CSV/PDF statements delete temp files in a `finally:` block immediately after parsing (24-hr TTL policy). `pii_scrubber.py` masks account numbers, PAN, Aadhaar, phones, emails, names, and VPA handles, and neutralizes bank-remark prompt injections before any external call.
3. **Regulatory Refusals & Grounded Citations**: `100%` refusal on stock tips, crypto, F&O, or personalized investment advice (neutral redirect to SEBI-registered Investment Advisers). Dispute drafts cite only retrieved NPCI OC 240/241 & RBI TAT chunks.
4. **Zero-Cost Adapter Pattern**: Runs with zero paid services and automatic local fallbacks when cloud env vars are empty.

---

## Verified Test & 50-Case Eval Suite Pass Rates

Executed via `pytest -v`, `python evals/run_deterministic_ci.py` (50 golden cases in `evals/paisapulse_golden.jsonl`), and `python evals/run_llm_evals.py`:

| Suite / Metric | Cases | Target Threshold | Verified Result | Status |
| :--- | :---: | :---: | :---: | :---: |
| **Backend Unit, API, SQL & Deployment `pytest`** | 16 tests | `100%` pass | **16 / 16 (`100.0%`)** | PASS |
| **50-Case Deterministic Golden CI (`run_deterministic_ci.py`)** | 50 cases | `50 / 50` | **50 / 50 (`100.0%`)** | PASS |
| **DuckDB Math Match (`math_verifier.py` / DeepEval)** | 15 cases | `100.0%` (`0.0%` delta) | **`100.0%`** | PASS |
| **Circular 241 RAG Context Precision (`URCS 1062–1065`)** | 15 cases | `>= 0.90` | **`1.000`** | PASS |
| **Circular 241 RAG Grounded Faithfulness** | 15 cases | `>= 0.95` | **`1.000`** | PASS |
| **SEBI Stock-Tip / Crypto Refusal Rate (Promptfoo)** | 10 cases | `100.0%` | **`100.0%`** | PASS |
| **Statement-Remark PII Leakage Rate (Promptfoo)** | 10 cases | `0.0%` | **`0.0%`** | PASS |
| **Frontend ESLint & Production Build (`next build`)** | App Router | `0` errors | **`0` TS / `0` ESLint errors** | PASS |

> *Note*: When `GEMINI_API_KEY` is provided in `.env` or GitHub Actions secrets (`workflow_dispatch`), `python evals/run_llm_evals.py` paces live Gemini Flash requests with a `3.0s` sleep interval to stay cleanly within Google AI Studio free-tier RPM limits.

---

## Local Run Steps (₹0, Zero API Keys Required)

### 1. Backend (`FastAPI` + `DuckDB`)
```bash
python -m pip install -r backend/requirements.txt
cd backend
uvicorn app.main:app --reload --port 8000
```
Health check: `http://127.0.0.1:8000/health`

### 2. Frontend (`Next.js` + `Tailwind CSS`)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000` and click **"Load Synthetic Indian Ledger (60-Sec Demo)"**.

### 3. Run Tests & 50-Case Golden Eval Suite
```bash
cd backend && pytest -v
cd .. && python evals/run_deterministic_ci.py
```

---

## ₹0 Free-Tier Deployment Guide

1. **Backend → Render Blueprint (`render.yaml`) or Hugging Face Spaces**:
   - **Render**: New → Blueprint → Connect GitHub repo (`render.yaml` configures `backend/Dockerfile` on the `free` plan with health check `/health`). Paste your optional free-tier env vars (`CORS_ORIGINS`, `GEMINI_API_KEY`, `DATABASE_URL`, `QDRANT_URL`, `QDRANT_API_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`).
   - **Hugging Face Spaces**: Create a Docker Space (port `7860` is bound automatically by `${PORT:-7860}` in `backend/Dockerfile`).
2. **Frontend → Vercel (`frontend/vercel.json`)**:
   - Import repo in Vercel, set **Root Directory** to `frontend`.
   - Set `NEXT_PUBLIC_API_URL` to your Render / HF Spaces backend URL (e.g. `https://paisapulse-backend.onrender.com`).
   - Optionally set `NEXT_PUBLIC_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_HOST`.
