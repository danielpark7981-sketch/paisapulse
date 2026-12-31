-- Weekly Cohort Retention: Day-0 Leak Surfaced vs. No-Leak Users
-- Evaluates Experiment A hypothesis that surfacing an immediate AutoPay leak
-- on Day 0 improves Week-1 through Week-4 retention.
WITH user_cohorts AS (
    SELECT
        user_id,
        CAST(created_at AS DATE) AS cohort_date,
        CASE
            WHEN day0_leak_surfaced = TRUE THEN 'day0_leak_surfaced'
            ELSE 'no_leak_surfaced'
        END AS cohort_segment
    FROM users
),
user_activity AS (
    SELECT DISTINCT
        u.user_id,
        u.cohort_segment,
        CAST(FLOOR(DATE_DIFF('day', u.cohort_date, CAST(e.created_at AS DATE)) / 7.0) AS INTEGER) AS week_number
    FROM user_cohorts u
    JOIN telemetry_events e
      ON u.user_id = e.user_id
    WHERE DATE_DIFF('day', u.cohort_date, CAST(e.created_at AS DATE)) >= 0
),
cohort_sizes AS (
    SELECT
        cohort_segment,
        COUNT(DISTINCT user_id) AS cohort_users
    FROM user_cohorts
    GROUP BY cohort_segment
)
SELECT
    a.cohort_segment,
    a.week_number,
    COUNT(DISTINCT a.user_id) AS retained_users,
    s.cohort_users,
    ROUND((COUNT(DISTINCT a.user_id) * 100.0) / GREATEST(s.cohort_users, 1), 2) AS retention_pct
FROM user_activity a
JOIN cohort_sizes s
  ON a.cohort_segment = s.cohort_segment
WHERE a.week_number BETWEEN 0 AND 4
GROUP BY a.cohort_segment, a.week_number, s.cohort_users
ORDER BY a.cohort_segment, a.week_number;
