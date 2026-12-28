# DAS LABS research and refinement

The working record of the second development directive (scientific credibility, refinement, research tools). Started
28 December 2026 on branch `research-v2`, from commit `005b71b` (tag `baseline-research-v2`). Nothing here has been
deployed or pushed.

## Baseline (28 December 2026)

- 1,254 tests passed, none failed. 37 solver outputs are frozen in `tests/fixtures/solver_freeze.json.gz`.
- Defects seen in the pages: a home page engine opens the laboratory on a different, generic engine; the validation page
  loses its model choice on refresh; "mean error" named two different statistics; the jet schematic is a generic outline;
  the ThrustLab propellant list is cut off; station tables clip their last column.

## Scientific findings

### 1. The turbofan comparison was solved at the wrong flight speed (corrected)

The ICAO databank certifies engines at sea level with no airspeed. The comparison solved them at Mach 0.05, and neither
the code nor its history gives a reason. Evidence: `git log -p app/engine_core/validation.py` (commit 2579388) and the
databank's own test condition. The solver was not touched. The old condition stays in the sensitivity study.

| 26 turbofans, take-off fuel consumption | Mach 0.05 (before) | Static (now) |
|---|---|---|
| Constant properties, mean signed percentage error | +19.19 % | +12.98 % (95 % interval +10.9 to +15.0) |
| Constant properties, mean absolute percentage error | 19.19 % | 12.98 % |
| Constant properties, worst case | 29.4 % | 22.7 % |
| Variable properties, mean signed percentage error | +8.03 % | +2.55 % (95 % interval -0.1 to +5.1) |
| Variable properties, mean absolute percentage error | 8.97 % | 6.05 % |
| Variable properties, worst case | 24.1 % | 17.1 % |

Published posts that quote 19 % and 9 % (LinkedIn post 1 and the Instagram draft) describe the old condition.

### 2. PistonLab against a measured engine (first comparison)

Honda GX160 on ethanol, full throttle, ten dynamometer points (Torres and others, 2024, doi 10.1016/j.dib.2024.110390).
The rules were written down first and nothing was adjusted afterwards. Fuel consumption reads 12.9 % high on average
(worst 17.4 %), torque 42.9 % high (worst 48.0 %).

The flat torque curve of a default PistonLab engine has the same cause as the high torque: without valve timing and
sizes the model fills the cylinder completely at every speed, so torque falls only through friction and heat loss.
Engines built with a valve model breathe less at high speed. This is a missing input, not a constant to be corrected.

## Milestones

| | State |
|---|---|
| 1 Correctness: statistics, shared figures, deep links, validation state, provenance | in progress |
| 2 Interface: schematics, linked inspection, tables, typography | not started |
| 3 Credibility: validation centre, residuals, reference registry | backend done |
| 4 Research tools: studies, comparison, exports, reports | not started |
| 5 Visual refinement: station snapping, framing, fallbacks | not started |
| 6 Academic: library, exercises, changelog | not started |
| 7 Verification | not started |
