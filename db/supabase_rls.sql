-- ============================================================================
-- PaisaPulse Production Supabase Schema & Row-Level Security (paisapulse-prod)
-- Run this once in Supabase Dashboard -> SQL Editor.
-- All 6 tables link to auth.users(id) ON DELETE CASCADE and enforce strict
-- per-user RLS policies (auth.uid() = user_id) for SELECT/INSERT/UPDATE/DELETE.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. User Profile & Budget Configuration
CREATE TABLE IF NOT EXISTS public.users (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    exp_a_variant TEXT NOT NULL DEFAULT 'treatment_reveal',
    day0_leak_surfaced BOOLEAN NOT NULL DEFAULT FALSE,
    liquid_cash DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    fixed_bills DOUBLE PRECISION NOT NULL DEFAULT 15000.0,
    savings_goal DOUBLE PRECISION NOT NULL DEFAULT 8000.0,
    remaining_days INTEGER NOT NULL DEFAULT 15 CHECK (remaining_days BETWEEN 1 AND 31),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Ephemeral Statement Upload Audit Trail (stores metadata only; zero raw PDFs/CSVs)
CREATE TABLE IF NOT EXISTS public.statement_uploads (
    upload_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL CHECK (source_type IN ('csv', 'pdf', 'synthetic')),
    rows_parsed INTEGER NOT NULL DEFAULT 0,
    pii_tokens_masked INTEGER NOT NULL DEFAULT 0,
    injections_blocked INTEGER NOT NULL DEFAULT 0,
    cache_hit_rate DOUBLE PRECISION NOT NULL DEFAULT 100.0,
    ttl_policy_hours INTEGER NOT NULL DEFAULT 24,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. PII-Scrubbed Transactions Ledger
CREATE TABLE IF NOT EXISTS public.transactions (
    txn_id TEXT NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    txn_date DATE NOT NULL,
    scrubbed_narration TEXT NOT NULL,
    merchant_raw TEXT NOT NULL,
    merchant_normalized TEXT NOT NULL,
    category TEXT NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    txn_type TEXT NOT NULL CHECK (txn_type IN ('debit', 'credit')),
    channel TEXT NOT NULL DEFAULT 'UPI',
    status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failed_debited', 'reversed')),
    is_friend_transfer BOOLEAN NOT NULL DEFAULT FALSE,
    is_salary BOOLEAN NOT NULL DEFAULT FALSE,
    is_autopay BOOLEAN NOT NULL DEFAULT FALSE,
    utr_reference TEXT,
    pii_tokens_masked INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, txn_id)
);

-- 4. AutoPay Price-Creep & Free-Trial Conversion Alerts
CREATE TABLE IF NOT EXISTS public.autopay_alerts (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    merchant_normalized TEXT NOT NULL,
    prev_amount DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    curr_amount DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    hike_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    cycle_days INTEGER NOT NULL DEFAULT 30,
    annualized_leak_inr DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    leak_type TEXT NOT NULL DEFAULT 'price_creep' CHECK (leak_type IN ('price_creep', 'trial_conversion')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'false_positive')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, merchant_normalized)
);

-- 5. NPCI Circular 241 UPI Dispute Drafts
CREATE TABLE IF NOT EXISTS public.upi_disputes (
    dispute_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    txn_id TEXT NOT NULL,
    urcs_code TEXT NOT NULL CHECK (urcs_code IN ('1062', '1063', '1064', '1065')),
    recipient_type TEXT NOT NULL CHECK (recipient_type IN ('bank_nodal', 'rbi_ombudsman')),
    delay_days INTEGER NOT NULL DEFAULT 0,
    penalty_amount DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    citations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    email_subject TEXT NOT NULL,
    email_body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Product & Experiment A Telemetry Events
CREATE TABLE IF NOT EXISTS public.product_events (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_name TEXT NOT NULL,
    properties_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast per-user queries
CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON public.transactions (user_id, txn_date DESC);
CREATE INDEX IF NOT EXISTS idx_autopay_alerts_user_status ON public.autopay_alerts (user_id, status);
CREATE INDEX IF NOT EXISTS idx_upi_disputes_user ON public.upi_disputes (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_events_user_name ON public.product_events (user_id, event_name);
CREATE INDEX IF NOT EXISTS idx_statement_uploads_user ON public.statement_uploads (user_id, uploaded_at DESC);

-- ============================================================================
-- Enable Row-Level Security (RLS) on ALL 6 tables
-- ============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statement_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autopay_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.upi_disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_events ENABLE ROW LEVEL SECURITY;

-- Strict per-user CRUD policies: auth.uid() = user_id
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'users',
        'statement_uploads',
        'transactions',
        'autopay_alerts',
        'upi_disputes',
        'product_events'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_select_own', tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_insert_own', tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_update_own', tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_delete_own', tbl);

        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR SELECT USING (auth.uid() = user_id);',
            tbl || '_select_own', tbl
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (auth.uid() = user_id);',
            tbl || '_insert_own', tbl
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);',
            tbl || '_update_own', tbl
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR DELETE USING (auth.uid() = user_id);',
            tbl || '_delete_own', tbl
        );
    END LOOP;
END $$;
