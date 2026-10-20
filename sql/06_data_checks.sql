-- =====================================================================
-- 06  Data checks - can these debt figures be trusted?
-- Run: py scripts/run_sql.py sql/06_data_checks.sql
-- =====================================================================


-- Q1. Coverage: debt, population and GDP present for every government-year
--
-- Expect 51 states/DC and 6 cities (5 + DC) x 13 years, with no gaps.
SELECT  'state debt-to-GDP rows'  AS check_name, COUNT(*) AS found, 51 * 13 AS expected
FROM    v_state_debt_to_gdp
UNION ALL
SELECT  'city per-capita rows', COUNT(*), 6 * 13
FROM    v_city_debt_per_capita;


-- Q2. Debt roll-forward: state-years with >10% of debt change unexplained
--
-- i.e. more than 10% of ending debt is NOT explained by borrowing and repayment.
-- Uses v_debt_rollforward (definition and Census quote in 02_metric_views.sql).
-- How to read the results:
--   * FY2022 rows: the Census reclassification (see 04 Q1). Expected.
--   * Other rows: restatements or reporting errors in the source. Examples
--     found: Montana FY2020-21 reports ~$75 billion "retired" on ~$2.7
--     billion of debt (impossible - a source error in codes 34T/39U, which
--     no metric here uses); Texas FY2023 debt falls $11.6 billion with no
--     matching retirements, then rebounds in FY2024.
SELECT  g.government_name,
        r.fiscal_year,
        ROUND(CAST(r.beginning_k   / 1000000.0 AS NUMERIC), 2)  AS beginning_bn,
        ROUND(CAST(r.issued_k      / 1000000.0 AS NUMERIC), 2)  AS issued_bn,
        ROUND(CAST(r.retired_k     / 1000000.0 AS NUMERIC), 2)  AS retired_bn,
        ROUND(CAST(r.ending_k      / 1000000.0 AS NUMERIC), 2)  AS ending_bn,
        ROUND(CAST(r.unexplained_k / 1000000.0 AS NUMERIC), 2)  AS unexplained_bn,
        r.unexplained_pct
FROM    v_debt_rollforward r
JOIN    governments g ON g.government_id = r.government_id
WHERE   g.government_type = 'state'
  AND   ABS(r.unexplained_pct) > 10
ORDER BY ABS(r.unexplained_pct) DESC;


-- Q3. Continuity: does each year's BEGINNING debt equal last year's ENDING debt?
--
-- A gap here means Census restated the opening balance between surveys,
-- another sign of reclassification. Self-join: "cur" is year Y, "prev" is Y-1.
WITH yearly AS (
    SELECT  g.government_name,
            a.fiscal_year,
            SUM(CASE WHEN a.item_code IN ('19U', '19T') THEN a.amount_thousands END) AS beginning_k,
            SUM(CASE WHEN a.item_code IN ('49U', '44T') THEN a.amount_thousands END) AS ending_k
    FROM    finance_amounts a
    JOIN    governments g ON g.government_id = a.government_id
    WHERE   g.government_type = 'state'
      AND   a.item_code IN ('19U', '19T', '49U', '44T')
    GROUP BY g.government_name, a.fiscal_year
)
SELECT  cur.government_name,
        cur.fiscal_year,
        ROUND(CAST(prev.ending_k / 1000000.0 AS NUMERIC), 2)                   AS prior_year_ending_bn,
        ROUND(CAST(cur.beginning_k / 1000000.0 AS NUMERIC), 2)                 AS this_year_beginning_bn,
        ROUND(CAST(100.0 * (cur.beginning_k - prev.ending_k) / prev.ending_k AS NUMERIC), 1)
                                                                               AS restatement_pct
FROM    yearly cur
JOIN    yearly prev
        ON  prev.government_name = cur.government_name
        AND prev.fiscal_year     = cur.fiscal_year - 1
WHERE   ABS(cur.beginning_k - prev.ending_k) > 0.10 * prev.ending_k
ORDER BY cur.fiscal_year, ABS(1.0 * (cur.beginning_k - prev.ending_k) / prev.ending_k) DESC;


-- Q4. Debt figures reported by governments vs. estimated by Census
--
-- data_flag: R reported, I imputed (estimated by Census), A analyst
-- correction, S alternative source.
SELECT  g.government_type,
        a.data_flag,
        COUNT(*) AS figures
FROM    finance_amounts a
JOIN    governments g ON g.government_id = a.government_id
JOIN    item_codes i  ON i.item_code     = a.item_code
WHERE   i.category = 'debt'
GROUP BY g.government_type, a.data_flag
ORDER BY g.government_type, a.data_flag;
