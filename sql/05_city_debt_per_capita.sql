-- =====================================================================
-- 05  City debt per capita - New York, Los Angeles, Chicago, Dallas, Miami (+ DC)
-- Run: py scripts/run_sql.py sql/05_city_debt_per_capita.sql
-- Uses v_city_debt_per_capita (sql/02_metric_views.sql).
--
-- READ FIRST: these figures cover each CITY GOVERNMENT only. Debt of
-- overlapping governments (school districts, counties, transit and park
-- districts) is not included, and what the city government itself contains
-- differs a lot - NYC includes its school system, Chicago does not. See the
-- caveat list in 02_metric_views.sql. Compare with that in mind.
--
-- TIMING: Census "fiscal year 2024" = fiscal years ending July 2023-June 2024.
--   NYC, Los Angeles (June 30 year-end)    -> the city's own FY2024
--   Dallas, Miami, DC (September 30)        -> the city's own FY2023
--   Chicago (December 31)                   -> calendar year 2023
-- =====================================================================


-- Q1. FY2024: long-term debt per resident, highest first
SELECT  government_name,
        fiscal_year_end,
        ROUND(CAST(lt_debt_public_k / 1000000.0 AS NUMERIC), 2) AS debt_bn,
        population,
        debt_per_capita
FROM    v_city_debt_per_capita
WHERE   fiscal_year = 2024
ORDER BY debt_per_capita DESC;


-- Q2. Do the cities show the same FY2022 series break as the states?
-- Same self-join as 04 Q1: FY2021 and FY2022 side by side.
SELECT  a.government_name,
        ROUND(CAST(a.lt_debt_public_k / 1000000.0 AS NUMERIC), 2)              AS debt_49u_fy2021_bn,
        ROUND(CAST(COALESCE(a.lt_debt_conduit_k, 0) / 1000000.0 AS NUMERIC), 2) AS conduit_44t_fy2021_bn,
        ROUND(CAST(b.lt_debt_public_k / 1000000.0 AS NUMERIC), 2)              AS debt_49u_fy2022_bn,
        ROUND(CAST(100.0 * (b.lt_debt_public_k - a.lt_debt_public_k)
                   / a.lt_debt_public_k AS NUMERIC), 1)                       AS change_pct
FROM    v_city_debt_per_capita a
JOIN    v_city_debt_per_capita b
        ON  b.government_id = a.government_id
        AND a.fiscal_year   = 2021
        AND b.fiscal_year   = 2022
ORDER BY change_pct DESC;


-- Q3. Debt per capita within each era (never across the FY2022 break)
-- MIN/MAX(CASE ...) pulls the first and last year of each era onto one row
-- per city - another way to "pivot" years into columns.
SELECT  government_name,
        MAX(CASE WHEN fiscal_year = 2012 THEN debt_per_capita END) AS fy2012,
        MAX(CASE WHEN fiscal_year = 2021 THEN debt_per_capita END) AS fy2021,
        ROUND(CAST(100.0 * (MAX(CASE WHEN fiscal_year = 2021 THEN debt_per_capita END)
                          - MAX(CASE WHEN fiscal_year = 2012 THEN debt_per_capita END))
                   / MAX(CASE WHEN fiscal_year = 2012 THEN debt_per_capita END) AS NUMERIC), 1)
                                                                   AS era1_change_pct,
        MAX(CASE WHEN fiscal_year = 2022 THEN debt_per_capita END) AS fy2022,
        MAX(CASE WHEN fiscal_year = 2024 THEN debt_per_capita END) AS fy2024,
        ROUND(CAST(100.0 * (MAX(CASE WHEN fiscal_year = 2024 THEN debt_per_capita END)
                          - MAX(CASE WHEN fiscal_year = 2022 THEN debt_per_capita END))
                   / MAX(CASE WHEN fiscal_year = 2022 THEN debt_per_capita END) AS NUMERIC), 1)
                                                                   AS era2_change_pct
FROM    v_city_debt_per_capita
GROUP BY government_name
ORDER BY fy2024 DESC;


-- Q4. Source check - Miami
-- Census reports Miami's long-term debt (49U) for fiscal year 2024 (the
-- city's year ended Sept 30, 2023) as shown below. The City of Miami's own
-- Popular Annual Financial Report for that year states: "The City had total
-- debt outstanding of $443.0 million plus $4.2 million of unamortized bond
-- premiums as of September 30, 2023."
-- Census: about $401 million; city report: $443.0 million. Same order of
-- magnitude, so Miami's low figure is real (most of its long-term
-- obligations are pensions, not bonds), but a ~9% gap remains unexplained;
-- it is documented in the README rather than adjusted.
SELECT  government_name,
        fiscal_year,
        lt_debt_public_k                                        AS census_49u_thousands,
        ROUND(CAST(lt_debt_public_k / 1000.0 AS NUMERIC), 1)    AS census_49u_millions
FROM    v_city_debt_per_capita
WHERE   government_name = 'MIAMI CITY'
  AND   fiscal_year = 2024;
