-- Detects 28-31 day recurring AutoPay cycles with >= 10% price creep
-- or silent free-trial conversions (prev_amount <= 5 and curr_amount >= 99).
WITH recurring_debits AS (
    SELECT
        txn_id,
        merchant_normalized,
        txn_date,
        amount,
        LAG(amount) OVER (
            PARTITION BY merchant_normalized
            ORDER BY txn_date
        ) AS prev_amount,
        LAG(txn_date) OVER (
            PARTITION BY merchant_normalized
            ORDER BY txn_date
        ) AS prev_date
    FROM transactions
    WHERE txn_type = 'debit'
      AND status = 'success'
      AND (is_autopay = TRUE OR channel = 'AUTOPAY')
),
cycle_deltas AS (
    SELECT
        txn_id,
        merchant_normalized,
        prev_date,
        txn_date AS curr_date,
        CAST(DATE_DIFF('day', prev_date, txn_date) AS INTEGER) AS cycle_days,
        prev_amount,
        amount AS curr_amount,
        CASE
            WHEN prev_amount IS NOT NULL AND prev_amount > 5
                THEN ROUND(((amount - prev_amount) / prev_amount) * 100.0, 2)
            WHEN prev_amount IS NOT NULL AND prev_amount <= 5 AND amount >= 99
                THEN 100.0
            ELSE 0.0
        END AS hike_pct,
        CASE
            WHEN prev_amount IS NOT NULL AND prev_amount <= 5 AND amount >= 99
                THEN 'trial_conversion'
            ELSE 'price_creep'
        END AS leak_type
    FROM recurring_debits
    WHERE prev_date IS NOT NULL
)
SELECT
    merchant_normalized,
    prev_date,
    curr_date,
    cycle_days,
    ROUND(prev_amount, 2) AS prev_amount,
    ROUND(curr_amount, 2) AS curr_amount,
    hike_pct,
    leak_type,
    ROUND(
        CASE
            WHEN leak_type = 'trial_conversion' THEN curr_amount * 12.0
            ELSE (curr_amount - prev_amount) * 12.0
        END,
        2
    ) AS annualized_leak_inr
FROM cycle_deltas
WHERE cycle_days BETWEEN 28 AND 31
  AND (
      (prev_amount > 5 AND hike_pct >= 10.0)
      OR (prev_amount <= 5 AND curr_amount >= 99)
  )
ORDER BY annualized_leak_inr DESC, merchant_normalized ASC;
