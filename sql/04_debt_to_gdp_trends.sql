-- =====================================================================
-- 04  State debt to GDP over time - and the FY2022 series break
-- Run: py scripts/run_sql.py sql/04_debt_to_gdp_trends.sql
-- =====================================================================


-- Q1. The FY2022 break, measured: how much did 49U jump from FY2021 to FY2022?
--
-- Why this query exists: before reading any trend, a credit analyst checks
-- whether the definition changed. Census reclassified state debt in its 2022
-- Census of Governments (dropping 44T, conduit debt, and recoding the rest
-- into 49U). If 49U jumps far more than in normal years, the change is
-- accounting, not borrowing.
-- How it works: the view is joined to ITSELF - "a" is FY2021, "b" is FY2022
-- for the same state - so both years sit on one row and can be compared.
SELECT  a.state_name,
        ROUND(CAST(a.lt_debt_public_k / 1000000.0 AS NUMERIC), 2)              AS debt_49u_fy2021_bn,
        ROUND(CAST(COALESCE(a.lt_debt_conduit_k, 0) / 1000000.0 AS NUMERIC), 2) AS conduit_44t_fy2021_bn,
        ROUND(CAST(b.lt_debt_public_k / 1000000.0 AS NUMERIC), 2)              AS debt_49u_fy2022_bn,
        ROUND(CAST(100.0 * (b.lt_debt_public_k - a.lt_debt_public_k)
                   / a.lt_debt_public_k AS NUMERIC), 1)                       AS change_pct
FROM    v_state_debt_to_gdp a
JOIN    v_state_debt_to_gdp b
        ON  b.state_fips  = a.state_fips
        AND a.fiscal_year = 2021
        AND b.fiscal_year = 2022
ORDER BY change_pct DESC;


-- Q2. Baseline for Q1: how often does 49U jump more than 20% in a NORMAL year?
--
-- Same self-join idea, but for every pair of consecutive years. Comparing
-- the 2021->2022 step with all other steps shows it is not normal borrowing.
SELECT  CASE WHEN a.fiscal_year = 2021 THEN 'FY2021 -> FY2022 (definition change)'
             ELSE 'all other year-to-year steps' END                      AS step,
        COUNT(*)                                                           AS state_years,
        SUM(CASE WHEN b.lt_debt_public_k > 1.2 * a.lt_debt_public_k THEN 1 ELSE 0 END)
                                                                           AS jumps_over_20pct,
        ROUND(CAST(100.0 * SUM(CASE WHEN b.lt_debt_public_k > 1.2 * a.lt_debt_public_k
                                    THEN 1 ELSE 0 END) / COUNT(*) AS NUMERIC), 1)
                                                                           AS share_pct
FROM    v_state_debt_to_gdp a
JOIN    v_state_debt_to_gdp b
        ON  b.state_fips  = a.state_fips
        AND b.fiscal_year = a.fiscal_year + 1
GROUP BY CASE WHEN a.fiscal_year = 2021 THEN 'FY2021 -> FY2022 (definition change)'
              ELSE 'all other year-to-year steps' END;


-- Q3. The typical state, year by year: median debt to GDP (50 states, DC excluded)
--
-- This is the line for the dashboard's trend chart. The era column marks the
-- break, so the chart draws two separate lines instead of joining them.
-- Median per year: same position trick as in 03 Q2, but PARTITION BY
-- fiscal_year restarts the numbering for each year.
WITH ranked AS (
    SELECT  fiscal_year,
            era,
            debt_to_gdp_pct,
            ROW_NUMBER() OVER (PARTITION BY fiscal_year ORDER BY debt_to_gdp_pct) AS pos,
            COUNT(*)     OVER (PARTITION BY fiscal_year)                         AS n
    FROM    v_state_debt_to_gdp
    WHERE   is_dc = 0
)
SELECT  fiscal_year,
        era,
        ROUND(CAST(AVG(CASE WHEN pos IN ((n + 1) / 2, (n + 2) / 2) THEN debt_to_gdp_pct END)
                   AS NUMERIC), 2)                                        AS median_debt_to_gdp_pct
FROM    ranked
GROUP BY fiscal_year, era
ORDER BY fiscal_year;


-- Q4. Era 1 (FY2012 -> FY2021): did the ratio move because of DEBT or because of GDP?
--
-- A ratio can fall because the numerator (debt) shrank or because the
-- denominator (the economy) grew faster. A credit analyst always asks which.
-- debt_growth_pct and gdp_growth_pct answer it; the ratio change in
-- percentage points (pp) is the result.
SELECT  a.state_name,
        a.debt_to_gdp_pct                                                     AS fy2012_pct,
        b.debt_to_gdp_pct                                                     AS fy2021_pct,
        ROUND(CAST(b.debt_to_gdp_pct - a.debt_to_gdp_pct AS NUMERIC), 2)      AS change_pp,
        ROUND(CAST(100.0 * (b.lt_debt_public_k - a.lt_debt_public_k)
                   / a.lt_debt_public_k AS NUMERIC), 1)                       AS debt_growth_pct,
        ROUND(CAST(100.0 * (b.gdp_millions - a.gdp_millions)
                   / a.gdp_millions AS NUMERIC), 1)                           AS gdp_growth_pct
FROM    v_state_debt_to_gdp a
JOIN    v_state_debt_to_gdp b
        ON  b.state_fips  = a.state_fips
        AND a.fiscal_year = 2012
        AND b.fiscal_year = 2021
WHERE   a.is_dc = 0
ORDER BY change_pp;


-- Q5. Era 2 (FY2022 -> FY2024): the most recent movement, same decomposition
--
-- data_check flags states where, in FY2023 or FY2024, more than 10% of the
-- year-end debt is not explained by borrowing minus repayment (see
-- v_debt_rollforward and 06 Q2). For those states the "debt growth" is at
-- least partly reclassification or a reporting problem, not new borrowing.
-- The EXISTS (...) test asks "is there at least one such year?".
SELECT  a.state_name,
        a.debt_to_gdp_pct                                                     AS fy2022_pct,
        b.debt_to_gdp_pct                                                     AS fy2024_pct,
        ROUND(CAST(b.debt_to_gdp_pct - a.debt_to_gdp_pct AS NUMERIC), 2)      AS change_pp,
        ROUND(CAST(100.0 * (b.lt_debt_public_k - a.lt_debt_public_k)
                   / a.lt_debt_public_k AS NUMERIC), 1)                       AS debt_growth_pct,
        ROUND(CAST(100.0 * (b.gdp_millions - a.gdp_millions)
                   / a.gdp_millions AS NUMERIC), 1)                           AS gdp_growth_pct,
        CASE WHEN EXISTS (SELECT 1 FROM v_debt_rollforward r
                          WHERE r.government_id = a.government_id
                            AND r.fiscal_year IN (2023, 2024)
                            AND ABS(r.unexplained_pct) > 10)
             THEN 'check: debt moved without matching borrowing'
             ELSE '' END                                                      AS data_check
FROM    v_state_debt_to_gdp a
JOIN    v_state_debt_to_gdp b
        ON  b.state_fips  = a.state_fips
        AND a.fiscal_year = 2022
        AND b.fiscal_year = 2024
WHERE   a.is_dc = 0
ORDER BY change_pp;
