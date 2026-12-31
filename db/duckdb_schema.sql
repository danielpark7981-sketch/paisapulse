-- PaisaPulse Isolated Per-User DuckDB Schema
-- All rupee arithmetic executes deterministically inside this schema.

CREATE TABLE IF NOT EXISTS transactions (
    txn_id VARCHAR PRIMARY KEY,
    txn_date DATE NOT NULL,
    scrubbed_narration VARCHAR NOT NULL,
    merchant_raw VARCHAR NOT NULL,
    merchant_normalized VARCHAR NOT NULL,
    category VARCHAR NOT NULL,
    amount DOUBLE NOT NULL,
    txn_type VARCHAR NOT NULL,          -- 'debit' | 'credit'
    channel VARCHAR NOT NULL,           -- 'UPI' | 'CASH' | 'AUTOPAY' | 'IMPS'
    status VARCHAR NOT NULL,            -- 'success' | 'failed_debited' | 'reversed'
    is_friend_transfer BOOLEAN NOT NULL DEFAULT FALSE,
    is_salary BOOLEAN NOT NULL DEFAULT FALSE,
    is_autopay BOOLEAN NOT NULL DEFAULT FALSE,
    utr_reference VARCHAR
);

CREATE TABLE IF NOT EXISTS budget_config (
    id INTEGER PRIMARY KEY,
    liquid_cash DOUBLE NOT NULL,
    fixed_bills DOUBLE NOT NULL,
    savings_goal DOUBLE NOT NULL,
    remaining_days INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS autopay_status (
    merchant_normalized VARCHAR PRIMARY KEY,
    status VARCHAR NOT NULL DEFAULT 'active' -- 'active' | 'cancelled' | 'false_positive'
);

CREATE OR REPLACE VIEW v_true_income_vs_friend_splits AS
SELECT
    COALESCE(SUM(CASE WHEN txn_type = 'credit' AND is_salary = TRUE THEN amount ELSE 0 END), 0.0) AS total_salary_credits,
    COALESCE(SUM(CASE WHEN txn_type = 'credit' AND is_friend_transfer = TRUE THEN amount ELSE 0 END), 0.0) AS total_friend_transfers,
    COUNT(CASE WHEN txn_type = 'credit' AND is_friend_transfer = TRUE THEN 1 END) AS friend_transfer_count
FROM transactions
WHERE status = 'success';
