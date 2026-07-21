# Code templates by dataframe state

Pick the template that matches the dataframe at the current notebook step. Adapt column names — these examples assume `datetime_utc` for a tz-aware UTC column, `timestamp_raw` for a raw/naive/string column, and `ISP` for the target. Use whatever names match the user's data.

The invariant from SKILL.md: ISP is derived from the **localized timestamp**, never from row position. Every template here applies it.

## Template A — `ISP` already present

Don't add it again. If the user is doing integrity work, emit Template D (recompute-and-compare) and/or the per-day count assertion from [dst-transitions.md](dst-transitions.md). Otherwise emit nothing — no `ISP = df['ISP']` no-ops, no "just to be safe" recomputation. Trust the column.

## Template B — Clean tz-aware UTC datetime, no `ISP`

Assume `df['datetime_utc']` is `datetime64[ns, UTC]`.

```python
if 'ISP' not in df.columns:
    local = df['datetime_utc'].dt.tz_convert('Europe/Amsterdam')
    midnight = local.dt.normalize()                              # 00:00 local on the same date
    minutes_since_midnight = (local - midnight).dt.total_seconds() / 60
    df['ISP'] = (minutes_since_midnight // 15).astype(int) + 1
```

Why this is correct for every granularity:

- The subtraction `local - midnight` is between two tz-aware datetimes, so pandas resolves the DST fold correctly. On the autumn day, the first and second 02:15 produce different `total_seconds()` because their UTC offsets differ — one is UTC+2, the other UTC+1.
- `// 15` truncates downward, so a row whose start timestamp is `02:37` gets ISP = floor(157 / 15) + 1 = 11 (the ISP covering 02:30–02:44). That's "the first ISP this row's span falls into" — correct for 15-min, minute, hourly, and daily granularity alike.

## Template C — Raw / naive / string timestamps, no `datetime_utc`, no `ISP`

Assume `df['timestamp_raw']` is `object` (strings) or `datetime64[ns]` (naive). Adapt:

```python
if 'datetime_utc' not in df.columns:
    parsed = pd.to_datetime(df['timestamp_raw'])
    if parsed.dt.tz is None:
        # Source is local Amsterdam wall-clock. Localize explicitly.
        # ASK THE USER if the data's DST convention isn't documented — see comments below.
        localized = parsed.dt.tz_localize(
            'Europe/Amsterdam',
            ambiguous='raise',       # autumn duplicate 02:xx — decide explicitly
            nonexistent='raise',     # spring skipped 02:xx — decide explicitly
        )
        df['datetime_utc'] = localized.dt.tz_convert('UTC')
    else:
        df['datetime_utc'] = parsed.dt.tz_convert('UTC')

if 'ISP' not in df.columns:
    local = df['datetime_utc'].dt.tz_convert('Europe/Amsterdam')
    midnight = local.dt.normalize()
    minutes_since_midnight = (local - midnight).dt.total_seconds() / 60
    df['ISP'] = (minutes_since_midnight // 15).astype(int) + 1
```

Why `ambiguous='raise'` and `nonexistent='raise'` by default: a wrong guess about the source convention produces a silently-wrong ISP column, which then propagates through every downstream join, pivot, and model. Raising at localization time surfaces the issue loudly — the user has to make a real choice.

When the source convention is known:

- TenneT files publish UTC directly or include an explicit hour-marker — use that to build a boolean array for `ambiguous=` aligned with the rows in the duplicate 02:xx hour (True = first occurrence / DST in effect, False = second / standard time).
- For spring, `nonexistent='shift_forward'` is reasonable if the source publisher elides the missing hour by labeling the post-jump row as 03:00.
- `'infer'` is fine only when timestamps are monotonically increasing at known regular spacing — pandas can then figure out the fold automatically. Don't reach for it for ad-hoc data.

## Template D — Validation only (`ISP` already present, want to verify)

```python
local = df['datetime_utc'].dt.tz_convert('Europe/Amsterdam')
midnight = local.dt.normalize()
isp_recomputed = ((local - midnight).dt.total_seconds() / 60 // 15).astype(int) + 1
mismatch = df.loc[df['ISP'] != isp_recomputed]
assert mismatch.empty, f"ISP mismatch on {len(mismatch)} rows; first offenders:\n{mismatch.head()}"
```

Pair with the per-day count check from [dst-transitions.md](dst-transitions.md) for full coverage: recompute-and-compare catches per-row drift, per-day counts catch missing or duplicated rows that nonetheless individually agree with the timestamp.

## Notes on resampling (out of scope but commonly adjacent)

If the user asks to resample an hourly file to 15-minute resolution, that is a separate stage — emit it in its own clearly-labeled cell, not bundled with ISP tagging. Warn that expanding one hourly row to four 15-min rows is **interpolation, not measurement**: the right choice (forward-fill, divide-by-4, linear interpolation) depends on what the value represents (instantaneous reading vs. period mean vs. period sum). That's a domain decision, not a default.

The same applies to pivots: pivoting long-to-wide on a (date, ISP) index is fine and doesn't change row semantics, but make sure ISP has already been derived correctly from the localized timestamp — pivoting a row-position-derived ISP just propagates the DST bug into a wider table.
