# DST transitions for Europe/Amsterdam

## The EU rule

- **Spring forward:** last Sunday of March. Local time jumps 02:00 → 03:00. The 02:00–02:59 hour does not exist. Local day = 23 hours = **92 ISPs**.
- **Autumn fall-back:** last Sunday of October. Local time jumps 03:00 → 02:00. The 02:00–02:59 hour occurs twice. Local day = 25 hours = **100 ISPs**.

## Explicit dates, 2021–2026

| Year | Spring forward (92 ISPs) | Autumn fall-back (100 ISPs) |
|------|--------------------------|------------------------------|
| 2021 | 2021-03-28               | 2021-10-31                   |
| 2022 | 2022-03-27               | 2022-10-30                   |
| 2023 | 2023-03-26               | 2023-10-29                   |
| 2024 | 2024-03-31               | 2024-10-27                   |
| 2025 | 2025-03-30               | 2025-10-26                   |
| 2026 | 2026-03-29               | 2026-10-25                   |

This is the validation anchor — use it as the canonical date set in assertions. Beyond 2026, apply the last-Sunday-of-March / last-Sunday-of-October rule.

## What this means for ISP numbering (clock-aligned scheme)

On a clock-aligned scheme — each ISP is one 15-minute local wall-clock block, indexed from local midnight — the DST days look like this:

**Spring day** (e.g. 2023-03-26):

- ISPs 1–8 cover local 00:00 → 01:59.
- The next local instant after 01:59:59 is 03:00. There is no 02:xx.
- ISP 9 covers 03:00–03:14, ISP 10 covers 03:15–03:29, …, ISP 92 covers 23:45–23:59.
- Total: 92 ISPs.

**Autumn day** (e.g. 2023-10-29):

- ISPs 1–8 cover local 00:00 → 01:59.
- ISPs 9–12 cover the **first** 02:00–02:59 (CEST, UTC+2).
- ISPs 13–16 cover the **second** 02:00–02:59 (CET, UTC+1).
- ISP 17 covers 03:00–03:14, …, ISP 100 covers 23:45–23:59.
- Total: 100 ISPs.

Disambiguating the two 02:xx hours on the autumn day from wall-clock time alone is impossible — that's why the invariant in SKILL.md insists on deriving ISP from the UTC-aware timestamp.

## Verify against TenneT before trusting this scheme

The scheme above is the *expected* convention but worth confirming. Before publishing assertions a downstream pipeline depends on:

1. Download a real TenneT imbalance file for 2021-03-28 and 2021-10-31.
2. Group by local date and count distinct ISP values per day. Confirm 92 on spring, 100 on autumn.
3. Inspect the ISP-to-time alignment on the transition days. Does TenneT number them 1..92 / 1..100 with the clock-aligned scheme, or do they keep some other indexing (e.g. ISP-of-hour × 4 + offset, or an explicit hour-marker column)?
4. On the autumn day, find what disambiguates the duplicate hour. Common conventions: implicit (renumber so ISPs 9–12 ≠ 13–16), or an explicit hour column like `A` / `B`, or two-clock-hour fields.

If TenneT diverges from the clock-aligned scheme, adapt the validation assertion and surface the divergence to the user. Don't paper over it.

## Validation assertion shape

A clean per-day count check given a UTC-aware datetime and a populated ISP column:

```python
import pandas as pd
from datetime import date

spring_dates = {
    date(2021, 3, 28), date(2022, 3, 27), date(2023, 3, 26),
    date(2024, 3, 31), date(2025, 3, 30), date(2026, 3, 29),
}
autumn_dates = {
    date(2021, 10, 31), date(2022, 10, 30), date(2023, 10, 29),
    date(2024, 10, 27), date(2025, 10, 26), date(2026, 10, 25),
}

isps_per_day = (
    df.assign(local_date=df['datetime_utc'].dt.tz_convert('Europe/Amsterdam').dt.date)
      .groupby('local_date')['ISP']
      .nunique()
)

present_spring = sorted(spring_dates & set(isps_per_day.index))
present_autumn = sorted(autumn_dates & set(isps_per_day.index))
present_normal = sorted(set(isps_per_day.index) - spring_dates - autumn_dates)

assert (isps_per_day.loc[present_spring] == 92).all(), \
    f"spring days with wrong ISP count: {isps_per_day.loc[present_spring][lambda s: s != 92]}"
assert (isps_per_day.loc[present_autumn] == 100).all(), \
    f"autumn days with wrong ISP count: {isps_per_day.loc[present_autumn][lambda s: s != 100]}"
assert (isps_per_day.loc[present_normal] == 96).all(), \
    f"normal days with wrong ISP count: {isps_per_day.loc[present_normal][lambda s: s != 96]}"
```

Adapt column names and dtype assumptions to the user's dataframe.
