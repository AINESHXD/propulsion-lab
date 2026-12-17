# Development roadmap

In dependency order. Sizes: S hours, M days, L weeks. Nothing is shown to users as complete until its verification items
pass and its limitations are written beside it.

## Done in this change (2026-12-17)

| Item | Files | Evidence |
|---|---|---|
| Engineering audit, physics gaps, architecture, V&V plan, this roadmap | `docs/platform/*.md` | n/a |
| Level 1 property library (NASA-7, frozen mixtures, inversions, range-checked) | `app/engine_core/thermo/properties.py`, `thermo/data/nasa7_species.json`, `scripts/build_nasa7_species.py` | V-P-1 to V-P-4 |
| Level 1 turbojet design point with conservation residuals and diagnostics | `app/engine_core/thermo/cycle_l1.py` | V-L1-1 to V-L1-5 |
| `POST /simulate/turbojet/fidelity-compare` (Level 0 and 1 side by side) | `app/main.py` | endpoint test |
| A2: "Real-gas" option relabelled as what it is (variable-cp temperatures, ideal gas; performance not recomputed; unavailable without Cantera) | `index.html`, `app.js` | n/a |
| C1: stale cycle responses discarded (generation counter, bumped on engine switch) | `app.js` | manual: see the summary |
| C2: validation docstring matches the code | `engine_core/validation.py` | n/a |

## Phase 1: correctness (remaining)

| ID | Item | Size | Depends on |
|---|---|---|---|
| P1-1 | Static-condition efficiencies returned as `null` with a reason, not 0 (B3); UI shows "undefined at M = 0" | S | none |
| P1-2 | Warn when the synthetic turbine map efficiency is clamped (B4) | S | none |
| P1-3 | Transient: report skipped steady-state samples (B5); label as quasi-steady first-order lag (B6) | S | none |
| P1-4 | Restate the off-design continuity residual as a consistency check, not an independent check (B2) | S | none |
| P1-5 | Result envelope (`diagnostics` block) on every design-point route | M | none |

## Phase 2: foundations

| ID | Item | Size | Depends on |
|---|---|---|---|
| P2-1 | Port the turbofan to Level 1 and run VAL-1 at Level 1; record old and new figures | M | done items |
| P2-2 | Split Level 1 into components (inlet, compressor, combustor, turbine, mixer, nozzle); turbojet and turbofan share them | M | P2-1 |
| P2-3 | Level 1 cooling air and bleed | M | P2-2 |
| P2-4 | Level 0 as a constant-cp `Mixture`, so one interface serves both levels | S | P2-2 |
| P2-5 | Nonlinear off-design matching on maps (Newton, explicit failure, residual history) | L | P2-2 |
| P2-6 | UI: fidelity selector with the Level 0/1 comparison and residuals shown | M | P2-1 |
| P2-7 | Level 2: equilibrium products from offline tables (no Cantera at runtime) | L | P2-4 |

## Later phases (each needs its own audit before starting)

Exergy (needs station h, s: available at Level 1), uncertainty propagation (Monte Carlo over the assumption set,
using the result envelope), user-supplied maps with provenance, MDO on Level 1, rotor-dynamics transients,
PistonLab two-zone model, V&V centre page that renders VALIDATION_PLAN.md from test results, research deliverables
(REFERENCES.bib and the rest) written only from sources that have been read.

## Not doing

- Claiming compliance with or certification to any standard.
- Tuning any assumption to reduce a validation error.
- Removing Level 0: it stays as the transparent textbook model and the baseline Level 1 is compared with.
