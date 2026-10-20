"""Download every raw source file used to build the database.

Usage (run from the project folder):
    py scripts/download_data.py           # skips files already downloaded
    py scripts/download_data.py --force   # downloads everything again

Files go to data/raw/ (git-ignored). A manifest with each file's URL, size,
server Last-Modified date and SHA-256 checksum is written to
data/manifest.csv, which IS committed: it records exactly which version of
each Census/BEA file the database was built from, because both agencies
revise and re-post their files.

Only the Python standard library is used.
"""

import argparse
import csv
import hashlib
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
MANIFEST = ROOT / "data" / "manifest.csv"

GOVFIN = "https://www2.census.gov/programs-surveys/gov-finances"
POPEST = "https://www2.census.gov/programs-surveys/popest"

# (local path under data/raw, URL). Census stores each year's file in a
# different folder and with slightly different capitalisation, so every
# URL is listed explicitly rather than built from a pattern.
SOURCES = [
    # --- Census: Individual Unit Files (one zip per fiscal year) ---------
    ("finance/2012_Individual_Unit_file.zip", f"{GOVFIN}/tables/2012/summary-tables/2012_Individual_Unit_file.zip"),
    ("finance/2013_Individual_Unit_file.zip", f"{GOVFIN}/tables/2013/summary-tables/2013_Individual_Unit_file.zip"),
    ("finance/2014_Individual_Unit_file.zip", f"{GOVFIN}/tables/2014/summary-tables/2014_Individual_Unit_file.zip"),
    ("finance/2015-individual-unit-file.zip", f"{GOVFIN}/datasets/2015/public-use-datasets/2015-individual-unit-file.zip"),
    ("finance/2016_Individual_Unit_file.zip", f"{GOVFIN}/datasets/2016/public-use-datasets/2016_Individual_Unit_file.zip"),
    ("finance/2017_Individual_Unit_File.zip", f"{GOVFIN}/tables/2017/2017_Individual_Unit_File.zip"),
    ("finance/2018_Individual_Unit_File.zip", f"{GOVFIN}/tables/2018/2018_Individual_Unit_File.zip"),
    ("finance/2019_Individual_Unit_File.zip", f"{GOVFIN}/tables/2019/2019_Individual_Unit_File.zip"),
    ("finance/2020_Individual_Unit_File.zip", f"{GOVFIN}/tables/2020/2020_Individual_Unit_File.zip"),
    ("finance/2021_Individual_Unit_File.zip", f"{GOVFIN}/tables/2021/2021_Individual_Unit_File.zip"),
    ("finance/2022_Individual_Unit_File.zip", f"{GOVFIN}/tables/2022/2022_Individual_Unit_File.zip"),
    ("finance/2023_Individual_Unit_Files.zip", f"{GOVFIN}/tables/2023/2023_Individual_Unit_Files.zip"),
    ("finance/2024_Individual_Unit_Files.zip", f"{GOVFIN}/tables/2024/2024_Individual_Unit_Files.zip"),
    # Links the pre-2017 government IDs (GID) to the 2017+ IDs (PID)
    ("finance/PID_GID_Crosswalk.txt", f"{GOVFIN}/tables/PID_GID_Crosswalk.txt"),

    # --- Census: documentation used to build item_codes -----------------
    ("finance_docs/itemcodes.xlsx",
     "https://www2.census.gov/programs-surveys/state/technical-documentation/code-list/itemcodes.xlsx"),
    ("finance_docs/Finance_Aggregate_Lines_2021.xls",
     f"{GOVFIN}/technical-documentation/classification-manual/Finance_Aggregate_Lines_2021.xls"),
    ("finance_docs/methodology_for_summary_tabulations_2010-2019.xls",
     f"{GOVFIN}/technical-documentation/classification-manual/methodology_for_summary_tabulations_2010-2019.xls"),

    # --- Census: population estimates ------------------------------------
    ("population/nst-est2020int-pop.xlsx", f"{POPEST}/tables/2010-2020/intercensal/national/nst-est2020int-pop.xlsx"),
    ("population/NST-EST2025-ALLDATA.csv", f"{POPEST}/datasets/2020-2025/state/totals/NST-EST2025-ALLDATA.csv"),
    ("population/sub-est2020int.csv", f"{POPEST}/datasets/2010-2020/intercensal/cities/sub-est2020int.csv"),
    ("population/sub-est2025.csv", f"{POPEST}/datasets/2020-2025/cities/totals/sub-est2025.csv"),

    # --- BEA: GDP by state ------------------------------------------------
    ("gdp/SAGDP.zip", "https://apps.bea.gov/regional/zip/SAGDP.zip"),
]

HEADERS = {"User-Agent": "gov-finance-db/1.0 (portfolio project; python urllib)"}


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def download(url: str, dest: Path) -> str:
    """Download url to dest (via a .part file) and return Last-Modified."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=300) as resp, tmp.open("wb") as out:
        expected = resp.headers.get("Content-Length")
        last_modified = resp.headers.get("Last-Modified", "")
        while chunk := resp.read(1 << 20):
            out.write(chunk)
    if expected is not None and tmp.stat().st_size != int(expected):
        tmp.unlink()
        raise RuntimeError(f"incomplete download ({tmp.stat().st_size} of {expected} bytes)")
    tmp.replace(dest)
    return last_modified


def read_manifest() -> dict:
    if not MANIFEST.exists():
        return {}
    with MANIFEST.open(newline="", encoding="utf-8") as f:
        return {row["local_path"]: row for row in csv.DictReader(f)}


def main() -> int:
    parser = argparse.ArgumentParser(description="Download raw source files.")
    parser.add_argument("--force", action="store_true", help="re-download files that already exist")
    args = parser.parse_args()

    old = read_manifest()
    rows, failures = [], []
    for local, url in SOURCES:
        dest = RAW / local
        if dest.exists() and not args.force and local in old:
            print(f"  skip  {local} (already downloaded)")
            rows.append(old[local])
            continue
        print(f"  get   {local}")
        try:
            last_modified = download(url, dest)
        except Exception as e:  # keep going; report all failures at the end
            print(f"        FAILED: {e}")
            failures.append(local)
            continue
        rows.append({
            "local_path": local,
            "url": url,
            "bytes": dest.stat().st_size,
            "server_last_modified": last_modified,
            "sha256": sha256_of(dest),
            "downloaded_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
        })

    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    with MANIFEST.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=[
            "local_path", "url", "bytes", "server_last_modified", "sha256", "downloaded_utc"])
        writer.writeheader()
        writer.writerows(rows)

    total_mb = sum(int(r["bytes"]) for r in rows) / 1e6
    print(f"\n{len(rows)} files ({total_mb:.1f} MB) listed in {MANIFEST.relative_to(ROOT)}")
    if failures:
        print("FAILED downloads:", *failures, sep="\n  ")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
