# State Debt to GDP: a State & Local Government Finance Database

A SQLite database of U.S. Census Bureau government finance data for the 50 state
governments, DC and five large cities (New York, Los Angeles, Chicago, Dallas,
Miami), fiscal years 2012–2024, joined to Census population estimates and BEA
state GDP. SQL queries turn it into credit metrics, starting with **long-term debt
as a share of state GDP**, and a static dashboard publishes the results.

**Website:** [ourdebtproblem.com](https://ourdebtproblem.com) (state & city dashboard: [ourdebtproblem.com/states/](https://ourdebtproblem.com/states/))

Every number is built from public source files by scripts in this repository,
checked against the Census Bureau's own published totals, and pinned by checksum
in [`data/manifest.csv`](data/manifest.csv).

---

## Findings

### 1. The typical state's debt burden is modest, but the spread is wide

In FY2024 the median state government owed **4.1% of state GDP** in long-term
debt. The middle half of states sit between **2.5% and 5.5%**; the range runs
from Idaho (0.6%) to West Virginia (14.7%).

![State government long-term debt as a share of GDP, FY2024](docs/img/ranking-fy2024.svg)

### 2. The biggest borrowers are not the most burdened

California owes the most ($163.7 billion) but ranks **25th** by burden (4.3% of
GDP). Texas ($64.9 billion) ranks 39th at 2.4%. Massachusetts owes the same
$64.9 billion as Texas and ranks **5th** at 8.8%, because its economy is about a
quarter the size. Dollar totals describe size; ratios describe burden.
*(`sql/03_state_debt_to_gdp.sql`)*

### 3. Ratios fell mostly because economies grew, not because debt was repaid

![Median state debt to GDP, FY2012-2024](docs/img/median-trend.svg)

- **FY2012–2021:** the median fell from 4.46% to 3.81%, and 42 of 50 states
  improved. Median state debt still *grew* 8.1% while GDP grew 30.6%.
  California's debt fell 4.0% while its GDP grew 52.7%; Florida is a genuine
  paydown (debt −41.4%).
- **FY2022–2024:** 44 of 50 ratios fell. Median debt grew 1.8% while
  current-dollar GDP grew a median 18% (11–26%), partly from inflation.

A falling ratio driven by nominal GDP growth is not the same as deleveraging.
Each change is split into debt growth and GDP growth in
`sql/04_debt_to_gdp_trends.sql` and on the dashboard.

### 4. The Census Bureau changed the measuring stick in FY2022, and the data shows it

With its 2022 Census of Governments, the Census Bureau dropped conduit debt
(item `44T`: bonds issued for private borrowers such as hospitals and
universities) and recoded other debt into public-purpose debt (`49U`). Measured
in this data:

- `49U` jumped more than 20% between FY2021 and FY2022 for **39 of 51** state
  governments, against **2.7%** of all other year-to-year steps.
- In FY2022, **44 of 50** states' opening debt balance no longer matched the
  prior year's closing balance, a restatement visible in Census's own figures.
- Conduit debt mattered: in FY2021 Missouri's state government carried $14.7
  billion of conduit debt against $4.4 billion of its own.

So the database compares governments **within** a year freely, but measures
trends only **within** FY2012–2021 or FY2022–2024, never across the break (the
`era` column in every metric view). *(`sql/04_debt_to_gdp_trends.sql`)*

### 5. City debt is not comparable without accounting for overlapping governments

![City government debt per resident, FY2024](docs/img/city-debt-per-capita.svg)

New York City's government includes its school system and dependent authorities;
Chicago's excludes Chicago Public Schools, the Park District and Cook County. A
resident's real debt burden includes every government that overlaps the city.
Miami's low figure is genuine: Census reports $401.2 million and the City's own
FY2023 financial report states $443.0 million of total debt outstanding.
*(`sql/05_city_debt_per_capita.sql`)*

### 6. The checks caught problems in the source data

- **Montana** reports about $75 billion of debt *retired* in FY2020–21 on about
  $2.7 billion outstanding, an impossible figure in debt-flow codes no metric here
  uses.
- **Texas** FY2023 debt falls $11.6 billion with no matching retirements, then
  rebounds in FY2024.
- **Tax code T18** appears in Census's published state totals from FY2023 but not
  in the unit-level files ($1.9 billion across 39 states in FY2023).

Each is measured and flagged, not silently corrected. *(`sql/06_data_checks.sql`,
[`data/README.md`](data/README.md))*

---

## How the numbers are built

| | |
|---|---|
| **Debt** | Long-term debt outstanding at fiscal year-end, Census item `49U` (public purposes). All state-government debt: general obligation bonds plus revenue bonds of state agencies and authorities. Rating agencies usually measure narrower tax-supported debt. |
| **GDP** | BEA current-dollar GDP by state (table SAGDP1, line 3). Nominal, because debt is nominal. |
| **Population** | Census July 1 estimates: 2010–2020 intercensal series (consistent with the 2020 Census), Vintage 2025 from 2020. |
| **Timing** | Census fiscal year Y covers fiscal years ending July 1, Y−1 to June 30, Y. Each contains July 1 of Y−1, so year Y uses the July 1, Y−1 population and calendar-year Y−1 GDP. |
| **Units** | Census amounts are in thousands of dollars, BEA GDP in millions: `debt to GDP % = 100 × debt_thousands / (gdp_millions × 1,000)`. |
| **Scope** | State *government* only: debt of cities, counties and school districts is excluded. DC is a city-county-state-school government in one and is flagged wherever it appears. |

Full data caveats are in [`data/README.md`](data/README.md).

## Data checks built into the load

- All 56 governments are present in every fiscal year (Census includes the
  states and every city over 200,000 people in every annual sample).
- Every record is checked for length, year and a known item code; every code is
  checked against its documented first and last year.
- **Reconciliation:** each state government's amounts must equal the Census
  Bureau's published state-government totals exactly (about 7,000–8,700 amounts
  per year). Any mismatch stops the build.
- **Debt roll-forward:** ending debt is tested against beginning debt + issued −
  retired, the Census Bureau's own balance check (`v_debt_rollforward`).
- Old (2012–2016) and new (2017+) Census government IDs are matched through the
  Census crosswalk; pre-2017 files use Census's alphabetical state codes, not FIPS.

## Rebuild it yourself

Requires Python 3 (standard library only; on Windows the launcher is `py`).

```
py scripts/download_data.py      # ~120 MB of Census and BEA files into data/raw/
py scripts/load_data.py          # builds data/gov_finance.db and runs every check
py scripts/build_dashboard.py    # writes the state & city data into docs/data/ and rebuilds the site
py scripts/make_readme_charts.py # redraws the charts in this README
```

The rest of the website (national, world, per-person and issuance pages) uses
public APIs and does not need the database:

```
py scripts/fetch_public_data.py  # U.S. Treasury, TIC, FRED and IMF data into docs/data/
py scripts/build_site.py         # builds every page into docs/
py scripts/build_site.py --serve # same, then preview at http://localhost:8000
```

A GitHub Action ([`.github/workflows/refresh-data.yml`](.github/workflows/refresh-data.yml))
runs the first two commands every day at 23:00 UTC, commits `docs/` when the data
changed, and republishes the site. Run it by hand from the **Actions** tab. Because
it commits to `main`, run `git pull` before working locally.

## The website

`site/` holds the page sources: `layout.html` (shared header, navigation and
footer), `pages/*.html` (one per section), and `assets/` (shared styles, the
chart helpers in `odp.js`, and one script per page). The States & Cities page
is the original dashboard in `dashboard/dashboard.html`. `scripts/build_site.py`
assembles everything into `docs/`, which is what GitHub Pages serves.

| Section | Folder | Status |
|---|---|---|
| Home | `docs/` | Live |
| National Debt | `docs/national/` | Live; domestic holders and the default-tier scenario are placeholders |
| States & Cities | `docs/states/` | Live |
| World | `docs/world/` | Live |
| Per Person | `docs/per-person/` | Live; personal calculator is a placeholder |
| Ratings | `docs/ratings/` | Prototype leverage score; agency ratings and full scorecard are placeholders |
| Legislation & Issuance | `docs/legislation/` | Treasury auctions live; legislation impact and municipal issuance are placeholders |
| Case Studies | `docs/case-studies/` | Placeholder catalog |

Run any query file:

```
py scripts/run_sql.py sql/03_state_debt_to_gdp.sql
```

## What's in the repository

| Path | Contents |
|---|---|
| [`sql/01_schema.sql`](sql/01_schema.sql) | Star schema: `states`, `governments`, `fiscal_years`, `item_codes`, `finance_amounts`, `population`, `state_gdp` |
| [`sql/02_metric_views.sql`](sql/02_metric_views.sql) | Metric definitions: `v_state_debt_to_gdp`, `v_city_debt_per_capita`, `v_debt_rollforward` |
| [`sql/03_state_debt_to_gdp.sql`](sql/03_state_debt_to_gdp.sql) | FY2024 ranking, median and quartiles, dollars vs. burden |
| [`sql/04_debt_to_gdp_trends.sql`](sql/04_debt_to_gdp_trends.sql) | The FY2022 break measured; median by year; debt vs. GDP decomposition |
| [`sql/05_city_debt_per_capita.sql`](sql/05_city_debt_per_capita.sql) | City debt per resident; overlapping-debt notes; Miami source check |
| [`sql/06_data_checks.sql`](sql/06_data_checks.sql) | Coverage, debt roll-forward, restatements, imputed figures |
| [`data/reference/item_codes.csv`](data/reference/item_codes.csv) | 288 Census item codes with descriptions, roll-up groups and valid years, compiled from Census documentation |
| [`scripts/`](scripts/) | Download, load, query runner, dashboard and chart builders |
| [`dashboard/dashboard.html`](dashboard/dashboard.html) | Dashboard template; [`docs/`](docs/) holds the built site and CSV downloads |

The queries are written for SQLite in standard SQL (window functions, CTEs, no
SQLite-only functions) so they also run in PostgreSQL; see the notes at the end of
`sql/01_schema.sql` and `sql/02_metric_views.sql`.

### Schema

```mermaid
erDiagram
    states ||--o{ governments : "contains"
    governments ||--o{ finance_amounts : "reports"
    fiscal_years ||--o{ finance_amounts : "covers"
    item_codes ||--o{ finance_amounts : "classifies"
    governments |o..o{ population : "looked up by pop_geo_type + pop_geo_id"
    states ||--o{ state_gdp : "has"
```

Full column list: [`docs/schema.md`](docs/schema.md).

## Publishing the dashboard

The dashboard is a static page with no server: `docs/index.html` plus its data
files. It also works when opened straight from disk.

1. Push this repository to GitHub.
2. In the repository: **Settings → Pages → Build and deployment → Deploy from a
   branch**, branch `main`, folder **`/docs`**. `build_site.py` copies `CNAME`
   into `docs/`, so the custom domain keeps working. Then tick **Enforce HTTPS**.
3. Link to that address from your personal website. All links inside the page
   are relative, so it also works if the `docs/` folder is copied to any other
   host.
4. Optional: set `REPO_URL` at the top of `scripts/build_dashboard.py` and rerun it
   to add a "source code" link to the page footer.

## Sources

- U.S. Census Bureau, *Annual Survey of State and Local Government Finances* and
  *Census of Governments*, Individual Unit Files, FY2012–2024, with technical
  documentation and summary-tabulation methodology.
- U.S. Bureau of Economic Analysis, *GDP by State* (SAGDP1), released
  September 30, 2026.
- U.S. Census Bureau, Population Estimates Program: NST-EST2020INT, SUB-EST2020INT
  (2010–2020 intercensal), NST-EST2025 and SUB-EST2025 (Vintage 2025).
- City of Miami, *Popular Annual Financial Report*, fiscal year ended
  September 30, 2023 (cross-check only).

Census and BEA data are U.S. government works in the public domain. Exact file
versions and SHA-256 checksums: [`data/manifest.csv`](data/manifest.csv).
