# data/

| Path | In git? | What it is |
|---|---|---|
| `raw/` | no | Census and BEA files, downloaded by `scripts/download_data.py` |
| `manifest.csv` | yes | URL, size, server date and SHA-256 of every raw file the database was built from (Census and BEA re-post revised files, so this pins the exact versions) |
| `reference/item_codes.csv` | yes | Census item codes with descriptions, categories, our `metric_group` roll-up and valid years, compiled from Census documentation (see below) |
| `gov_finance.db` | no | The SQLite database, built by `scripts/load_data.py` |

## Rebuild from scratch

```
py scripts/download_data.py    # about 120 MB; skips files already present
py scripts/load_data.py        # rebuilds data/gov_finance.db and runs all checks
```

(On Windows the Python launcher is `py`; elsewhere use `python`.)

## How `reference/item_codes.csv` was compiled

* **Descriptions:** Census item code list (`itemcodes.xlsx`); codes used only by
  local governments (C__, L__) come from the Census unit-file technical
  documentation. The `description_source` column says which.
* **first_year / last_year:** Census's own "NEW for", "EFFECTIVE" and
  "DISCONTINUED as of" notes, plus the 2022 *Summary of Content Changes*.
  Where the documentation and the data disagree (T14), the data wins and the
  conflict is written in `census_note`.
* **category / metric_group:** each code is assigned to exactly one group, and
  every assignment was checked against Census's official summary-tabulation
  definitions (`Finance_Aggregate_Lines_2021.xls`,
  `methodology_for_summary_tabulations_2010-2019.xls`).
* **Not included:** employee-retirement (pension) codes X__, Z77, Z78 - Census
  redefined several in 2017, and they come from a separate pension survey.

## Known data issues (found by the loader's checks)

* **F-codes changed meaning in 2022:** construction only through 2021; all
  capital outlay from 2022 (the G-codes were folded in). Use the
  `capital_outlay` group (F + G) for a consistent series.
* **2022 breaks:** conduit debt (44T), non-insurance-trust cash (W01/W31/W61),
  the C__/L__ functional detail and several welfare codes end in FY2021.
* **Long-term debt (49U) breaks at FY2022:** with the 2022 Census of
  Governments, debt was reclassified into the U codes; 49U jumps more than
  20% for 39 of 51 state governments (vs 2.6% of state-years otherwise).
  Compare governments within a year; measure trends only within FY2012-2021
  or FY2022-2024 (`era` column in the metric views). See `sql/04`.
* **Debt roll-forward anomalies** (`sql/06` Q2): e.g. Montana FY2020-21
  reports ~$75 billion of debt retired on ~$2.7 billion outstanding (a source
  error in debt-flow codes no metric uses); Texas FY2023 debt drops $11.6
  billion without matching retirements. Flagged, not corrected.
* **Miami cross-check:** Census 49U for FY2024 is $401.2 million; the City of
  Miami's FY2023 Popular Annual Financial Report states total debt
  outstanding of $443.0 million at Sept 30, 2023. Difference (~9%) not
  reconciled.
* **T18 (2023+):** Census's published state totals include a tax code T18 that
  is absent from the unit files (about $1.9 billion across 39 states in FY2023,
  $2.6 billion across 41 in FY2024). Not loaded; total-tax figures for state
  governments in those years are understated by that amount.
