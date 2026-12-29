# Engineering audit: PropulsionLab, PistonLab, ThrustLab

Scope: all three DAS LABS divisions, with equal priority. PropulsionLab (gas turbines and ramjets), PistonLab
(reciprocating engines), ThrustLab (rocket and spacecraft propulsion: liquid, solid, hybrid, electric).

| Division | Audit status |
|---|---|
| PropulsionLab | Done (sections A to D below) |
| ThrustLab | Done (section T below), 2026-12-17 |
| PistonLab | Done (section P below), 2026-12-17 |

Physics and numerical audit, 2026-12-17, against commit `9625215` (PropulsionLab) and `7dd78ad` (ThrustLab). It complements `docs/AUDIT.md` (2026-10-02),
which covered performance, accessibility and deployment and deliberately left the physics out of scope.

Every finding cites the code it rests on. Findings are ranked by scientific significance first, then severity.
Complexity is S (hours), M (days), L (weeks). "Validation" says what evidence a fix needs before release.

## Baseline (measured)

| Quantity | Value | How measured |
|---|---|---|
| Test suite | 938 passing | `.venv/Scripts/python -m pytest -q` |
| 26-engine TSFC library, mean signed error | +19.2 % (95 % bootstrap interval +16.9 to +21.3) at Mach 0.05; +13.0 % (+10.9 to +15.0) at the certified static condition since 2026-12-28 | `engine_core.validation.summarise(run_all())` |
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
| `emissions.py` | Calibrated physical model | Two-zone Cantera reactor network; primary-zone equivalence ratio tuned to the ICAO EINOx band; read from a table without Cantera (2026-12-29) |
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

**D2a. CO is not an engine estimate (found 2026-12-29).** Without Cantera the hosted site used an unsourced P3-T3
formula for CO, 37 g/kg for the default turbojet where the network gives 0.06 to 0.08. Against the databank's 26
library engines at take-off (measured median 0.49 g/kg) the formula gave 10.4 and the network 0.02, and the network
rises with T3 where the engines fall. The formula is removed, both machines now give the network's value, and it is
labelled as ideal mixing. Data and comparison: `docs/platform/data/co_databank.json`.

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
| `cycles.py` | Physical model with representative gas data | Turbopump shaft power balance per cycle; turbine gas cp and gamma are representative values per propellant and side (oxygen-rich and LOX/LH2 hydrogen-rich gas from equilibrium since P2-4; each turbine result now carries `gas_source`) |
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


## P. PistonLab

Inspected: `app/engine_core/piston/*.py` (cycle, thermo, heat_transfer, friction, fuel, limits, aspiration,
valvetrain, layout, wiebe, geometry), `app/schemas_piston.py`, `app/static/piston/piston.js` and `index.html`,
`PISTONLAB_PLAN.md`. Every figure below was measured on the console's four presets unless stated.

### The contradiction, settled

`cycle.py`'s module docstring said "single zone" and "constant specific heats". That was stale: PISTONLAB_PLAN.md
(2026-07-26) and the code agree that variable specific heats (`thermo.py`, polynomial fits to Cantera GRI-Mech 3.0)
and two-zone combustion were added later, and the API turns both on by default. **Status: docstring corrected.**
PistonLab therefore sits at Level 1 on the shared ladder (PHYSICS_GAPS.md).

### What is physics and what is assumption

| Module | Classification | Basis |
|---|---|---|
| `cycle.py` | Physical model | Crank-angle first-law march of internal energy, midpoint rule; two-zone split at a shared pressure |
| `thermo.py` | Physical model, fitted data | cp(T) polynomials for air and stoichiometric C8H16 products, fitted to Cantera; frozen composition |
| `wiebe.py` | Empirical | Wiebe burn law; a and m are typical values |
| `heat_transfer.py` | Empirical correlation | Woschni, constants as stated in the module |
| `friction.py` | Empirical correlation, tuned | Chen-Flynn form; coefficients "tuned to a passenger-car SI band", stated as model parameters |
| `fuel.py` | Reference data | Surrogate formulae, LHV and density as reference values (not individually cited) |
| `limits.py` | **Heuristic** | Knock threshold: 1050 K at RON 95, 6 K per RON, 35 K per e-fold of peak pressure, with no source; smoke and lean limits are phi thresholds |
| `aspiration.py` | Physical model | Turbo shaft-power balance, supercharger drive power |
| `valvetrain.py` | Reduced-order correlation | Taylor inlet Mach index for breathing; residual gas from clearance volume and overlap |
| `layout.py` | Exact kinematics | Firing intervals and reciprocating balance from crank geometry |

### Findings

**P1. With two zones on (the default), the work and the drawn loop used different pressures.** Rank 1. Significance
high, severity high, complexity S. The march integrated work with the bulk single-zone pressure; the trace, the
p-V loop and the reported peak pressure came from the two-zone split, which is 3.5 to 4.4 % lower at peak because
u(T) is nonlinear. The loop enclosed 1.0 to 1.7 % less work than the reported indicated work, at any step size
(0.5 and 0.1 deg give the same gap), so it was a model inconsistency, not discretisation. Constant-cp and
single-zone runs closed to 0.001 %. **Status: fixed. The predictor now uses the two-zone pressure, so dU, the work
tally and the trace share one pressure. Loop and work agree to 0.001 % on all four presets.**

**P2. Burned gas was always stoichiometric gasoline products, whatever the fuel and mixture.** Rank 2.
Significance high for diesel, complexity S. Against independent NASA-7 data (`thermo/properties.py`, C12H23
surrogate), burned-gas cp was 4.1 to 5.0 % too high at the diesel preset's phi 0.65, and 6.8 to 8.3 % at phi 0.4.
**Status: fixed for lean mixtures. Burned gas is products plus excess air, products' mass share
phi(1 + f_st)/(1 + phi f_st). Now within 1.5 % of the NASA data at phi 0.65 (test). Rich mixtures keep the
stoichiometric fit and are a stated limitation (no CO or H2).**

**P3. Temperatures beyond the property fit were held at 3500 K and returned as if solved.** Rank 3. Severity high
(brief rule), complexity S. The inversions clamped their iterates to 250 to 3500 K and returned the bound after
running out of iterations; the two-zone burned temperature was clamped the same way; and the zone split returned
after 12 secant passes whether or not it had closed. **Status: fixed. Inversions return a bound only when the root
lies outside the fit (the caller flags it), and raise otherwise. The zone split reports convergence and residual.
A point that reaches the fit's edge carries `property_range_exceeded` and a "model range" warning, and a split that
does not close carries a "solver" warning.** The audit also found that the turbo petrol preset touched 3500 K for
two steps at flame ignition (0.1 to 0.25 % burned), where the burned volume is the difference of two near-equal
volumes and its temperature is ill-conditioned while the pressure still closes to 1e-8. The first 1 % of the burn
is now left out of the peak burned temperature and the range check (`KERNEL_FRACTION`); documented in code.

**P4. The residual-gas state was not converged.** Rank 4. Severity low for performance, medium for honesty,
complexity S. The docstring said two passes were "exact". They were not: on a throttled cam engine the residual
fraction came out 8.14 % against a fixed point of 8.35 % (IMEP within 0.06 %). **Status: fixed. Iterates to
0.05 K on exhaust temperature (3 to 4 passes; contraction about 15 per pass), reports `residual_iterations`,
raises if it does not settle.**

**P5. The knock threshold has no source.** Rank 5. Severity medium (the console leans on knock flags), complexity
M. The end-gas temperature is computed properly, but the autoignition temperature it is compared with is a rule of
thumb. **Status: methodology note now says so ("an illustrative rule of thumb, not a calibrated knock model").**
Fix: an ignition-delay correlation with a cited source, integrated over the end-gas history (Livengood-Wu form).

**P6. PistonLab has never been compared with a measured engine.** Rank 6. Significance high, complexity M. The four
presets are generic, not real engines. No BSFC, power or pressure figure has been checked against data. **Status:
methodology note now says so.** VAL-4 needs published dyno or indicated data with a citable source. Until then,
calibrated-looking numbers (for example 24.7 bar BMEP and 39 % brake efficiency on the turbo petrol preset) are
model outputs only.

**P7. Residual gas is given air's properties.** Rank 7. Severity low, complexity S. The residual is mixed in as
mass and temperature, but the property blend starts at burned fraction zero, so its CO2 and H2O are treated as air.

**P8. The sweep returns BSFC -1 where BSFC is undefined** (zero or negative brake power) rather than null. Rank 8.
Severity low, complexity S. `schemas_piston.py:476`.

**P9. Two-zone combustion is applied to diesel as well as petrol.** Rank 9. A burned/unburned split is used in CI
models too, but the end gas has no knock meaning in a diesel. The diesel smoke limit is a phi threshold, not a soot
model. Stated limitation.

**P10. The energy residual closes by construction.** As in PropulsionLab B1, `energy_residual_J` cannot fail. The
independent checks are the motored-cycle return to start (existing tests), the loop-against-work check (P1, new)
and the convergence ladder (`run_piston_convergence`, existing).

### Not found in PistonLab

- The constant-cp path closes energy to about 1e-12 J and its loop agrees with its work to 0.001 %.
- Unit conversions for BSFC (x 3.6e9 from kg/J to g/kWh) and MEP are correct.
- Input validation raises on non-physical inputs; operating limits are flagged, not fatal, as documented.
- Solve time is unchanged by the fixes: 63 to 68 ms per two-zone point.

### Old against new, console presets (two zones, variable cp)

| Preset | IMEP | Peak p | Indicated eff. | Brake eff. | BSFC |
|---|---|---|---|---|---|
| NA petrol I4 | -0.68 % | +0.23 % | 0.4189 to 0.4160 | 0.3818 to 0.3790 | 222.7 to 224.3 g/kWh |
| Turbo petrol | -0.66 % | +0.22 % | 0.4071 to 0.4044 | 0.3939 to 0.3913 | 215.8 to 217.3 |
| Car diesel | +1.70 % | +2.05 % | 0.4605 to 0.4683 | 0.4411 to 0.4488 | 195.9 to 192.5 |
| E85 turbo | -0.69 % | +0.24 % | 0.4286 to 0.4257 | 0.4163 to 0.4133 | 331.5 to 333.9 |

Petrol moves through P1 (work now on the lower two-zone pressure). Diesel moves mostly through P2 (lean burned
gas has lower cp, so it runs hotter and does more work).
