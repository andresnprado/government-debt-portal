"""Draw the static charts used in README.md (SVG, light and dark aware).

Usage (run from the project folder, after scripts/load_data.py):
    py scripts/make_readme_charts.py

Writes docs/img/*.svg. Every value is read from the metric views in
sql/02_metric_views.sql. Only the Python standard library is used.
Colors follow the dashboard's validated palette; each SVG switches to its
dark values when the viewer's system is in dark mode.
"""

import sqlite3
import sys
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
DB_FILE = ROOT / "data" / "gov_finance.db"
OUT = ROOT / "docs" / "img"

STYLE = """<style>
  svg { --bg:#fcfcfb; --ink:#0b0b0b; --ink2:#52514e; --muted:#6f6e69; --grid:#e1e0d9; --axis:#c3c2b7;
        --s1:#2a78d6; --neutral:#a3a29c; }
  @media (prefers-color-scheme: dark) {
    svg { --bg:#1a1a19; --ink:#f0efec; --ink2:#c3c2b7; --muted:#9a9890; --grid:#2c2c2a; --axis:#45453f;
          --s1:#3987e5; --neutral:#6f6e69; }
  }
  text { font-family: "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif; fill: var(--ink2); }
  .title { font-size: 15px; font-weight: 600; fill: var(--ink); }
  .sub, .tick { font-size: 11px; fill: var(--muted); }
  .lab { font-size: 11.5px; }
  .grid { stroke: var(--grid); stroke-width: 1; }
  .axis { stroke: var(--axis); stroke-width: 1; }
</style>"""


def bar(x0, x1, y, h, r=4):
    """Bar with a 4px rounded data end and a square end at the baseline."""
    r = min(r, max(x1 - x0, 0), h / 2)
    return (f'M{x0:.1f},{y:.1f}H{x1 - r:.1f}Q{x1:.1f},{y:.1f} {x1:.1f},{y + r:.1f}'
            f'V{y + h - r:.1f}Q{x1:.1f},{y + h:.1f} {x1 - r:.1f},{y + h:.1f}H{x0:.1f}Z')


def svg_doc(w, h, title, sub, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" '
            f'role="img" aria-label="{escape(title)}">\n{STYLE}\n'
            f'<rect width="{w}" height="{h}" rx="8" fill="var(--bg)"/>\n'
            f'<text class="title" x="20" y="28">{escape(title)}</text>\n'
            f'<text class="sub" x="20" y="46">{escape(sub)}</text>\n{body}\n</svg>\n')


def ranking(conn):
    rows = conn.execute("""SELECT state_name, debt_to_gdp_pct, is_dc FROM v_state_debt_to_gdp
                           WHERE fiscal_year = 2024 ORDER BY debt_to_gdp_pct DESC""").fetchall()
    w, label_w, row_h, top = 760, 150, 17, 78
    plot_w = w - label_w - 70
    x_max = 15.0 if max(r[1] for r in rows) <= 15 else 20.0
    x = lambda v: label_w + v / x_max * plot_w
    h = top + len(rows) * row_h + 34
    out = []
    for t in range(0, int(x_max) + 1, 5):
        out.append(f'<line class="grid" x1="{x(t):.1f}" x2="{x(t):.1f}" y1="{top - 6}" y2="{h - 30}"/>')
        out.append(f'<text class="tick" x="{x(t):.1f}" y="{top - 10}" text-anchor="middle">{t}%</text>')
    for i, (name, v, is_dc) in enumerate(rows):
        y = top + i * row_h
        fill = "var(--neutral)" if is_dc else "var(--s1)"
        out.append(f'<text class="lab" x="{label_w - 8}" y="{y + 12}" text-anchor="end">{escape(name)}</text>')
        out.append(f'<path d="{bar(x(0), x(v), y + 3, 11)}" fill="{fill}"/>')
        out.append(f'<text class="lab" x="{x(v) + 5:.1f}" y="{y + 12}">{v:.2f}</text>')
    out.append(f'<line class="axis" x1="{x(0):.1f}" x2="{x(0):.1f}" y1="{top - 6}" y2="{h - 30}"/>')
    out.append(f'<text class="sub" x="20" y="{h - 12}">Gray bar: DC (city, county and state functions in one '
               f'government). Source: Census Bureau item 49U; BEA GDP by state.</text>')
    return svg_doc(w, h, "State government long-term debt as a share of GDP, FY2024",
                   "Public-purpose long-term debt (Census item 49U) / state GDP, calendar 2023", "\n".join(out))


def median_trend(conn):
    rows = conn.execute("""
        WITH r AS (SELECT fiscal_year, debt_to_gdp_pct,
                          ROW_NUMBER() OVER (PARTITION BY fiscal_year ORDER BY debt_to_gdp_pct) AS p,
                          COUNT(*) OVER (PARTITION BY fiscal_year) AS n
                   FROM v_state_debt_to_gdp WHERE is_dc = 0)
        SELECT fiscal_year, AVG(CASE WHEN p IN ((n + 1) / 2, (n + 2) / 2) THEN debt_to_gdp_pct END)
        FROM r GROUP BY fiscal_year ORDER BY fiscal_year""").fetchall()
    w, h, ml, mr, mt, mb = 760, 300, 56, 70, 84, 40
    pw, ph = w - ml - mr, h - mt - mb
    y_max = 6.0
    x = lambda i: ml + i / (len(rows) - 1) * pw
    y = lambda v: mt + ph - v / y_max * ph
    out = []
    for t in range(0, 7, 2):
        out.append(f'<line class="{"axis" if t == 0 else "grid"}" x1="{ml}" x2="{ml + pw}" y1="{y(t):.1f}" y2="{y(t):.1f}"/>')
        out.append(f'<text class="tick" x="{ml - 8}" y="{y(t) + 4:.1f}" text-anchor="end">{t}%</text>')
    for i, (fy, _) in enumerate(rows):
        out.append(f'<text class="tick" x="{x(i):.1f}" y="{h - 16}" text-anchor="middle">{fy}</text>')
    br = [r[0] for r in rows].index(2022)
    bx = (x(br - 1) + x(br)) / 2
    out.append(f'<line class="axis" x1="{bx:.1f}" x2="{bx:.1f}" y1="{mt - 8}" y2="{mt + ph}"/>')
    out.append(f'<text class="lab" x="{bx:.1f}" y="{mt - 14}" text-anchor="middle">Census redefined debt (FY2022)</text>')
    for seg in ((0, br - 1), (br, len(rows) - 1)):
        pts = " ".join(f'{x(i):.1f},{y(rows[i][1]):.1f}' for i in range(seg[0], seg[1] + 1))
        out.append(f'<polyline points="{pts}" fill="none" stroke="var(--s1)" stroke-width="2" '
                   f'stroke-linejoin="round" stroke-linecap="round"/>')
        for i in (seg[0], seg[1]):
            out.append(f'<circle cx="{x(i):.1f}" cy="{y(rows[i][1]):.1f}" r="4" fill="var(--s1)" '
                       f'stroke="var(--bg)" stroke-width="2"/>')
            anchor = "end" if i == seg[1] and seg[1] == br - 1 else "middle"
            dx = -8 if anchor == "end" else 0
            out.append(f'<text class="lab" x="{x(i) + dx:.1f}" y="{y(rows[i][1]) - 10:.1f}" '
                       f'text-anchor="{anchor}">{rows[i][1]:.2f}%</text>')
    return svg_doc(w, h, "Median state: long-term debt as a share of GDP, FY2012-2024",
                   "50 states (DC excluded). Compare years within each side of the FY2022 break, never across it.",
                   "\n".join(out))


CITY_NAMES = {"NEW YORK CITY": "New York City", "LOS ANGELES CITY": "Los Angeles", "CHICAGO CITY": "Chicago",
              "DALLAS CITY": "Dallas", "MIAMI CITY": "Miami", "WASHINGTON DC CITY": "Washington, DC"}


def cities(conn):
    rows = conn.execute("""SELECT government_name, debt_per_capita FROM v_city_debt_per_capita
                           WHERE fiscal_year = 2024 ORDER BY debt_per_capita DESC""").fetchall()
    w, label_w, row_h, top = 760, 150, 26, 80
    plot_w = w - label_w - 90
    x_max = 30000
    x = lambda v: label_w + v / x_max * plot_w
    h = top + len(rows) * row_h + 34
    out = []
    for t in range(0, x_max + 1, 10000):
        out.append(f'<line class="grid" x1="{x(t):.1f}" x2="{x(t):.1f}" y1="{top - 6}" y2="{h - 30}"/>')
        out.append(f'<text class="tick" x="{x(t):.1f}" y="{top - 10}" text-anchor="middle">${t // 1000}K</text>')
    for i, (name, v) in enumerate(rows):
        y = top + i * row_h
        out.append(f'<text class="lab" x="{label_w - 8}" y="{y + 17}" text-anchor="end">{escape(CITY_NAMES[name])}</text>')
        out.append(f'<path d="{bar(x(0), x(v), y + 7, 12)}" fill="var(--s1)"/>')
        out.append(f'<text class="lab" x="{x(v) + 6:.1f}" y="{y + 17}">${v:,.0f}</text>')
    out.append(f'<line class="axis" x1="{x(0):.1f}" x2="{x(0):.1f}" y1="{top - 6}" y2="{h - 30}"/>')
    out.append(f'<text class="sub" x="20" y="{h - 12}">City government only: NYC includes its schools; '
               f'Chicago, LA, Dallas and Miami exclude their school districts and counties.</text>')
    return svg_doc(w, h, "City government long-term debt per resident, FY2024",
                   "Census item 49U / Census population estimate (July 2023)", "\n".join(out))


def main():
    if not DB_FILE.exists():
        print(f"{DB_FILE} not found - run scripts/load_data.py first.")
        return 1
    OUT.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_FILE)
    for name, fn in [("ranking-fy2024.svg", ranking), ("median-trend.svg", median_trend),
                     ("city-debt-per-capita.svg", cities)]:
        (OUT / name).write_text(fn(conn), encoding="utf-8")
        print(f"Wrote docs/img/{name}")
    conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
