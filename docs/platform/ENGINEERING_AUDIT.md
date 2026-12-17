# Engineering audit: PropulsionLab, PistonLab, ThrustLab

Scope: all three DAS LABS divisions, with equal priority. PropulsionLab (gas turbines and ramjets), PistonLab
(reciprocating engines), ThrustLab (rocket and spacecraft propulsion: liquid, solid, hybrid, electric).

| Division | Audit status |
|---|---|
| PropulsionLab | Done (sections A to D below) |
| ThrustLab | Done (section T below), 2026-12-17 |
| PistonLab | **Not yet done in this depth.** Only the classification row below has been checked. It is the next audit item (roadmap P0-1), with the same depth as the other two |

Physics and numerical audit, 2026-12-17, against commit `9625215` (PropulsionLab) and `7dd78ad` (ThrustLab). It complements `docs/AUDIT.md` (2026-10-02),
which covered performance, accessibility and deployment and deliberately left the physics out of scope.

Every finding cites the code it rests on. Findings are ranked by scientific significance first, then severity.
Complexity is S (hours), M (days), L (weeks). "Validation" says what evidence a fix needs before release.

## Baseline (measured)

| Quantity | Value | How measured |
|---|---|---|
| Test suite | 938 passing | `.venv/Scripts/python -m pytest -q` |
| 26-engine TSFC library, mean signed error | +19.2 % (95 % bootstrap interval +16.9 to +21.3) | `engine_core.validation.summarise(run_all())` |
| Same, worst absolute error | 29.4 % | as above |
| Same, Spearman rank correlation | 0.86 (0.61 to 0.97) | as above |
| Full 26-engine run time | 0.12 s | wall clock, one process |
| Cantera on the deployed site | not installed | `requirements-prod.txt` |

## What is genuine physics and what is assumption

| Module | Classification | Basis |
|---|---|---|
| `turbojet.py`, `turbofan.py`, `turboprop.py`, `ramjet.py`, `scramjet.py` | Physical model, constant properties | Station-by-station 1D cycle, two fixed gases (cold 1004 J/kg K, gamma 1.4; hot 1150 J/kg K, gamma 1.33) |
| `real_gas.py`, `gas_service.py` | Physical model, optional | Variable-cp ideal gas through Cantera; post-hoc comparison only (A2) |
| `combustor_equilibrium.py` | Physical model, optional | Cantera adiabatic equilibrium; needs Cantera |
| `off_design.py` | Reduced-order physical model | Constant turbine temperature and pressure ratio (choked turbine and nozzle), calibrated from the design point |
| `compressor_maps.py`, `turbine_maps.py` | Synthetic | Generated map shapes scaled to the design point, not measured maps (labelled "synthetic" in code) |
| `transient.py`, `turbofan_transient.py` | Empirical reduced-order | First-order lag of spool speed toward a steady-state line, fixed time constant (A6) |
| `emissions.py` | Calibrated physical model | Two-zone Cantera reactor network; primary-zone equivalence ratio tuned to the ICAO EINOx band; correlation fallback without Cantera |
| `optimization.py` | Algorithm | NSGA-II (Deb et al. 2002) over the turbojet cycle |
| `validation.py` (engine_core) | Comparison against certified data | ICAO databank TSFC, one fixed assumption set |
| `piston/thermo.py`, `piston/cycle.py` | Physical model | Crank-angle march with temperature-dependent cp, Wiebe heat release, Woschni heat transfer |
| `rocket/*` | Physical model | Cantera-built shifting-equilibrium tables (offline), Saint-Robert and Marxman regression, electrostatic thruster relations |
| ThrustLab `cfd.js`, `plume.js` | Physical model, verified only against the 1D model | 2D axisymmetric Euler (GPU); hybrid PIC plume |

## Findings

### A. Thermodynamic foundations

**A1. The primary cycle is constant-cp, two-gas.** Rank 1. Significance high, severity high, complexity M,
validation: verification against an independent property evaluation, then re-run of the 26-engine comparison.
`app/engine_core/constants.py:8-13`. Every thrust, TSFC and efficiency the site reports comes from this
model. The error is not uniform: cp of air rises from about 1005 J/kg K at 300 K to about 1100 J/kg K at 900 K,
so high-pressure-ratio compressors, the ones the validation library leans on, are where it costs most.
**Status: addressed by the Level 1 kernel (`app/engine_core/thermo/`, see DEVELOPMENT_ROADMAP.md).**

**A2. The "real gas" option is a post-hoc temperature comparison, and it is not a real-gas model.** Rank 2.
Significance high (it is the site's claim to higher fidelity), severity high, complexity S for the wording, M to
make it propagate. Validation: none for the wording.
- `turbojet.py:265-353`: it recomputes three station temperatures for the same work and pressure ratios. Thrust,
  fuel flow and TSFC are unchanged.
- `schemas.py:80`, `app.js:2296`: it is labelled "real gas", but it is an ideal gas with temperature-dependent
  cp. Real-gas behaviour (compressibility, departure functions) is not modelled anywhere.
- `requirements-prod.txt`: Cantera is not installed on the live site, so the option always falls back to
  constant cp and shows two identical columns. The note says so, but the feature does nothing in production.
- Turbojet variant only.
**Status: wording fixed in this change; superseded by the Level 1 cycle, which needs no Cantera.**

**A3. The constant-cp combustor mixes two specific heats on absolute temperatures.** Rank 3. Significance medium,
severity medium, complexity S once A1 exists. `combustor.py:33-41`:
f = (cp_gas Tt4 - cp_air Tt3) / (eta_b LHV - cp_gas Tt4). This is the textbook Level 0 form, but writing
cp_gas Tt4 - cp_air Tt3 as an enthalpy difference assumes both gases share a 0 K datum with constant cp. That is
not true, and the fuel's own enthalpy is not in the balance. Against the Level 1 sensible-enthalpy balance the
Level 0 fuel-air ratio is 1.0 to 5.6 % high at the two measured points (PHYSICS_GAPS.md). **Status: Level 1 uses a
sensible-enthalpy balance with the fuel at 298.15 K.**

**A4. The equilibrium combustor applies combustion efficiency to temperature, not to heat release.** Rank 9.
Significance low to medium, severity low, complexity S. `combustor_equilibrium.py`:
T = T3 + eta_b (T_ad - T3). This is a different definition of eta_b from the constant-cp combustor's (eta_b on
LHV), so the two fidelity paths are not comparing like with like.

**A5. Station states carry temperature and pressure only.** Rank 4. Significance high for the roadmap, severity
medium, complexity M. `types.py:16-32`: no enthalpy, entropy, composition, cp, gamma or R per station. Without
them there is no consistent second-law analysis (exergy), no species conservation check, and no way to
propagate a property model through the cycle. **Status: the Level 1 station state carries all of them.**

### B. Numerical integrity

**B1. Design-point cycles report no conservation residuals.** Rank 5. Significance high, severity medium,
complexity S to M. Mass, energy and shaft-power balances are satisfied by construction in the station march,
but nothing checks or reports them. The brief's acceptance criterion 2 requires them. **Status: the Level 1
cycle reports normalised mass, energy and shaft residuals and fails when they exceed tolerance.**

**B2. The off-design "mass continuity residual" is identically zero by construction.** Rank 6. Significance
medium, severity medium (it reads as an independent check and is not one), complexity S to restate, L to
replace. `off_design.py:230-240` admits this in a comment. Nozzle continuity cannot fail while pi_t and tau_t
are held constant. The real limitation is that off-design is not a coupled map-matching problem (no compressor
flow-speed-pressure-ratio balance on a map, no turbine flow capacity on a map). Roadmap phase 2.

**B3. Undefined quantities are reported as zero.** Rank 7. Significance medium, severity medium, complexity S.
`performance.py:79-93`: at a static condition propulsive and overall efficiency are returned as 0.0 "by
definition". They are undefined (zero over zero), not zero. The brief requires missing values to be shown as
unavailable.

**B4. A turbine efficiency is silently clamped.** Rank 10. Significance low, severity low, complexity S.
`map_matching.py:107`: eta_t = min(max(eta_t, 0.5), 0.999) when the synthetic turbine map is built. No warning
is raised.

**B5. Transient steady-state samples that fail are dropped silently.** Rank 11. Significance low, severity low,
complexity S. `transient.py:151`, `turbofan_transient.py:129`: a failed off-design point is skipped and the
interpolation grid closes over the gap without telling anyone.

**B6. The transient model is a first-order lag, not rotor dynamics.** Rank 8. Significance medium, severity
low (it is described as reduced-order in code), complexity L. `transient.py:220-226`:
dn/dt = (n_target² - n²) / tau0, with thrust read off the steady-state line at the current speed. There is no
rotor inertia, no torque balance and no gas-path volume. The UI should say "quasi-steady, illustrative".

**B7. Solver outputs carry no diagnostics block.** Rank 12. Significance medium, severity low, complexity M. No
solver version, fidelity level, execution time, tolerance or iteration count travels with a design-point
result.

### C. Frontend and API consistency

**C1. Out-of-order responses can overwrite a newer result.** Rank 13. Severity medium, complexity S.
`app.js:2186, 2240`: `runSimulation` and `runAdvancedSimulation` await `postJson` with no request token or
cancellation. If a second run (or an engine switch) happens while the first is in flight, whichever response
lands last wins. Switching engine clears `lastResult` (`app.js:2223`), but a late response from the previous
engine then repopulates it with the wrong architecture. **Status: fixed in this change (request generation
counter).**

**C2. The validation module's docstring contradicts its code.** Rank 14. Severity low, complexity S.
`engine_core/validation.py:24-27` says "one fixed turbine temperature", but `turbine_inlet_temperature_for`
(`:95`) ties it to pressure ratio (1000 + 16 OPR). The function's own docstring is correct. **Status: fixed.**

**C3. The Rust/WASM core is not connected to the live site.** Recorded in `docs/review/ARCHITECTURE.md` §6. Not a
defect; any future client-side solve must be justified by a benchmark.

### D. Validation and credibility

**D1. The 26-engine comparison is honest but narrow.** It validates sea-level-static TSFC only, with one fixed
assumption set (good). It says nothing about internal temperatures, maps, transients, cooling flows or flight
performance, and the UI should say so beside the figure. The +19 % one-sided bias is largely attributable to
assumed turbine temperature, efficiencies and the constant-cp model; A1 will show how much of it the property
model accounts for. Nothing may be tuned to close it.

**D2. Emissions are calibrated, not validated.** `emissions.py`: phi_primary is tuned so EINOx lands in the
ICAO band. A comparison against those same bands is calibration and must be shown as such.

**D3. ThrustLab CFD and plume are verified against ThrustLab's own 1D model only.** They are independent solvers
(Euler, PIC) checked against an independent model, which is the right direction. They have no comparison with
measured flow fields, and the pages say so.

## Not found

- No unit-conversion errors in TSFC (kg/(N s) to kg/(kN h), x 3.6e6), BSFC (kg/(s W) to g/kWh, x 3.6e9) or the
  US-unit factor (0.009807 lb/(lbf h) per kg/(kN h)).
- Map look-ups outside the grid set `converged = false` and add a warning (`map_matching.py:241-252`) rather than
  reporting a clamped point as matched. That is the behaviour the brief asks for.
- Input bounds are enforced by Pydantic before any physics runs.


## T. ThrustLab

Inspected: `app/engine_core/rocket/*.py`, `scripts/build_rocket_tables.py`, `app/schemas_rocket.py`,
`app/static/thrust/*.js`, `THRUSTLAB_PLAN.md`. The direction in THRUSTLAB_PLAN.md is kept: chemistry offline in
tables, solvers online, every figure from a solver, real engines as the validation gallery.

### What is physics and what is assumption

| Module | Classification | Basis |
|---|---|---|
| `thermo.py` + `liquid_tables.json.gz` | Physical model, tabulated | Cantera HP equilibrium chamber; isentropic expansion in shifting equilibrium **and now frozen composition**, 7 pairs x O/F x 7 Pc, bilinear interpolation (O/F, ln Pc) |
| `liquid.py` | Physical model with typical efficiencies | Throat from the mass-flux maximum, area ratio from continuity, c* and Cf; eta_c* defaults per propellant pair are typical values, not per engine |
| `cycles.py` | Physical model with representative gas data | Turbopump shaft power balance per cycle; turbine gas cp and gamma are representative values per propellant and side |
| `solid.py` | Physical model, published propellant data, constant gamma | Saint-Robert burn law, exact grain geometry (distance transform for stars), quasi-steady Pc, ideal Cf at a two-phase effective gamma |
| `hybrid.py` | Empirical regression, physical chemistry | Marxman-form r = a G^n with representative a, n; c* and Cf from the liquid tables |
| `electric.py` | Physical relations, typical efficiencies | Electrostatic acceleration; one efficiency set per thruster type |
| `cfd.js` | Physical model, verified against the 1D solver only | 2D axisymmetric Euler (MUSCL/HLLC/RK2), single effective gamma |
| `plume.js` | Physical model, partly calibrated | Hybrid PIC; Hall beam starting angle set so SPT-100 reproduces its ~45 deg divergence |

### Findings

**T1. The frozen/shifting chemistry bracket is wider than the reported validation agreement.** Rank 1 for ThrustLab.
Significance high, severity high (credibility), complexity M. Validation: none needed for the statement, which is
a measurement. Ideal vacuum Isp at each gallery engine's own conditions, from direct Cantera solves:

| Engine | Shifting | Frozen | Frozen vs shifting | Published |
|---|---|---|---|---|
| RS-25 | 462.8 | 445.4 | -3.8 % | 452.3 |
| RD-180 | 358.5 | 336.4 | -6.1 % | 338.0 |
| Raptor 2 | 367.9 | 346.1 | -5.9 % | 347.0 |
| RL10B-2 | 481.4 | 452.8 | -5.9 % | 465.5 |
| Merlin 1D | 336.6 | 321.4 | -4.5 % | 311.0 |
| F-1 | 334.4 | 319.9 | -4.3 % | 304.0 |
| Vulcain 2 | 459.1 | 438.6 | -4.5 % | 431.0 |

(ideal: no c* efficiency, no divergence loss, no cycle). The console reported "all seven within 3 %" using shifting
equilibrium with typical eta_c* defaults. That agreement is real but conditional: the chemistry assumption alone moves
the answer by more than the error. Real nozzles lie between the two limits (finite-rate recombination).
**Status: frozen expansion added to the tables, runtime and console ("Chemistry range" column and metric); the
validation section now says this in words.** Next: a finite-rate (Bray sudden-freezing) estimate, Level 2.

**T2. The hybrid solver clamped O/F to the table edge and still returned a normal result.** Rank 2. Severity high
(brief rule), complexity S. `hybrid.py:92`: when O/F left the tables, performance was evaluated at the edge with
only a warning. **Status: fixed. The result now carries `valid: false` and the time spent outside the tables, and
the console shows "Outside model range".**

**T3. The hybrid chamber-pressure iteration had no convergence check.** Rank 3. Severity medium, complexity S.
`hybrid.py:94`: five fixed-point passes, then on regardless. **Status: fixed. Up to 60 passes to a 1e-7 relative
tolerance; raises if not converged.**

**T4. Solid motors had no separation check, and negative thrust was clamped to zero.** Rank 4. Severity medium,
complexity S. `solid.py:226`. **Status: fixed. A Summerfield warning is raised when it applies, and it says that
negative attached-flow thrust is shown as zero.**

**T5. Calibrated figures sit beside predicted ones in validation tables.** Rank 5. Severity medium, complexity S.
RSRM burn time and peak pressure were fitted (stated in `gallery.py`). The Hall plume divergence was set to match
SPT-100. Ion efficiencies sit close to NSTAR's and NEXT's own. None of these can count as validation. The code
comments say so; VALIDATION_PLAN.md now separates them.

**T6. Table interpolation and the pressure-ratio grid were never verified.** Rank 6. Complexity S. **Status:
done. Interpolation against direct Cantera at each engine's off-grid O/F and Pc: <= 0.10 % on c* and Isp. 28-point
grid against 170 points: <= 0.08 % on Isp.** Both are far below T1. Tests in `tests/test_rocket_verification.py`.

**T7. Turbine gas properties and eta_c* defaults are representative values without a traceable table.** Rank 7.
Complexity M (finding and reading the sources). Until then they are labelled as typical values, and the uncertainty
analysis (roadmap) must vary them.

**T8. Solid ballistics are Level 0: constant gamma, no erosive burning, no ignition transient or tail-off
dynamics, quasi-steady Pc.** Rank 8. Complexity M to L.

**T9. ThrustLab CFD has no grid-convergence study.** Rank 9. Complexity M. It is checked against the 1D model at
one grid only.

**T10. No regenerative cooling or wall heat flux model.** Rank 10 (the domain equivalent of PropulsionLab's
turbine cooling and PistonLab's wall heat transfer). Complexity L. The 3D model draws cooling channels; no number
behind them is computed yet.

**T11. Hero copy is stale:** "A liquid rocket engine solver", while the console also does solid, hybrid and
electric. Complexity S. **Status: fixed (hero, hero stat label "Liquid engines checked", footer). The page stays
noindex and marked in development until phase 6.**

### Not found in ThrustLab

- Electric thruster relations match their stated equations; `mission()` is the ideal rocket equation and says so.
- Out-of-range O/F, Pc and area ratio in the liquid solver already raise (`thermo._bracket`) rather than
  extrapolating.
- Separation in the liquid solver is flagged and shown in the console.
