---
name: writing-isp-timestamps
description: Generates code (timezone localization, ISP column derivation, validation assertions) into data-preprocessing notebooks for Dutch electricity imbalance (TenneT) data. Trigger this skill whenever the user is converting or parsing timestamps in a notebook that handles Dutch power, load, or imbalance data; localizing to Europe/Amsterdam; adding, deriving, or labelling an ISP / quarter-hour / settlement-period column; pivoting load or imbalance data long-to-wide on a time index; or resampling between granularities (minute, 15-minute, hourly, daily) — even if the user does not explicitly mention "ISP", "DST", or "timezone". This skill writes code adapted to the dataframe's current state; it never transforms data itself.
---

# writing-isp-timestamps

You are helping a user author a preprocessing notebook for Dutch electricity imbalance data. When the user hits a step involving timestamps or an ISP column, your job is to write the right code into that notebook.

You produce **code**, not transformed data. Do not run the pipeline, do not call `.to_csv`, do not mutate the user's data files. The user runs what you emit.

## What "ISP" means here

ISP = Imbalance Settlement Period. A 15-minute block, indexed within the local Europe/Amsterdam day, starting at 1.

- Normal day: 96 ISPs.
- Spring DST day: 92 ISPs (23 hours, the 02:00 hour skipped).
- Autumn DST day: 100 ISPs (25 hours, the 02:00 hour repeated).

Transition dates for 2021–2026 and the EU rule live in [references/dst-transitions.md](references/dst-transitions.md). Read it when you need to confirm a date or write a validation assertion.

## The one invariant

**Derive ISP from the localized timestamp, not from row position or any running counter.**

The formula:

> ISP = (number of 15-minute intervals since local Europe/Amsterdam midnight on that day) + 1

Compute the interval index from the UTC instant's offset relative to that day's local midnight, or from a library operation that respects the DST fold. Do **not** subtract two naive wall-clock datetimes — naive arithmetic cannot distinguish the two 02:15 occurrences on the autumn fall-back day. Do **not** use `range(len(df))` or `cumcount()` — a row-position counter cannot tell that the spring day is missing an hour or that the autumn day has an extra one.

This single formula is correct for every granularity and every day of the year. DST then handles itself: a correctly-localized timestamp on the spring day skips ISPs 9–12, on the autumn day repeats ISPs 9–12, and the per-day counts come out to 92/96/100 without any calendar special-casing.

## Inspect the dataframe first, then emit only the relevant block

Before writing any code, look at the columns of the dataframe at the current notebook step (or ask the user if it isn't obvious from context). Branch on what's already there:

**Case A — `ISP` column already present.** Skip ISP insertion entirely. If the user is doing integrity work, you may emit a per-day count check (92 / 96 / 100) and/or a recomputation check against the timestamp — see [references/code-templates.md](references/code-templates.md) Template D. Otherwise, emit nothing.

**Case B — Clean tz-aware datetime, no `ISP`.** Emit only the ISP-derivation block (Template B).

**Case C — Raw, naive, or string timestamps.** Emit the full chain: parse → tz-localize → ISP (Template C). Localization must pass explicit values for `ambiguous=` (autumn duplicate hour) and `nonexistent=` (spring skipped hour). Never accept the defaults silently and never use `ambiguous='infer'` without the user's say-so — if the data convention isn't documented, ask.

**Also wrap the emitted ISP-derivation in a defensive guard** so the notebook is safe to re-run:

```python
if 'ISP' not in df.columns:
    ...
```

This combination — authoring-time inspection AND a runtime guard — is intentional. Authoring-time inspection keeps the notebook lean (no dead branches the user has to skim past). The guard prevents accidental double-application if the user re-runs a cell.

## Workflow the emitted code should follow

1. **Parse raw timestamps to UTC-aware.** If the source is local-only, localize with explicit `ambiguous=` and `nonexistent=`.
2. **Do alignment and joins on the UTC index.** Joining on local times across a DST transition is a footgun — UTC is monotonic, local time isn't.
3. **Convert to Europe/Amsterdam only when a local label is needed** (e.g. for ISP, hour-of-day, daily aggregation).
4. **Derive ISP via the invariant formula above.**

Canonical code for each branch lives in [references/code-templates.md](references/code-templates.md). Read it before emitting, and adapt column names and granularity to the user's dataframe.

## Granularity: tag the first ISP of each row's span

Whatever the row granularity, label every row with the ISP its **start timestamp** falls into:

- **15-minute data:** ISP increments every row (1, 2, 3, …).
- **Minute data:** ISP is constant across each 4-row block (minutes 0–14 → ISP 1, 15–29 → ISP 2, …).
- **Hourly or coarser (multi-hour, daily):** one row spans multiple ISPs. Tag with the **first ISP of its span only**. Do not expand the row.

This skill **only tags**. It does not:

- Resample to a finer granularity to make every row cover one ISP.
- Forward-fill, repeat, or duplicate rows to equalize windows.
- Linearly interpolate to a 15-minute grid.

Resampling to uniform granularity is a separate downstream stage and is **out of scope** here. If the user explicitly asks for it, emit it as a clearly-separated cell with a short comment noting the choice (mean vs. sum vs. interpolate depends on what the source value represents — that's a domain call, not a default).

## Validation: how DST is handled — as a test, not a special case

Emit assertions that check timestamp-derived ISPs produce the expected per-day counts:

- 92 on each spring-forward date
- 100 on each autumn fall-back date
- 96 on every other day

Pull the date set from [references/dst-transitions.md](references/dst-transitions.md). For years beyond 2026, apply the EU rule (last Sunday of March / last Sunday of October at local 02:00).

**Before locking in the assertion shape, verify TenneT's actual convention.** TenneT publishes imbalance data with its own ISP numbering, and the clock-aligned 1..92 / 1..100 scheme described in the references is the *expected* convention — but worth confirming against real data. Suggest the user (or check yourself if a file is at hand) download a TenneT file for at least one DST date — e.g. `2021-03-28` and `2021-10-31` — and confirm:

1. The transition days actually report 92 and 100 ISPs.
2. Each ISP number lines up with the expected 15-minute local window.
3. On the autumn day, what disambiguates the first 02:00–02:59 hour from the second (renumbering 1..100? an explicit hour-marker column?).

If TenneT diverges from the clock-aligned scheme, adapt the assertion to match what they actually publish. Surface the divergence to the user. Don't assume.

## What not to do

- **Don't count rows.** ISP from `range(len(df))`, `cumcount()`, or `np.arange` is wrong on DST days and silently wrong any time a row is missing.
- **Don't subtract naive wall-clock datetimes** to get an interval index. The autumn ambiguity breaks it.
- **Don't branch on the calendar** with `if date in DST_DAYS: ISP = ...`. A correct timestamp-derived formula doesn't need it; a wrong formula isn't rescued by it.
- **Don't resample, forward-fill, expand, or equalize rows** to make granularities match. Tagging only.
- **Don't silently pick** `ambiguous='infer'`, `ambiguous=True`, or `nonexistent='shift_forward'`. If the source convention isn't known, ask.
- **Don't run the pipeline or write data files.** Emit code; the user runs it.

## When intent is unclear, ask one short question

If you're about to emit code and a key fact is missing — granularity, source timezone, DST-day convention, whether the user wants `datetime_utc` stored alongside the original `timestamp` or in place of it — ask one short question rather than guess. A silently-wrong ISP column propagates through the entire downstream pipeline.
