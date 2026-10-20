# Schema diagram

Paste the block below into the README. GitHub draws it automatically.

```mermaid
erDiagram
    states ||--o{ governments : "contains"
    governments ||--o{ finance_amounts : "reports"
    fiscal_years ||--o{ finance_amounts : "covers"
    item_codes ||--o{ finance_amounts : "classifies"
    governments |o..o{ population : "looked up by pop_geo_type + pop_geo_id"
    states ||--o{ state_gdp : "has"

    states {
        TEXT state_fips PK
        TEXT state_name
    }

    governments {
        INTEGER government_id PK
        TEXT census_unit_id
        TEXT census_gid
        TEXT government_name
        TEXT government_type
        TEXT state_fips FK
        TEXT fiscal_year_end
        TEXT pop_geo_type
        TEXT pop_geo_id
    }

    fiscal_years {
        INTEGER fiscal_year PK
        TEXT survey_type
    }

    item_codes {
        TEXT item_code PK
        TEXT description
        TEXT category
        TEXT metric_group
        INTEGER first_year
        INTEGER last_year
        TEXT census_note
    }

    finance_amounts {
        INTEGER government_id PK,FK
        INTEGER fiscal_year PK,FK
        TEXT item_code PK,FK
        INTEGER amount_thousands
        TEXT data_flag
    }

    state_gdp {
        TEXT state_fips PK,FK
        INTEGER calendar_year PK
        NUMERIC gdp_millions
        TEXT source_vintage
    }

    population {
        TEXT geo_type PK
        TEXT geo_id PK
        INTEGER estimate_year PK
        INTEGER population
        TEXT source_vintage
    }
```

**Reading it:** the line between two tables is a relationship. `||--o{` means "one
on the left, zero or many on the right": one government reports many amounts. The
dotted line to `population` is a lookup rather than an enforced foreign key,
because population rows are identified by three columns together.

Four convenience views (`v_revenue`, `v_expenditure`, `v_debt`, `v_cash`) sit on
top of `finance_amounts` and are not drawn.
