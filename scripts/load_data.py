"""Build data/gov_finance.db from the raw Census and BEA files.

Usage (run from the project folder, after scripts/download_data.py):
    py scripts/load_data.py

The database is rebuilt from sql/01_schema.sql every time, so the script can
be re-run safely. Only the Python standard library is used.

What gets loaded
  states, fiscal_years      reference lists
  item_codes                data/reference/item_codes.csv (compiled from Census docs)
  governments               50 state governments, DC, and 5 cities
  finance_amounts           Census Individual Unit Files, fiscal years 2012-2024
  population                Census estimates (intercensal 2010-2019, Vintage 2025 for 2020+)
  state_gdp                 BEA current-dollar GDP by state
  metric views              sql/02_metric_views.sql (debt to GDP, debt per capita)

Checks (the script stops with an error if a hard check fails)
  * every in-scope government appears in every fiscal year
  * every record has the expected length and its year field matches the file
  * every item code is in item_codes (pension codes are skipped on purpose)
  * no amount falls outside its item code's documented first/last year
  * state-government amounts reconcile exactly to Census's own published
    state-government totals (the statetypepu file, level 2)
"""

import csv
import re
import sqlite3
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
DB_FILE = ROOT / "data" / "gov_finance.db"
SCHEMA_FILE = ROOT / "sql" / "01_schema.sql"
VIEWS_FILE = ROOT / "sql" / "02_metric_views.sql"
ITEM_CODES_CSV = ROOT / "data" / "reference" / "item_codes.csv"

FISCAL_YEARS = range(2012, 2025)
CENSUS_YEARS = {2012, 2017, 2022}          # years ending in 2 and 7: every government surveyed
NEW_ID_FROM = 2017                         # 2017+ files use 12-char IDs with FIPS state codes

# Pension (employee-retirement) codes: not loaded, see sql/01_schema.sql.
EXCLUDED_CODES = re.compile(r"^(X\d\d|Z77|Z78)$")

# In-scope local governments, identified by FIPS state + FIPS place code.
# DC is here because Census classifies it as a municipal government.
CITIES = [
    # (state_fips, place_fips, population geography)
    ("36", "51000", ("place", "3651000")),   # New York City
    ("06", "44000", ("place", "0644000")),   # Los Angeles
    ("17", "14000", ("place", "1714000")),   # Chicago
    ("48", "19000", ("place", "4819000")),   # Dallas
    ("12", "45000", ("place", "1245000")),   # Miami
    ("11", "50000", ("state", "11")),        # District of Columbia (use its state-level population)
]


class LoadError(Exception):
    pass


def check(condition, message):
    if not condition:
        raise LoadError(message)


# ----------------------------------------------------------------------------
# Small file helpers
# ----------------------------------------------------------------------------
def finance_zip(year):
    """Return the open zip for one fiscal year (file names vary by year)."""
    matches = [p for p in (RAW / "finance").glob(f"{year}*.zip")]
    check(len(matches) == 1, f"expected one finance zip for {year}, found {matches}")
    return zipfile.ZipFile(matches[0])


def member(z, pattern):
    """Find the one zip member whose name matches a regex."""
    names = [n for n in z.namelist() if re.search(pattern, n)]
    check(len(names) == 1, f"{z.filename}: expected one member matching {pattern}, got {names}")
    return names[0]


def read_lines(z, name):
    with z.open(name) as f:
        for raw in f:
            yield raw.decode("latin-1").rstrip("\r\n")


def read_xlsx_rows(path):
    """Yield each row of the first worksheet as a list of strings (stdlib only)."""
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    t_tag = f"{{{ns['m']}}}t"
    with zipfile.ZipFile(path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", ns):
                shared.append("".join(t.text or "" for t in si.iter(t_tag)))
        sheet = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
    for row in sheet.iter(f"{{{ns['m']}}}row"):
        cells = {}
        for c in row.findall("m:c", ns):
            col = re.match(r"[A-Z]+", c.get("r")).group()
            v = c.find("m:v", ns)
            if v is None:
                is_ = c.find("m:is", ns)
                text = "".join(t.text or "" for t in is_.iter(t_tag)) if is_ is not None else ""
            else:
                text = shared[int(v.text)] if c.get("t") == "s" else v.text
            cells[col] = text
        yield cells


# ----------------------------------------------------------------------------
# Parsers for the Census fixed-width files (layouts from the Census
# technical documentation, verified against the actual record lengths)
# ----------------------------------------------------------------------------
def parse_unit_record(line, year):
    """One line of the Individual Unit File -> (id, item_code, amount, data_year, flag)."""
    if year >= NEW_ID_FROM:
        # 12 id + 3 code + 12 amount + 4 year + 1 flag = 32. (The 2024 docs say
        # 33 with a 2-char flag; the actual files are 32 with a 1-char flag.)
        check(len(line) == 32, f"{year}: unexpected record length {len(line)}: {line!r}")
        return line[0:12], line[12:15], int(line[15:27]), int(line[27:31]), line[31]
    # 14 id + 3 code + 12 amount + 4 year + 1 flag = 34
    check(len(line) == 34, f"{year}: unexpected record length {len(line)}: {line!r}")
    return line[0:14], line[14:17], int(line[17:29]), int(line[29:33]), line[33]


def read_directory(year):
    """Directory file (Fin_PID_yyyy / Fin_GID_yyyy) -> list of dicts."""
    z = finance_zip(year)
    rows = []
    if year >= NEW_ID_FROM:
        for line in read_lines(z, member(z, r"Fin_PID_\d{4}\.txt$")):
            rows.append({"id": line[0:12], "name": line[12:76].strip(),
                         "state_fips": line[0:2], "type": line[2],
                         "place_fips": line[111:116], "fye": line[140:144]})
    else:
        for line in read_lines(z, member(z, r"Fin_GID_\d{4}\.txt$")):
            # Old IDs start with a Census alphabetical state code, so the FIPS
            # state comes from its own column (positions 114-115).
            rows.append({"id": line[0:14], "name": line[14:78].strip(),
                         "state_fips": line[113:115], "type": line[2],
                         "place_fips": line[118:123], "fye": line[147:151]})
    return rows


# ----------------------------------------------------------------------------
# Loaders
# ----------------------------------------------------------------------------
def create_database():
    if DB_FILE.exists():
        DB_FILE.unlink()
    conn = sqlite3.connect(DB_FILE)
    conn.executescript(SCHEMA_FILE.read_text(encoding="utf-8"))
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def load_states(conn):
    """50 states + DC, from the Vintage 2025 state population file."""
    with (RAW / "population" / "NST-EST2025-ALLDATA.csv").open(encoding="latin-1", newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["SUMLEV"] == "040" and r["STATE"] != "72"]  # 72 = Puerto Rico
    check(len(rows) == 51, f"expected 51 states incl. DC, got {len(rows)}")
    conn.executemany("INSERT INTO states VALUES (?, ?)", [(r["STATE"], r["NAME"]) for r in rows])
    return {r["NAME"]: r["STATE"] for r in rows}


def load_fiscal_years(conn):
    conn.executemany("INSERT INTO fiscal_years VALUES (?, ?)",
                     [(y, "census" if y in CENSUS_YEARS else "annual_sample") for y in FISCAL_YEARS])


def load_item_codes(conn):
    with ITEM_CODES_CSV.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    conn.executemany(
        "INSERT INTO item_codes VALUES (?, ?, ?, ?, ?, ?, ?)",
        [(r["item_code"], r["description"], r["category"], r["metric_group"] or None,
          int(r["first_year"]) if r["first_year"] else None,
          int(r["last_year"]) if r["last_year"] else None,
          r["census_note"] or None) for r in rows])
    return {r["item_code"] for r in rows}


def load_governments(conn):
    """Find each in-scope government in the newest (2024) and the last old-ID
    (2016) directory files, and confirm the pair with Census's crosswalk."""
    new_dir = read_directory(max(FISCAL_YEARS))
    old_dir = read_directory(NEW_ID_FROM - 1)

    # Crosswalk lines: "<6-digit unit number> <14-char old ID> <name>"; the
    # unit number is the last 6 characters of the new 12-character ID.
    crosswalk = {}
    for line in (RAW / "finance" / "PID_GID_Crosswalk.txt").read_text(encoding="latin-1").splitlines():
        parts = line.split()
        if len(parts) >= 2:
            crosswalk[parts[0]] = parts[1]

    def find(directory, gov_type, state_fips, place_fips=None):
        hits = [r for r in directory if r["type"] == gov_type and r["state_fips"] == state_fips
                and (place_fips is None or r["place_fips"] == place_fips)]
        check(len(hits) == 1, f"type {gov_type} state {state_fips} place {place_fips}: {len(hits)} matches")
        return hits[0]

    targets = [("0", s, None, ("state", s)) for (s,) in conn.execute("SELECT state_fips FROM states WHERE state_fips <> '11'")]
    targets += [("2", s, p, geo) for s, p, geo in CITIES]

    rows = []
    for gov_type, state_fips, place_fips, (geo_type, geo_id) in targets:
        new = find(new_dir, gov_type, state_fips, place_fips)
        old = find(old_dir, gov_type, state_fips, place_fips)
        check(crosswalk.get(new["id"][6:]) == old["id"],
              f"crosswalk disagrees for {new['name']}: {new['id']} vs {old['id']}")
        rows.append((new["id"], old["id"], new["name"],
                     "state" if gov_type == "0" else "municipality",
                     state_fips, new["fye"], geo_type, geo_id))
    conn.executemany(
        "INSERT INTO governments (census_unit_id, census_gid, government_name, government_type,"
        " state_fips, fiscal_year_end, pop_geo_type, pop_geo_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", rows)
    check(len(rows) == 56, f"expected 56 governments, got {len(rows)}")
    return len(rows)


def load_finance(conn, valid_codes):
    """Load every in-scope record for every fiscal year, then run the checks."""
    by_new = {r[0]: r[2] for r in conn.execute("SELECT census_unit_id, census_gid, government_id FROM governments")}
    by_old = {r[1]: r[2] for r in conn.execute("SELECT census_unit_id, census_gid, government_id FROM governments")}
    state_govs = {r[0] for r in conn.execute("SELECT government_id FROM governments WHERE government_type = 'state'")}
    code_years = {r[0]: (r[1], r[2]) for r in conn.execute("SELECT item_code, first_year, last_year FROM item_codes")}

    report = {"per_year": {}, "skipped_pension": Counter(), "flags": Counter(), "recon": {}}
    for year in FISCAL_YEARS:
        z = finance_zip(year)
        id_map = by_new if year >= NEW_ID_FROM else by_old
        rows, seen_govs = [], set()
        state_values = {}                      # (state code prefix, item) -> amount, for reconciliation
        for line in read_lines(z, member(z, r"FinEstDAT.*\.txt$")):
            unit_id, code, amount, data_year, flag = parse_unit_record(line, year)
            gov = id_map.get(unit_id)
            if gov is None:
                continue                       # not one of our 56 governments
            check(data_year == year, f"{year} file contains a {data_year} record: {line!r}")
            if gov in state_govs:
                state_values[(unit_id[:2], code)] = amount
            if EXCLUDED_CODES.match(code):
                report["skipped_pension"][code] += 1
                continue
            check(code in valid_codes, f"{year}: item code {code} is not in item_codes.csv")
            first, last = code_years[code]
            check((first is None or year >= first) and (last is None or year <= last),
                  f"{year}: code {code} is outside its documented years {first}-{last}")
            rows.append((gov, year, code, amount, flag))
            seen_govs.add(gov)
            report["flags"][flag] += 1
        check(len(seen_govs) == 56, f"{year}: only {len(seen_govs)} of 56 governments found")
        conn.executemany("INSERT INTO finance_amounts VALUES (?, ?, ?, ?, ?)", rows)
        report["per_year"][year] = len(rows)
        report["recon"][year] = reconcile_states(z, year, state_values)
    return report


# Codes left out of the reconciliation, and why:
#  - pension codes (X__, Z01, Z77, Z78): published totals come from Census's
#    separate pension survey; we do not load these codes at all.
#  - Z00 (total salaries & wages): an "exhibit" item; the published table uses
#    Census's payroll survey and differs from the unit file by a constant factor
#    (e.g. 1.0192 in 2013 and 2015-2019). Not used in any metric.
RECON_SKIP = re.compile(r"^(X\d\d|Z00|Z01|Z77|Z78)$")

# Known gap: from 2023 Census's published state totals include tax code T18,
# but T18 never appears in the Individual Unit Files (and is not described in
# the item code lists we have). It cannot be loaded without mixing sources, so
# the loader measures it and reports it instead of failing.
KNOWN_GAP_CODES = {"T18"}


def reconcile_states(z, year, state_values):
    """Compare every state-government amount with Census's published state-
    government total (statetypepu, level code 2). A state government is a single
    unit, so the two must be identical. From 2022 the published file lists an
    explicit 0 where the unit file simply has no row; both mean "no amount"."""
    published = {}
    for line in read_lines(z, member(z, r"\d\dstatetypepu\.txt$")):
        code = line[4:7]
        if line[2] == "2" and line[0:2] != "00" and not RECON_SKIP.match(code):  # level 2 = state government
            published[(line[0:2], code)] = int(line[8:20])
    mismatches = [(k, v, state_values.get(k)) for k, v in published.items()
                  if state_values.get(k, 0) != v]
    gaps = [m for m in mismatches if m[0][1] in KNOWN_GAP_CODES and m[0] not in state_values]
    mismatches = [m for m in mismatches if m not in gaps]
    check(not mismatches,
          f"{year}: state-government amounts differ from Census's published totals "
          f"(state code, item): published vs unit file: {mismatches[:10]}")
    matched = sum(1 for k, v in published.items() if v != 0 and state_values.get(k) == v)
    return matched, gaps


def load_population(conn, state_fips_by_name):
    rows = []
    # States 2010-2019: intercensal table (NST-EST2020INT-POP). Header rows say
    # "Population Estimate (as of July 1)"; states are listed by name (".Alabama").
    sheet = list(read_xlsx_rows(RAW / "population" / "nst-est2020int-pop.xlsx"))
    years_row = next(r for r in sheet if r.get("C") == "2010")
    year_cols = {col: int(v) for col, v in years_row.items() if v and v.isdigit() and 2010 <= int(v) <= 2019}
    check(len(year_cols) == 10, "intercensal state table: could not find the 2010-2019 July 1 columns")
    for r in sheet:
        name = (r.get("A") or "").lstrip(".")
        if r.get("A", "").startswith(".") and name in state_fips_by_name:
            for col, y in year_cols.items():
                rows.append(("state", state_fips_by_name[name], y, int(r[col]), "NST-EST2020INT (intercensal)"))
    check(sum(1 for r in rows if r[0] == "state") == 51 * 10, "intercensal state rows missing")

    # States 2020-2025: Vintage 2025
    with (RAW / "population" / "NST-EST2025-ALLDATA.csv").open(encoding="latin-1", newline="") as f:
        for r in csv.DictReader(f):
            if r["SUMLEV"] == "040" and r["STATE"] in state_fips_by_name.values():
                for y in range(2020, 2026):
                    rows.append(("state", r["STATE"], y, int(r[f"POPESTIMATE{y}"]), "NST-EST2025 (Vintage 2025)"))

    # Cities: SUMLEV 162 = incorporated place
    places = {state + place for state, place, geo in CITIES if geo[0] == "place"}
    for fname, years, vintage in [("sub-est2020int.csv", range(2010, 2020), "SUB-EST2020INT (intercensal)"),
                                  ("sub-est2025.csv", range(2020, 2026), "SUB-EST2025 (Vintage 2025)")]:
        found = set()
        with (RAW / "population" / fname).open(encoding="latin-1", newline="") as f:
            for r in csv.DictReader(f):
                geo = r["STATE"] + r["PLACE"]
                if r["SUMLEV"] == "162" and geo in places:
                    found.add(geo)
                    for y in years:
                        rows.append(("place", geo, y, int(r[f"POPESTIMATE{y}"]), vintage))
        check(found == places, f"{fname}: cities missing: {places - found}")
    conn.executemany("INSERT INTO population VALUES (?, ?, ?, ?, ?)", rows)
    return len(rows)


def load_gdp(conn, valid_states):
    with zipfile.ZipFile(RAW / "gdp" / "SAGDP.zip") as z:
        name = member(z, r"^SAGDP1__ALL_AREAS_\d{4}_\d{4}\.csv$")
        text = z.read(name).decode("latin-1")
        footnotes = z.read(member(z, r"^SAGDP1__Footnotes\.html$")).decode("latin-1")
    m = re.search(r"Last updated: ([A-Za-z]+ \d+, \d{4})", footnotes)
    vintage = f"BEA SAGDP1, last updated {m.group(1) if m else 'unknown'}"

    rows = []
    for r in csv.DictReader(text.splitlines()):
        if (r.get("LineCode") or "").strip() != "3":
            continue                               # other lines, and the footnote rows at the end
        fips = r["GeoFIPS"].strip().strip('"')
        state = fips[:2]
        if fips[2:] != "000" or state not in valid_states:
            continue                               # skip US total and regions
        check(r["Unit"].strip() == "Millions of current dollars", f"unexpected GDP unit: {r['Unit']}")
        for y in range(2010, 2026):
            value = (r.get(str(y)) or "").strip()
            if value and value[0] != "(":          # "(NA)" etc. = no figure -> no row
                rows.append((state, y, str(Decimal(value)), vintage))
    check(len({r[0] for r in rows}) == 51, "GDP: expected 51 states incl. DC")
    conn.executemany("INSERT INTO state_gdp VALUES (?, ?, ?, ?)", rows)
    return len(rows), vintage


# ----------------------------------------------------------------------------
def main():
    try:
        conn = create_database()
        with conn:
            state_fips_by_name = load_states(conn)
            load_fiscal_years(conn)
            codes = load_item_codes(conn)
            n_govs = load_governments(conn)
            fin = load_finance(conn, codes)
            n_pop = load_population(conn, state_fips_by_name)
            n_gdp, gdp_vintage = load_gdp(conn, set(state_fips_by_name.values()))
            conn.executescript(VIEWS_FILE.read_text(encoding="utf-8"))   # metric views
    except LoadError as e:
        print(f"\nLOAD FAILED: {e}")
        return 1

    print(f"Built {DB_FILE.relative_to(ROOT)}\n")
    print(f"governments      {n_govs} (50 states, DC, 5 cities)")
    print(f"item_codes       {len(codes)}")
    print("finance_amounts  rows per fiscal year:")
    for y, n in fin["per_year"].items():
        matched, gaps = fin["recon"][y]
        print(f"    {y}  {n:>6,} rows   reconciliation: {matched:,} state-government "
              f"amounts match Census's published totals exactly")
        if gaps:
            total = sum(v for _, v, _ in gaps)
            print(f"          known gap: code T18 published for {len(gaps)} states "
                  f"(${total * 1000:,.0f} in total) but absent from the unit file")
    print(f"    total {sum(fin['per_year'].values()):,}")
    print(f"    data_flag counts: {dict(fin['flags'])}")
    print(f"    pension codes skipped (by design): {sum(fin['skipped_pension'].values()):,} rows")
    print(f"population       {n_pop} rows")
    print(f"state_gdp        {n_gdp} rows ({gdp_vintage})")

    print("\nImputed or non-reported figures for the five cities and DC:")
    for name, year, n in conn.execute("""
            SELECT g.government_name, a.fiscal_year, COUNT(*)
            FROM finance_amounts a JOIN governments g USING (government_id)
            WHERE g.government_type = 'municipality' AND a.data_flag <> 'R'
            GROUP BY 1, 2 ORDER BY 1, 2"""):
        print(f"    {name:<20} FY{year}: {n} item(s)")
    conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
