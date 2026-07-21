# Rule: Benchmark Comparison Is Mandatory

Every evaluation MUST compare the model against the **Dexter Energy benchmark**:

- `DexterFeedInPrice` — Dexter's prediction of the **surplus** price (`IP_long`).
- `DexterTakeOffPrice` — Dexter's prediction of the **shortage** price (`IP_short`).

## MUST
- Every results/evaluation output MUST include a head-to-head comparison of the
  model against the Dexter benchmark on the same targets and horizons.
- Benchmark comparison is a **required step** of any evaluation pipeline — not
  optional, not a follow-up.
- The Dexter benchmark MUST be aligned **as-of the same vantage** as the model
  (point-in-time): see `no-leakage.md` for the valid-time vs publish-time rule.

## NEVER
- NEVER use the Dexter columns as a **training target**.
- NEVER use the Dexter columns as a **feature/input** to the model.
- The Dexter columns are a benchmark and a reference for output shape/update
  cadence — nothing else.

## Related
- Targets: `target-variables.md`
- Leakage / as-of alignment: `no-leakage.md`
