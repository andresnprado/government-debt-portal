-- =====================================================================
-- State & Local Government Finance Database: schema (stage 1)
-- Written for SQLite; valid PostgreSQL with the swaps listed at the bottom.
-- =====================================================================
--
-- DESIGN IN ONE PARAGRAPH
-- This is a small "star schema": a few DIMENSION tables that describe things
-- (which government? which year? what does item code X mean?) and FACT tables
-- that hold the measured numbers (dollar amounts, population). Facts point to
-- dimensions through FOREIGN KEYS, so a number can never refer to a government,
-- year, or item code that doesn't exist.
--
-- KEY VOCABULARY
--   PRIMARY KEY  : the column(s) that uniquely identify one row in a table.
--   FOREIGN KEY  : a column whose values must already exist as the primary key
--                  of another table. This is how tables are linked.
--   CHECK        : a rule the database enforces on every row (bad data is rejected).
--
-- SQLite only enforces foreign keys if you switch them on for each connection.
-- Without this line, the REFERENCES clauses below are silently ignored.
PRAGMA foreign_keys = ON;


-- ---------------------------------------------------------------------
-- DIMENSION: states
-- One row per state (and DC). Loaded from the Census population files in stage 2.
-- FIPS codes are stored as TEXT, not numbers, so leading zeros survive
-- ("01" = Alabama; as an integer it would become 1).
-- ---------------------------------------------------------------------
CREATE TABLE states (
    state_fips  TEXT PRIMARY KEY CHECK (length(state_fips) = 2),
    state_name  TEXT NOT NULL UNIQUE
);


-- ---------------------------------------------------------------------
-- DIMENSION: governments
-- One row per government unit in scope: the 50 state governments, the
-- District of Columbia, and the city governments of Miami, Chicago,
-- New York City, Los Angeles and Dallas.
-- government_type uses the Census Bureau's own classification. Census counts
-- DC as a MUNICIPAL government (it performs state, county, city and school
-- functions), so DC is 'municipality', not 'state'.
--
-- Census changed its ID system in 2017, so each government has two IDs:
--   census_unit_id : 12-character ID used in the 2017+ files. Digits 1-2 are
--                    the FIPS state code.
--   census_gid     : 14-character ID used in the 2016-and-earlier files.
--                    Digits 1-2 are a Census ALPHABETICAL state code, not
--                    FIPS (e.g. "10" = Florida there, but Delaware in FIPS).
-- The two are linked by Census's PID_GID_Crosswalk.txt.
-- ---------------------------------------------------------------------
CREATE TABLE governments (
    government_id    INTEGER PRIMARY KEY,         -- our own simple key
    census_unit_id   TEXT NOT NULL UNIQUE CHECK (length(census_unit_id) = 12),
    census_gid       TEXT NOT NULL UNIQUE CHECK (length(census_gid) = 14),
    government_name  TEXT NOT NULL,
    government_type  TEXT NOT NULL CHECK (government_type IN
                         ('state', 'county', 'municipality', 'township',
                          'special_district', 'school_district')),
    state_fips       TEXT NOT NULL REFERENCES states (state_fips),

    -- Month and day the government's fiscal year ends, as Census reports it
    -- (MMDD, e.g. '0630' = June 30). Explains which months a "fiscal year"
    -- of data covers; see the population-matching rule in stage 3.
    fiscal_year_end  TEXT CHECK (length(fiscal_year_end) = 4),

    -- Which population row belongs to this government? A state uses its state
    -- FIPS code; a city uses its state+place FIPS code. This is a lookup into
    -- the population table, not a true foreign key (see population below).
    pop_geo_type     TEXT CHECK (pop_geo_type IN ('state', 'place')),
    pop_geo_id       TEXT
);


-- ---------------------------------------------------------------------
-- DIMENSION: fiscal_years
-- The Census Bureau counts every government completely in years ending in
-- 2 and 7 ("census") and uses a sample in the other years ("annual_sample").
-- That matters: a government can be missing in a sample year, and we must
-- not mistake "not surveyed" for "spent zero".
-- Note: these are fiscal years, which do not line up with calendar years.
-- ---------------------------------------------------------------------
CREATE TABLE fiscal_years (
    fiscal_year  INTEGER PRIMARY KEY,
    survey_type  TEXT NOT NULL CHECK (survey_type IN ('census', 'annual_sample'))
);


-- ---------------------------------------------------------------------
-- DIMENSION: item_codes
-- The Census Bureau reports every dollar amount under a short item code.
-- This table translates codes into plain English and into the buckets we use
-- for analysis. It is filled in stage 2 from the Census documentation, and
-- every mapping will be checked by hand.
--
--   category      : the big four (revenue, expenditure, debt, cash_and_securities)
--   metric_group  : OUR roll-up used by the credit metrics, e.g. property tax,
--                   sales tax, interest on debt. NULL means "not used in a metric".
--   first_year /
--   last_year     : if a code is added, retired, or redefined, record the years
--                   it is valid. NULL means no known limit.
--   census_note   : the Census Bureau's own wording about a code's history
--                   (e.g. "DISCONTINUED as of 2022"), or our note where the
--                   documentation and the data disagree.
--
-- Loaded from data/reference/item_codes.csv, which was compiled from Census
-- documentation and checked against Census's official summary-tabulation
-- definitions. Employee-retirement (pension) codes X__, Z77, Z78 are not
-- loaded: Census redefined several of them in 2017 and no metric uses them.
-- ---------------------------------------------------------------------
CREATE TABLE item_codes (
    item_code     TEXT PRIMARY KEY,
    description   TEXT NOT NULL,
    category      TEXT NOT NULL CHECK (category IN
                      ('revenue', 'expenditure', 'debt', 'cash_and_securities', 'other')),
    metric_group  TEXT,
    first_year    INTEGER,
    last_year     INTEGER,
    census_note   TEXT
);


-- ---------------------------------------------------------------------
-- FACT: finance_amounts
-- One row = one dollar amount for one government, in one fiscal year, under
-- one item code. This "tall" layout (instead of one column per revenue source)
-- is deliberate: Census data is delivered this way, new codes need no schema
-- change, and revenue / expenditure / debt all live in one place.
--
-- The PRIMARY KEY spans three columns, so the same government can't report
-- the same item twice for the same year.
--
-- Missing data policy: if the Census has no figure, there is NO row. We never
-- store a made-up 0 or NULL. Absence of a row means "no reported figure".
--
-- amount_thousands: THOUSANDS of dollars, exactly as Census publishes it
-- ("1027008 represents $1,027,008,000" - Census technical documentation).
-- Kept in the published unit so any number can be checked against the source
-- file. A few balance codes (e.g. Y08) are legitimately negative.
--
-- data_flag: Census's flag for where the figure came from:
--   R = reported by the government   I = imputed (estimated) by Census
--   A = analyst correction            S = alternative source
--   N = not applicable                M = unknown
-- ---------------------------------------------------------------------
CREATE TABLE finance_amounts (
    government_id     INTEGER NOT NULL REFERENCES governments (government_id),
    fiscal_year       INTEGER NOT NULL REFERENCES fiscal_years (fiscal_year),
    item_code         TEXT    NOT NULL REFERENCES item_codes (item_code),
    amount_thousands  INTEGER NOT NULL,
    data_flag         TEXT    NOT NULL CHECK (data_flag IN ('R', 'I', 'A', 'S', 'N', 'M')),
    PRIMARY KEY (government_id, fiscal_year, item_code)
);

-- An index is like a book's index: it makes "find all rows for this item
-- code and year" fast without scanning the whole table.
CREATE INDEX idx_finance_item_year ON finance_amounts (item_code, fiscal_year);


-- ---------------------------------------------------------------------
-- FACT: population
-- Census population estimates as of July 1 of each year. One table holds both
-- states and cities, distinguished by geo_type:
--     geo_type 'state' -> geo_id is the 2-digit state FIPS code
--     geo_type 'place' -> geo_id is the 7-digit state+place FIPS code
-- source_vintage records which Census release the figure came from, because
-- the Census revises past estimates with each new release and the 2010s and
-- 2020s series come from different releases.
-- ---------------------------------------------------------------------
CREATE TABLE population (
    geo_type        TEXT    NOT NULL CHECK (geo_type IN ('state', 'place')),
    geo_id          TEXT    NOT NULL,
    estimate_year   INTEGER NOT NULL,
    population      INTEGER NOT NULL CHECK (population > 0),
    source_vintage  TEXT    NOT NULL,
    PRIMARY KEY (geo_type, geo_id, estimate_year)
);


-- ---------------------------------------------------------------------
-- FACT: state_gdp
-- Gross domestic product by state from the U.S. Bureau of Economic Analysis
-- (table SAGDP1, line 3: "Current-dollar GDP (millions of current dollars)").
-- One row per state (and DC) per CALENDAR year.
--
-- Current (nominal) dollars, not inflation-adjusted "real" GDP, because debt
-- is also in current dollars; a ratio must use the same kind of dollars.
-- Units differ from finance_amounts: GDP is in MILLIONS, Census amounts are
-- in THOUSANDS. Multiply GDP by 1,000 before dividing.
-- NUMERIC (not REAL) so PostgreSQL stores it exactly.
-- ---------------------------------------------------------------------
CREATE TABLE state_gdp (
    state_fips      TEXT    NOT NULL REFERENCES states (state_fips),
    calendar_year   INTEGER NOT NULL,
    gdp_millions    NUMERIC NOT NULL CHECK (gdp_millions > 0),
    source_vintage  TEXT    NOT NULL,
    PRIMARY KEY (state_fips, calendar_year)
);


-- ---------------------------------------------------------------------
-- VIEWS
-- A view is a saved query that behaves like a table. v_amounts joins the fact
-- table to its dimensions so later queries read naturally. The four views
-- below it give you the "revenue / expenditures / debt / cash" tables from
-- the original project outline without duplicating any data.
-- ---------------------------------------------------------------------
CREATE VIEW v_amounts AS
SELECT  g.government_id,
        g.government_name,
        g.government_type,
        s.state_fips,
        s.state_name,
        a.fiscal_year,
        a.item_code,
        i.description,
        i.category,
        i.metric_group,
        a.amount_thousands,
        a.data_flag
FROM    finance_amounts a
JOIN    governments g ON g.government_id = a.government_id
JOIN    states s      ON s.state_fips    = g.state_fips
JOIN    item_codes i  ON i.item_code     = a.item_code;

CREATE VIEW v_revenue     AS SELECT * FROM v_amounts WHERE category = 'revenue';
CREATE VIEW v_expenditure AS SELECT * FROM v_amounts WHERE category = 'expenditure';
CREATE VIEW v_debt        AS SELECT * FROM v_amounts WHERE category = 'debt';
CREATE VIEW v_cash        AS SELECT * FROM v_amounts WHERE category = 'cash_and_securities';


-- ---------------------------------------------------------------------
-- MOVING THIS TO POSTGRESQL (only if you ever want to)
--   * Delete the PRAGMA line.
--   * government_id: INTEGER PRIMARY KEY -> INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY
--   * amount_thousands: INTEGER -> BIGINT (safe headroom for the largest totals)
--   Everything else, including the views and the later queries, runs as written.
-- ---------------------------------------------------------------------
