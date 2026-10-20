"""Build the static dashboard in docs/ from data/gov_finance.db.

Usage (run from the project folder, after scripts/load_data.py):
    py scripts/build_dashboard.py
    py scripts/build_dashboard.py --preview PATH   # also write a single-file preview

Writes:
    docs/index.html                 the dashboard page (template: dashboard/dashboard.html)
    docs/data/dashboard-data.js     the numbers the page draws, as one JS object
    docs/data/*.csv                 the same numbers for download
    docs/.nojekyll                  tells GitHub Pages to serve files as-is

Every number comes from the metric views in sql/02_metric_views.sql; nothing
is typed by hand. The page loads its data with a <script> tag (not fetch),
so it also works when index.html is opened straight from disk.
Only the Python standard library is used.
"""

import argparse
import csv
import json
import sqlite3
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DB_FILE = ROOT / "data" / "gov_finance.db"
TEMPLATE = ROOT / "dashboard" / "dashboard.html"
DOCS = ROOT / "docs"

# Optional: the GitHub repository URL, shown as a "source code" link.
REPO_URL = ""

# Census publishes names in capitals; these are the display names.
CITY_NAMES = {
    "362061194805": ("New York City", "Includes its school system, CUNY community colleges and dependent authorities."),
    "062037161174": ("Los Angeles", "Excludes LAUSD and Los Angeles County."),
    "172031162236": ("Chicago", "Excludes Chicago Public Schools, the Park District and Cook County."),
    "482113187649": ("Dallas", "Excludes Dallas ISD, Dallas County and DART."),
    "122086194757": ("Miami", "Excludes Miami-Dade County and its school district."),
    "112001124214": ("Washington, DC", "City, county, state and school functions in one government."),
}

# A state-year is flagged when more than this share of year-end debt is not
# explained by borrowing minus repayment (v_debt_rollforward). FY2022 is the
# known Census reclassification year and is described separately.
CHECK_THRESHOLD_PCT = 10
RECLASS_YEAR = 2022


def query(conn, sql, params=()):
    conn.row_factory = sqlite3.Row
    return [dict(r) for r in conn.execute(sql, params)]


def collect(conn):
    states = query(conn, """
        SELECT  d.state_fips, d.state_name, d.is_dc, d.fiscal_year, d.era, d.economic_year,
                d.lt_debt_public_k, d.lt_debt_conduit_k, d.gdp_millions, d.population,
                d.debt_to_gdp_pct, d.debt_incl_conduit_to_gdp_pct, d.debt_per_capita,
                r.unexplained_pct
        FROM    v_state_debt_to_gdp d
        LEFT JOIN v_debt_rollforward r
               ON r.government_id = d.government_id AND r.fiscal_year = d.fiscal_year
        ORDER BY d.state_name, d.fiscal_year""")
    for s in states:
        u = s.pop("unexplained_pct")
        s["data_check"] = int(u is not None and abs(u) > CHECK_THRESHOLD_PCT
                              and s["fiscal_year"] != RECLASS_YEAR)

    # Median across the 50 states (DC excluded), the same position method as
    # sql/03 and sql/04, for both debt definitions.
    medians = query(conn, """
        WITH r AS (
            SELECT fiscal_year, era, debt_to_gdp_pct, debt_incl_conduit_to_gdp_pct,
                   ROW_NUMBER() OVER (PARTITION BY fiscal_year ORDER BY debt_to_gdp_pct) AS p1,
                   ROW_NUMBER() OVER (PARTITION BY fiscal_year ORDER BY debt_incl_conduit_to_gdp_pct) AS p2,
                   COUNT(*) OVER (PARTITION BY fiscal_year) AS n
            FROM v_state_debt_to_gdp WHERE is_dc = 0)
        SELECT fiscal_year, era,
               ROUND(AVG(CASE WHEN p1 IN ((n + 1) / 2, (n + 2) / 2) THEN debt_to_gdp_pct END), 3) AS median_pct,
               ROUND(AVG(CASE WHEN p2 IN ((n + 1) / 2, (n + 2) / 2) THEN debt_incl_conduit_to_gdp_pct END), 3)
                   AS median_incl_conduit_pct,
               MAX(n) AS states
        FROM r GROUP BY fiscal_year, era ORDER BY fiscal_year""")

    cities = query(conn, """
        SELECT  g.census_unit_id, c.fiscal_year, c.era, c.fiscal_year_end,
                c.lt_debt_public_k, c.population, c.debt_per_capita
        FROM    v_city_debt_per_capita c
        JOIN    governments g ON g.government_id = c.government_id
        ORDER BY g.census_unit_id, c.fiscal_year""")
    for c in cities:
        name, note = CITY_NAMES[c.pop("census_unit_id")]
        c["name"], c["note"] = name, note

    vintages = {r["source_vintage"] for r in query(conn, "SELECT DISTINCT source_vintage FROM population")}
    gdp_vintage = query(conn, "SELECT DISTINCT source_vintage FROM state_gdp")[0]["source_vintage"]
    meta = {
        "built": date.today().isoformat(),
        "fiscal_years": [r["fiscal_year"] for r in query(conn, "SELECT fiscal_year FROM fiscal_years ORDER BY 1")],
        "reclass_year": RECLASS_YEAR,
        "check_threshold_pct": CHECK_THRESHOLD_PCT,
        "repo_url": REPO_URL,
        "sources": [
            {"name": "U.S. Census Bureau, Annual Survey of State and Local Government Finances "
                     "and Census of Governments, Individual Unit Files, FY2012-2024",
             "detail": "Long-term debt outstanding, item 49U (and 44T for comparison); amounts in thousands of dollars"},
            {"name": f"U.S. Bureau of Economic Analysis, {gdp_vintage}",
             "detail": "Current-dollar GDP by state, millions of dollars (line 3)"},
            {"name": "U.S. Census Bureau, Population Estimates Program",
             "detail": "; ".join(sorted(vintages)) + " (July 1 estimates)"},
        ],
    }
    return {"meta": meta, "states": states, "medians": medians, "cities": cities}


def write_csv(path, rows, columns):
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=columns, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


DOWNLOADS_HTML = """<ul class="downloads">
  <li><a href="data/state_debt_to_gdp.csv">State debt to GDP, FY2012&ndash;2024 (CSV)</a></li>
  <li><a href="data/state_median_debt_to_gdp.csv">50-state median by year (CSV)</a></li>
  <li><a href="data/city_debt_per_capita.csv">City debt per capita (CSV)</a></li>
</ul>"""

PREVIEW_DOWNLOADS_HTML = """<p class="fine">CSV downloads are available on the published site.</p>"""


def render(template, data_tag, downloads):
    """Fill the template's two placeholders; return (head_part, body_part)."""
    html = template.replace("<!--DATA-->", data_tag).replace("<!--DOWNLOADS-->", downloads)
    head, sep, body = html.partition("<!--BODY-->")
    if not sep:
        raise SystemExit("template is missing the <!--BODY--> marker")
    return head.strip(), body.strip()


def main():
    parser = argparse.ArgumentParser(description="Build the static dashboard.")
    parser.add_argument("--preview", type=Path,
                        help="also write a single-file preview (data inlined, no downloads)")
    args = parser.parse_args()

    if not DB_FILE.exists():
        print(f"{DB_FILE} not found - run scripts/load_data.py first.")
        return 1
    conn = sqlite3.connect(DB_FILE)
    data = collect(conn)
    conn.close()

    (DOCS / "data").mkdir(parents=True, exist_ok=True)
    (DOCS / ".nojekyll").write_text("", encoding="utf-8")
    payload = json.dumps(data, separators=(",", ":"))
    (DOCS / "data" / "dashboard-data.js").write_text(
        "// Generated by scripts/build_dashboard.py - do not edit by hand.\n"
        f"window.DEBT_DATA = {payload};\n", encoding="utf-8")

    write_csv(DOCS / "data" / "state_debt_to_gdp.csv", data["states"],
              ["state_fips", "state_name", "is_dc", "fiscal_year", "era", "economic_year",
               "lt_debt_public_k", "lt_debt_conduit_k", "gdp_millions", "population",
               "debt_to_gdp_pct", "debt_incl_conduit_to_gdp_pct", "debt_per_capita", "data_check"])
    write_csv(DOCS / "data" / "state_median_debt_to_gdp.csv", data["medians"],
              ["fiscal_year", "era", "median_pct", "median_incl_conduit_pct", "states"])
    write_csv(DOCS / "data" / "city_debt_per_capita.csv", data["cities"],
              ["name", "fiscal_year", "era", "fiscal_year_end", "lt_debt_public_k",
               "population", "debt_per_capita", "note"])

    template = TEMPLATE.read_text(encoding="utf-8")
    head, body = render(template, '<script src="data/dashboard-data.js"></script>', DOWNLOADS_HTML)
    (DOCS / "index.html").write_text(
        "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n"
        f"{head}\n</head>\n<body>\n{body}\n</body>\n</html>\n", encoding="utf-8")
    print(f"Wrote docs/index.html, docs/data/ ({len(data['states'])} state rows, "
          f"{len(data['cities'])} city rows)")

    if args.preview:
        head, body = render(template, f"<script>window.DEBT_DATA = {payload};</script>",
                            PREVIEW_DOWNLOADS_HTML)
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        args.preview.write_text(f"{head}\n{body}\n", encoding="utf-8")
        print(f"Wrote preview {args.preview}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
