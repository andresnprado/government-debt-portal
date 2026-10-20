-- =====================================================================
-- Metric views (stage 3)
-- Created by scripts/load_data.py after the data is loaded.
-- Runs in SQLite and PostgreSQL (see the note at the bottom).
-- =====================================================================
--
-- THE TWO RULES EVERY METRIC HERE FOLLOWS
--
-- 1. Which debt? Census item 49U, "long-term debt outstanding - public
--    purposes", at the END of the fiscal year. We leave out 44T ("public debt
--    for private purposes", i.e. conduit debt such as bonds a state agency
--    issues on behalf of a hospital or university and that the borrower, not
--    the state, repays). 44T is still shown alongside for comparison.
--
--    SERIES BREAK AT FY2022 - the `era` column. With the 2022 Census of
--    Governments, Census dropped 44T and recoded debt "not meeting the
--    definition of conduit debt" into the U codes. Measured in this data,
--    49U jumped more than 20% between FY2021 and FY2022 for 39 of the 51
--    governments (median +33%), against 2.6% of state-years in 2012-2020.
--    So: compare governments WITHIN a year freely, and measure trends only
--    WITHIN an era (2012-2021 or 2022-2024) - never across the break.
--
-- 2. Which year's GDP and population? Census fiscal year Y covers fiscal
--    years that END between July 1 of Y-1 and June 30 of Y. Any 12-month
--    fiscal year ending in that window contains exactly one July 1, namely
--    July 1 of Y-1. So fiscal year Y is matched to:
--       - population estimated as of July 1, Y-1
--       - GDP for calendar year Y-1 (the calendar year containing that July 1)
--
-- UNITS: Census amounts are in THOUSANDS of dollars, BEA GDP is in MILLIONS.
--        debt_to_gdp_pct = 100 * debt_thousands / (gdp_millions * 1000)
--        debt_per_capita = debt_thousands * 1000 / population   (in dollars)


-- ---------------------------------------------------------------------
-- Helper: one row per government per fiscal year with its long-term debt.
-- "Pivots" two tall rows (49U and 44T) into two columns.
-- SUM(CASE ...) picks out each code; a code with no row stays NULL
-- (no reported figure), never a made-up 0.
-- ---------------------------------------------------------------------
CREATE VIEW v_long_term_debt AS
SELECT  government_id,
        fiscal_year,
        SUM(CASE WHEN item_code = '49U' THEN amount_thousands END) AS lt_debt_public_k,
        SUM(CASE WHEN item_code = '44T' THEN amount_thousands END) AS lt_debt_conduit_k
FROM    finance_amounts
WHERE   item_code IN ('49U', '44T')
GROUP BY government_id, fiscal_year;


-- ---------------------------------------------------------------------
-- DEBT ROLL-FORWARD ("balance check")
-- Census methodology: "The ending debt must equal the beginning debt plus
-- the debt issued minus the debt retired." This view tests it for every
-- government and year, using T + U codes together so it works on both
-- sides of the 2022 change:
--     beginning 19U+19T   issued 29U+24T   retired 39U+34T   ending 49U+44T
-- unexplained_k = ending - (beginning + issued - retired)
-- A large unexplained share means debt was reclassified, restated or
-- misreported - not borrowed or repaid. COALESCE(..., 0) treats a missing
-- component as nothing inside this arithmetic only.
-- ---------------------------------------------------------------------
CREATE VIEW v_debt_rollforward AS
WITH flows AS (
    SELECT  government_id,
            fiscal_year,
            SUM(CASE WHEN item_code IN ('19U', '19T') THEN amount_thousands END) AS beginning_k,
            SUM(CASE WHEN item_code IN ('29U', '24T') THEN amount_thousands END) AS issued_k,
            SUM(CASE WHEN item_code IN ('39U', '34T') THEN amount_thousands END) AS retired_k,
            SUM(CASE WHEN item_code IN ('49U', '44T') THEN amount_thousands END) AS ending_k
    FROM    finance_amounts
    WHERE   item_code IN ('19U', '19T', '29U', '24T', '39U', '34T', '49U', '44T')
    GROUP BY government_id, fiscal_year
)
SELECT  government_id,
        fiscal_year,
        beginning_k,
        issued_k,
        retired_k,
        ending_k,
        ending_k - (COALESCE(beginning_k, 0) + COALESCE(issued_k, 0) - COALESCE(retired_k, 0))
                                                                    AS unexplained_k,
        ROUND(CAST(100.0 * (ending_k - (COALESCE(beginning_k, 0) + COALESCE(issued_k, 0)
                                        - COALESCE(retired_k, 0))) / ending_k AS NUMERIC), 1)
                                                                    AS unexplained_pct
FROM    flows;


-- ---------------------------------------------------------------------
-- STATE DEBT TO GDP: the 50 state governments plus DC.
--
-- What it measures: how much long-term debt the state GOVERNMENT owes,
-- compared with the size of the state's economy in one year.
-- Why a credit analyst cares: GDP is a rough measure of the economic base
-- that ultimately pays the debt; a higher ratio means a heavier burden.
-- (Rating agencies more often use personal income as the denominator; GDP
-- is used here and the difference is noted in the README.)
--
-- Caveats carried by the data, not hidden:
--   * State government only. Debt of cities, counties and school districts
--     in the state is NOT included, so states that push borrowing down to
--     local governments look lighter.
--   * DC (is_dc = 1) is a city-county-state-school government in one, so
--     compare it with care.
-- ---------------------------------------------------------------------
CREATE VIEW v_state_debt_to_gdp AS
SELECT  g.government_id,
        s.state_fips,
        s.state_name,
        CASE WHEN g.state_fips = '11' THEN 1 ELSE 0 END             AS is_dc,
        d.fiscal_year,
        CASE WHEN d.fiscal_year <= 2021 THEN '2012-2021' ELSE '2022-2024' END AS era,
        d.fiscal_year - 1                                           AS economic_year,
        d.lt_debt_public_k,
        d.lt_debt_conduit_k,
        gdp.gdp_millions,
        p.population,
        ROUND(CAST(100.0 * d.lt_debt_public_k
                   / (gdp.gdp_millions * 1000) AS NUMERIC), 2)      AS debt_to_gdp_pct,
        -- Census's full pre-2022 definition (49U + 44T), for comparison only.
        -- COALESCE turns a missing 44T into 0 *inside this sum only*: from
        -- 2022 the code no longer exists, so it adds nothing.
        ROUND(CAST(100.0 * (d.lt_debt_public_k + COALESCE(d.lt_debt_conduit_k, 0))
                   / (gdp.gdp_millions * 1000) AS NUMERIC), 2)      AS debt_incl_conduit_to_gdp_pct,
        ROUND(CAST(1000.0 * d.lt_debt_public_k / p.population AS NUMERIC), 0)
                                                                    AS debt_per_capita
FROM    v_long_term_debt d
JOIN    governments g  ON g.government_id = d.government_id
JOIN    states s       ON s.state_fips    = g.state_fips
JOIN    state_gdp gdp  ON gdp.state_fips  = g.state_fips
                      AND gdp.calendar_year = d.fiscal_year - 1
JOIN    population p   ON p.geo_type      = g.pop_geo_type
                      AND p.geo_id        = g.pop_geo_id
                      AND p.estimate_year = d.fiscal_year - 1
WHERE   g.government_type = 'state'
   OR   g.state_fips = '11';                 -- DC


-- ---------------------------------------------------------------------
-- CITY DEBT PER CAPITA: the five cities plus DC.
--
-- What it measures: the city government's long-term debt per resident.
-- Why a credit analyst cares: it shows the debt load each resident supports.
--
-- BIG CAVEAT - overlapping debt is NOT included. Residents also pay for the
-- debt of every other government that overlaps the city:
--   New York City : includes its schools, CUNY community colleges and
--                   dependent authorities (e.g. the Municipal Water Finance
--                   Authority) - so it looks heavier than the others.
--   Chicago       : excludes Chicago Public Schools, the Park District,
--                   Cook County and the Water Reclamation District.
--   Los Angeles   : excludes LAUSD and Los Angeles County.
--   Dallas        : excludes Dallas ISD, Dallas County and DART.
--   Miami         : excludes Miami-Dade County and its school district.
-- (Census, Individual State Descriptions 2012.) These numbers compare city
-- GOVERNMENTS, not the full tax burden on residents.
-- ---------------------------------------------------------------------
CREATE VIEW v_city_debt_per_capita AS
SELECT  g.government_id,
        g.government_name,
        g.fiscal_year_end,
        d.fiscal_year,
        CASE WHEN d.fiscal_year <= 2021 THEN '2012-2021' ELSE '2022-2024' END AS era,
        d.lt_debt_public_k,
        d.lt_debt_conduit_k,
        p.population,
        ROUND(CAST(1000.0 * d.lt_debt_public_k / p.population AS NUMERIC), 0)
                                                                    AS debt_per_capita
FROM    v_long_term_debt d
JOIN    governments g  ON g.government_id = d.government_id
JOIN    population p   ON p.geo_type      = g.pop_geo_type
                      AND p.geo_id        = g.pop_geo_id
                      AND p.estimate_year = d.fiscal_year - 1
WHERE   g.government_type = 'municipality';


-- ---------------------------------------------------------------------
-- POSTGRESQL NOTE
-- Everything above is standard SQL. ROUND(CAST(... AS NUMERIC), n) is
-- written that way because PostgreSQL's ROUND(value, digits) only accepts
-- NUMERIC; 100.0 / 1000.0 force decimal (not integer) division in both.
-- ---------------------------------------------------------------------
