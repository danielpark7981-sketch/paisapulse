-- PaisaPulse Relational Schema (Supabase / Neon Postgres with SQLite compatibility)

CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    exp_a_variant TEXT DEFAULT 'treatment_reveal',
    day0_leak_surfaced BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS user_budgets (
    user_id TEXT PRIMARY KEY,
    liquid_cash REAL NOT NULL DEFAULT 0.0,
    fixed_bills REAL NOT NULL DEFAULT 18500.0,
    savings_goal REAL NOT NULL DEFAULT 12000.0,
    remaining_days INTEGER NOT NULL DEFAULT 15,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ledger_transactions (
    txn_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    txn_date DATE NOT NULL,
    scrubbed_narration TEXT NOT NULL,
    merchant_raw TEXT NOT NULL,
    merchant_normalized TEXT NOT NULL,
    category TEXT NOT NULL,
    amount REAL NOT NULL,
    txn_type TEXT NOT NULL CHECK (txn_type IN ('debit', 'credit')),
    channel TEXT NOT NULL DEFAULT 'UPI',
    status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failed_debited', 'reversed')),
    is_friend_transfer BOOLEAN NOT NULL DEFAULT FALSE,
    is_salary BOOLEAN NOT NULL DEFAULT FALSE,
    is_autopay BOOLEAN NOT NULL DEFAULT FALSE,
    utr_reference TEXT,
    pii_tokens_masked INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS autopay_mandates (
    mandate_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    merchant_normalized TEXT NOT NULL,
    prev_amount REAL NOT NULL,
    curr_amount REAL NOT NULL,
    hike_pct REAL NOT NULL,
    cycle_days INTEGER NOT NULL,
    annualized_leak REAL NOT NULL,
    leak_type TEXT NOT NULL CHECK (leak_type IN ('price_creep', 'trial_conversion')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'false_positive')),
    detected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dispute_drafts (
    dispute_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    txn_id TEXT NOT NULL,
    urcs_code TEXT NOT NULL,
    recipient_type TEXT NOT NULL CHECK (recipient_type IN ('bank_nodal', 'rbi_ombudsman')),
    delay_days INTEGER NOT NULL DEFAULT 0,
    penalty_amount REAL NOT NULL DEFAULT 0.0,
    citations_json TEXT NOT NULL,
    email_subject TEXT NOT NULL,
    email_body TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS telemetry_events (
    event_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    event_name TEXT NOT NULL,
    properties_json TEXT NOT NULL DEFAULT '{}',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ledger_user_date ON ledger_transactions (user_id, txn_date);
CREATE INDEX IF NOT EXISTS idx_autopay_user_status ON autopay_mandates (user_id, status);
CREATE INDEX IF NOT EXISTS idx_telemetry_user_event ON telemetry_events (user_id, event_name);
