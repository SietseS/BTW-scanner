# Rule: Target Variables — Exactly Two Imbalance Prices

The model predicts **exactly two targets**, and nothing else:

1. **Surplus price** — `IP_long`, the long-position imbalance price.
2. **Shortage price** — `IP_short`, the short-position imbalance price.

Ground-truth realized values come from the `SettlementPriceData/` folder
(`Price Surplus`, `Price Shortage`). These are the only labels.

## MUST
- The model MUST forecast **where these two prices are heading during the live
  ISP** — a forward view that drives a dispatch decision.
- Targets MUST come from realized `SettlementPriceData/` values only.

## NEVER
- NEVER add a third target. Exactly two: `IP_long` and `IP_short`.
- NEVER reconstruct or predict **settlement mechanics** as targets OR as
  intermediate prediction steps. This explicitly includes:
  - regulation state
  - the bid ladder / merit order pricing
  - mid / upward / downward regulation prices
  - dual-pricing logic
  These are **after-the-fact settlement accounting**, not real-time inputs and not
  things to model. Where the two targets diverge (dual pricing) is **learned from
  data**, never derived from the formula.

## Related
- Scope: `project-scope.md`
- Benchmark (Dexter, not a target): `benchmark-comparison.md`
