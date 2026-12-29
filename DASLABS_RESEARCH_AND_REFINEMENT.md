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

### 3. ThrustLab against published engines

Vacuum specific impulse, seven engines: mean signed percentage error +1.12 %, mean absolute 1.34 %, worst 2.59 %.
Sea level: +1.59 % and 1.72 %. The c* efficiency is a typical value for each propellant pair, not a measurement.

### 4. Displays that said more than was solved (corrected 29 December 2026)

- The live exhaust flow quoted thrust and specific impulse while the flow was still starting, for example 1,150 s for an
  RS-25. Both now read "not steady yet" until the thrust and throat flow hold within a tenth.
- Without WebGL 2 the drawn plume sat under the heading "Start-up, solved live". It is now headed and described as a drawing.

## Milestones

| | State |
|---|---|
| 1 Correctness | done: links, validation state, statistics, shared figures, provenance, each tested |
| 2 Interface | done: sections, linked station, tables, lists, result pinning. Table columns cannot be resized by hand |
| 3 Credibility | done with the data available. One measured piston engine; no measured rocket plume or jet station data |
| 4 Research tools | done: notebook, comparison, reference values, exports, repeat script, PDF reports |
| 5 Visual refinement | done: home page stations, stills for all 37 engines, graphics reset |
| 6 Academic | done: research page, 8 exercises, documentation, changelog |
| 7 Verification | see below |

## Where things are

| What | Files |
|---|---|
| Comparisons and their statistics | `app/benchmarks.py`, `app/data/benchmarks.json`, `app/schemas_validation.py` |
| Pages (built from `scripts/pages`) | `scripts/build_pages.py`, `app/static/{validation,research,learn,documentation,changelog}.html` |
| Links that open an engine | `app/static/ds/engines.js`, `engines.json`, written by `teardown/build_engines.py` |
| Source of every result | `app/static/ds/provenance.js`, `app/data/references.json` |
| Notebook and reports | `app/static/ds/studies.js`, `app/study_report.py`, `app/schemas_report.py` |
| Engine sections | `app/static/ds/schematic.js` |
| Table tools | `app/static/ds/tables.js` |
| Stills for browsers without 3D | `app/static/previews`, made by `teardown/preview_stills.cjs` and `.py` |
| Cache tokens | `scripts/bump_tokens.py <deployed revision> <token>` |

No dependency was added.

## Verification (29 December 2026)

| Check | Result |
|---|---|
| Python tests, including 37 frozen solver outputs at 1e-9 | 1,383 passed (1,254 before this work) |
| `tests/e2e/home.cjs`, `workspace.cjs`, `research.cjs` (Edge) | 36 of 36, 94 of 94, 34 of 34 |
| `tests/e2e/viewers.cjs` (Edge) | 132 of 132 |
| `tests/e2e/access.cjs` names, contrast, targets | 36 of 36 page views clean. Automated checks only, not a statement of conformance |
| `tests/e2e/access.cjs` sizes, 3840 x 2160 to 360 x 640 | 221 of 221 page views clean |

Performance on the development laptop (Intel UHD graphics, local server, 1440 x 900, one run each, so not field data):

| Page | LCP | CLS | Slowest interaction | Frame rate |
|---|---|---|---|---|
| Home | 196 ms | 0.003 | 40 ms | 241 |
| PropulsionLab | 236 ms | 0.007 | 24 ms | 241 |
| PistonLab | 92 ms | 0.018 | 16 ms | 238 |
| ThrustLab, live flow running | 440 ms | 0.031 | 16 ms (was 1,024 ms) | 228 (was 22) |
| Validation | 168 ms | 0.000 (was 0.424) | 40 ms | 241 |
| Research | 116 ms | 0.015 | not measured | 241 |
| Jet viewer | 452 ms | 0.008 | 96 ms | 44 |
| Piston viewer | 172 ms | 0.014 | 112 ms | 36 |

The 3D viewers do not reach 60 frames a second on integrated graphics. They stay above 30.

## Limits

- Compressor and turbine maps are synthetic. Turbofan turbine temperature and efficiencies are one fixed assumption set.
- One piston engine does not establish an accuracy. Two EPA test packages could add a second and a third; they have not
  been downloaded.
- Section geometry is representative: stage counts are published where they are known, radii are not.
- Not measured: a discrete graphics card, a real phone, a slow connection, Firefox and Safari for the new browser suite.
- References in `app/data/references.json` marked unread have not been read in full.

## Next

1. Deploy, when the author asks for it, from this branch: cache tokens are already set against revision 005b71b.
2. A second measured piston engine.
3. Valve timing and sizes for the default PistonLab engines, so that torque falls with speed for the right reason.
