"""Create an empty SQLite database from sql/01_schema.sql.

Usage (run from the project folder):
    python scripts/init_db.py             # creates data/gov_finance.db
    python scripts/init_db.py --rebuild   # deletes the existing file first

Only the Python standard library is used, so nothing needs installing.
"""

import argparse
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCHEMA_FILE = ROOT / "sql" / "01_schema.sql"
DB_FILE = ROOT / "data" / "gov_finance.db"


def main() -> int:
    parser = argparse.ArgumentParser(description="Create the empty database.")
    parser.add_argument(
        "--rebuild",
        action="store_true",
        help="delete the existing database file and start over",
    )
    args = parser.parse_args()

    if DB_FILE.exists():
        if not args.rebuild:
            print(f"{DB_FILE} already exists. Use --rebuild to start over.")
            return 1
        DB_FILE.unlink()

    DB_FILE.parent.mkdir(parents=True, exist_ok=True)
    schema_sql = SCHEMA_FILE.read_text(encoding="utf-8")

    conn = sqlite3.connect(DB_FILE)
    try:
        conn.executescript(schema_sql)
        conn.commit()
        rows = conn.execute(
            "SELECT type, name FROM sqlite_master "
            "WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' "
            "ORDER BY type, name"
        ).fetchall()
    finally:
        conn.close()

    print(f"Created {DB_FILE}")
    for kind, name in rows:
        print(f"  {kind:<5} {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
