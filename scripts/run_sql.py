"""Run a .sql file against data/gov_finance.db and print each result as a table.

Usage (run from the project folder):
    py scripts/run_sql.py sql/03_state_debt_to_gdp.sql

Each statement in the file is run in order; every query that returns rows is
printed with its column names. Only the Python standard library is used.
"""

import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DB_FILE = ROOT / "data" / "gov_finance.db"


def statements(sql_text):
    """Split a script into complete SQL statements (handles ; inside strings)."""
    buffer = ""
    for line in sql_text.splitlines(keepends=True):
        buffer += line
        if sqlite3.complete_statement(buffer):
            if buffer.strip():
                yield buffer.strip()
            buffer = ""
    if buffer.strip() and any(l.strip() and not l.strip().startswith("--") for l in buffer.splitlines()):
        yield buffer.strip()


def title_of(statement):
    """Use the first '-- Q...' comment line above a query as its title."""
    for line in statement.splitlines():
        if line.strip().startswith("-- Q"):
            return line.strip()[3:]
    return None


def print_table(columns, rows):
    text = [[("" if v is None else f"{v:,}" if isinstance(v, int) and abs(v) >= 10000 else str(v))
             for v in row] for row in rows]
    widths = [max(len(c), *(len(r[i]) for r in text)) if text else len(c) for i, c in enumerate(columns)]
    print("  ".join(c.ljust(w) for c, w in zip(columns, widths)))
    print("  ".join("-" * w for w in widths))
    for r in text:
        print("  ".join(v.rjust(w) if v.replace(",", "").replace(".", "").lstrip("-").isdigit() else v.ljust(w)
                        for v, w in zip(r, widths)))
    print(f"({len(rows)} rows)\n")


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 1
    sql_file = Path(sys.argv[1])
    conn = sqlite3.connect(DB_FILE)
    for stmt in statements(sql_file.read_text(encoding="utf-8")):
        cur = conn.execute(stmt)
        if cur.description:
            title = title_of(stmt)
            if title:
                print(f"=== {title} ===")
            print_table([d[0] for d in cur.description], cur.fetchall())
    conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
