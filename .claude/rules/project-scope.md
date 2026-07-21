# Rule: Project Scope — Multi-Horizon Imbalance Price Forecaster

This project is a **multi-horizon, real-time forecaster** for the Dutch imbalance
market (TenneT balancing system). These constraints are binding on all modeling,
data-prep, and evaluation code.

## MUST
- Standing at minute `t`, the model MUST predict a **vector of values across
  multiple minute-ahead horizons** (t+1, t+2, …), NOT a single next-step value.
- The forecast MUST cover the **current ISP through to its closure** AND **at
  least one full ISP ahead**. An ISP is 15 minutes.
- The maximum horizon MUST be a **single configurable parameter**. One source of
  truth, passed/read explicitly.
- The forecast MUST be designed to **re-run every minute** from the new vantage
  point as newly available (lagged) data arrives — see `horizon-isp-framing.md`.

## NEVER
- NEVER hardcode a horizon length anywhere downstream (features, model, training
  loop, evaluation, plotting). All horizon-dependent logic derives from the single
  configurable max-horizon parameter.
- NEVER collapse the multi-horizon output into a single-step forecaster.

## Related
- Targets: `target-variables.md`
- Horizon/ISP mechanics: `horizon-isp-framing.md`
- Benchmark: `benchmark-comparison.md`
- Leakage: `no-leakage.md`
