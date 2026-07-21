# Rule: No Leakage — Strict Real-Time Availability

Every feature the model uses MUST be available **in real time at the moment of
prediction**. Live balancing information publishes with a delay (on the order of
a couple of minutes). Standing at minute `t`, the model may only use data known up
to its real-time availability time — roughly `t − publication_lag`.

## Binding authority for availability offsets

`config/publication_lags.yaml` is the **single source of truth** for per-source
real-time availability. Replay/feature code MUST read availability offsets from it —
NEVER hardcode a lag, gate time, or boundary anywhere else. Each source's `basis`
field marks it `known` (cited) or `to-verify` (the encoded `conservative_default` is
binding until confirmed). Human-readable explanation and citations live in
`EDA/publication_lag_table.md`, which the YAML references.

## Two field-level nuances (binding)

1. **BDD live bids vs. SPD closure prices.** `BalanceDeltaData`'s price-setting-bid
   fields (`Highest Upward Regulation Price`, `Lowest Downward Regulation Price`,
   `Mid Price`) are **live-observable** at the BDD publication lag and ARE legitimate
   **lagged features**. The `SettlementPriceData` prices (`Price Surplus` = IP_long,
   `Price Shortage` = IP_short) are **closure-fixed targets** — never inputs. Do not
   conflate the two: a live bid price is allowed; a settlement price is not.
2. **The BDD lag is date-conditioned**, not a scalar: `+2 min` by default but `+5 min`
   for the documented window **2024-11-01 → 2025-07-31**. Replay MUST apply the
   interval-matched lag (keyed on row valid-time) so that window does not leak. See
   `lag_intervals` in the YAML.

## MUST
- Every feature MUST have an established **real-time availability time**
  (publication/refresh time), explicitly modeled — mirroring the Dexter
  distinction of:
  - `DexterDateTime` = valid-time (when a value applies to)
  - `DexterUpdate` = publish-time (when it became known)
  - `DexterDelayInMinutes` = the lag between them
- Feature construction MUST use, for each prediction vantage `t`, only the
  **latest value with publish-time ≤ t** (point-in-time / as-of join).
- **Leakage checks MUST be a required part** of the data-prep AND validation
  pipeline — not a manual afterthought.

## NEVER
- NEVER use **same-minute** information relative to a feature's true publication
  time. NEVER use **future** information.
- NEVER include a feature whose real-time availability **cannot be established**.
  Unknown availability ⇒ disallowed.
- NEVER let the target (or any post-ISP-closure settlement value) leak into the
  inputs for predicting that same or an earlier vantage.

## Related
- Benchmark as-of alignment: `benchmark-comparison.md`
- Horizon/ISP timing: `horizon-isp-framing.md`
