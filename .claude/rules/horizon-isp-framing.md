# Rule: Horizon / ISP Framing

Horizons are defined in **minutes**, within and beyond the current ISP. An ISP
(Imbalance Settlement Period) is a fixed **15-minute** wall-clock window closing on
:00, :15, :30, :45.

## MUST
- Horizons MUST be expressed in minute-ahead steps from the current vantage `t`.
- The **current ISP** (the one `t` falls inside, still actionable for dispatch)
  MUST be predicted **up to its closure**.
- Prediction MUST continue **at least one full ISP ahead** of the current ISP.
- The intended operating mode is **re-running the forecast every minute** from the
  new vantage point, folding in newly available (lagged) data — code MUST support
  this rolling, per-minute re-inference.
- Because ISPs close on fixed boundaries, the **effective lead time is variable**:
  the distance to current-ISP closure shrinks as `t` advances through the window.
  Logic MUST be anchored to ISP boundaries, not assume a constant lead time.

## NEVER
- NEVER assume a fixed number of minutes to ISP closure; derive it from `t` and the
  15-minute boundary.
- NEVER stop the forecast at the current ISP — at least one ISP ahead is required.

## Related
- Scope and configurable max horizon: `project-scope.md`
- Real-time data timing: `no-leakage.md`
