-- =====================================================================
-- 03  State debt to GDP - where does each state stand today?
-- Run: py scripts/run_sql.py sql/03_state_debt_to_gdp.sql
-- Uses v_state_debt_to_gdp (sql/02_metric_views.sql) for the definitions.
-- =====================================================================


-- Q1. FY2024 ranking: long-term debt as a % of state GDP, highest first
--
-- How it works:
--   RANK() OVER (ORDER BY ... DESC) numbers the rows from highest ratio to
--   lowest without collapsing them (a "window function": it looks across all
--   rows but returns one value per row).
--   Dividing thousands by 1,000,000 shows debt in billions; GDP millions by
--   1,000 shows GDP in billions.
-- Reading it: a high ratio means the STATE government carries a lot of debt
-- relative to its economy - often because the state, not its cities, funds
-- schools, transport or local projects (e.g. Hawaii runs K-12 at state level).
-- Census counts ALL state-government debt here: general obligation bonds
-- plus revenue bonds of state agencies and authorities. Rating agencies
-- usually focus on narrower "tax-supported" debt, so their ratios are lower.
SELECT  RANK() OVER (ORDER BY debt_to_gdp_pct DESC)               AS rank,
        state_name,
        debt_to_gdp_pct,
        ROUND(CAST(lt_debt_public_k / 1000000.0 AS NUMERIC), 1)   AS debt_bn,
        ROUND(CAST(gdp_millions / 1000.0 AS NUMERIC), 1)          AS gdp_bn,
        debt_per_capita,
        CASE WHEN is_dc = 1 THEN 'DC: city+county+state in one' ELSE '' END AS note
FROM    v_state_debt_to_gdp
WHERE   fiscal_year = 2024
ORDER BY debt_to_gdp_pct DESC;


-- Q2. FY2024 summary across the 50 states (DC excluded): median, quartiles, range
--
-- Why the median and not the average: a few heavily indebted states would
-- pull an average up; the median is the "typical" state.
-- How it works (written so it runs in SQLite AND PostgreSQL, which have no
-- shared MEDIAN function):
--   ROW_NUMBER() numbers the 50 ratios from lowest (1) to highest (50) and
--   COUNT(*) OVER () puts n = 50 on every row. The median of an even count
--   is the average of positions n/2 and n/2 + 1 (25 and 26). Quartiles use
--   the same idea at positions n/4 and 3n/4.
WITH ranked AS (
    SELECT  debt_to_gdp_pct,
            ROW_NUMBER() OVER (ORDER BY debt_to_gdp_pct) AS pos,
            COUNT(*)     OVER ()                         AS n
    FROM    v_state_debt_to_gdp
    WHERE   fiscal_year = 2024 AND is_dc = 0
)
SELECT  MIN(debt_to_gdp_pct)                                        AS lowest_pct,
        ROUND(CAST(AVG(CASE WHEN pos IN ((n + 3) / 4, (n + 4) / 4) THEN debt_to_gdp_pct END)
                   AS NUMERIC), 2)                                  AS lower_quartile_pct,
        ROUND(CAST(AVG(CASE WHEN pos IN ((n + 1) / 2, (n + 2) / 2) THEN debt_to_gdp_pct END)
                   AS NUMERIC), 2)                                  AS median_pct,
        ROUND(CAST(AVG(CASE WHEN pos IN ((3 * n + 3) / 4, (3 * n + 4) / 4) THEN debt_to_gdp_pct END)
                   AS NUMERIC), 2)                                  AS upper_quartile_pct,
        MAX(debt_to_gdp_pct)                                        AS highest_pct,
        MAX(n)                                                      AS states
FROM    ranked;


-- Q3. FY2024: the five states with the most debt in dollars vs. by burden
--
-- Shows why ratios matter: the biggest borrowers in dollars are mostly the
-- biggest economies, and they are not necessarily the most burdened.
-- ROW_NUMBER() is computed twice with different orderings, then compared.
WITH r AS (
    SELECT  state_name,
            lt_debt_public_k,
            debt_to_gdp_pct,
            ROW_NUMBER() OVER (ORDER BY lt_debt_public_k DESC) AS rank_by_dollars,
            ROW_NUMBER() OVER (ORDER BY debt_to_gdp_pct DESC)  AS rank_by_ratio
    FROM    v_state_debt_to_gdp
    WHERE   fiscal_year = 2024 AND is_dc = 0
)
SELECT  state_name,
        ROUND(CAST(lt_debt_public_k / 1000000.0 AS NUMERIC), 1) AS debt_bn,
        rank_by_dollars,
        debt_to_gdp_pct,
        rank_by_ratio
FROM    r
WHERE   rank_by_dollars <= 5
ORDER BY rank_by_dollars;
