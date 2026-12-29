# Physics gaps

Covers all three divisions. Each has the same fidelity ladder, so that "Level 1" means a comparable step in every
lab, not a label that suits whichever lab is being worked on.

## Fidelity ladder

| Level | PropulsionLab (gas turbines) | ThrustLab (rockets) | PistonLab (reciprocating) |
|---|---|---|---|
| 0 | Constant cp, two gases (current default) | Ideal-gas, constant gamma nozzle relations (current for solids) | Air-standard Otto/Diesel |
| 1 | Variable-property ideal gas, frozen complete-combustion products (**turbojet and separate-flow turbofan done**) | Tabulated equilibrium chamber; frozen **and** shifting expansion as bounds (**liquids and hybrids done**) | Crank-angle first-law march, Wiebe heat release, variable properties, two zones, lean burned gas with excess air (**current**) |
| 2 | Equilibrium products from offline tables | Finite-rate estimate (sudden-freezing point), boundary-layer and divergence losses computed rather than assumed | Equilibrium (dissociating) burned zone from tables; cited ignition-delay knock integral |
| 3 | Component maps from user data with provenance, cooled turbines | Axisymmetric method of characteristics / Euler with real-gas exit, regenerative cooling heat flux | Quasi-dimensional with in-cylinder flow and knock chemistry |

PistonLab sits at Level 1: variable properties and two-zone combustion, on by default. (`cycle.py`'s old "single
zone, constant specific heats" docstring was stale and has been corrected; ENGINEERING_AUDIT P.)

## PropulsionLab

What the solvers do not model, ranked by how much it changes the answers a user is shown. "Effect" is measured where
a measurement exists in this repository; otherwise it says "not quantified" and names the check that would quantify it.
No literature magnitudes are quoted that have not been checked against a source.

| # | Gap | Where | Effect on reported results | Measured? | Fix (fidelity level) |
|---|---|---|---|---|---|
| 1 | Constant cp, two gases | all gas-turbine cycles | Turbojet TSFC 4 to 7 % high, thrust 1.4 to 3.1 % low against Level 1 at the two test points below | yes, `compare_levels` | Level 1 kernel (done for the turbojet and separate-flow turbofan design points, with bleed and cooling air, on shared components `thermo/components_l1.py`) |
| 2 | Combustor balance on mixed cp, no fuel enthalpy | `combustor.py` | Fuel-air ratio 1.0 to 5.6 % high against the Level 1 sensible-enthalpy balance at the same points | yes | Level 1 (done for the turbojet) |
| 3 | "Real gas" option changes no performance figure | `turbojet.py:265`, `real_gas.py` | Users can read it as a fidelity upgrade; it is a temperature comparison only | n/a (wording) | Wording fixed; replace with Level 1 in the UI |
| 4 | No dissociation or equilibrium products | all except the optional Cantera combustor | Quantified 2026-12-21 (`scripts/study_combustor_dissociation.py`, `docs/platform/data/combustor_dissociation.json`): with nitrogen inert, the fuel-air ratio to reach Tt4 rises by under 0.15 % up to 1800 K, 0.3 to 0.45 % at 2000 K, 1.2 to 2.2 % at 2300 K (10 to 45 bar; more at low pressure). Allowing equilibrium NO roughly doubles these, an upper bound a real combustor does not reach | yes (study) | Level 2 only worth it for afterburners and stoichiometric combustors; note the existing Cantera combustor option allows equilibrium NO, so it reads high by the same margin |
| 5 | Turbofan, turboprop, ramjet, scramjet still constant cp | `turbofan.py` etc. | Expected same sign as gap 1; size unknown until run | no | Level 1 port, turbofan first (it is what the 26-engine validation uses); ramjet Level 1 done 2026-12-21 (`thermo/ramjet_l1.py`, POST /simulate/ramjet/fidelity-compare): thrust 1.4 to 6.3 % above Level 0 from Mach 1.5 to 4, residuals below 1e-13; convergent nozzle only. Turboprop Level 1 done 2026-12-21 (`thermo/turboprop_l1.py`, POST /simulate/turboprop/fidelity-compare): shaft power 0.6 to 6.5 % above Level 0, fuel-air ratio 5 to 9 % below, residuals below 1e-12. Scramjet still Level 0 |
| 6 | Off-design is not map matching | `off_design.py` | Constant turbine ratios hold only with choked turbine and nozzle; part-power and windmill points are outside the model | partially (model refuses unchoked nozzle) | Turbojet solver done 2026-12-18 (`turbojet_matching.py`, `POST /simulate/turbojet/map-match-full`): shaft speed and both map positions solved together, explicit failure. It exposed that the old synthetic maps folded the operating line (Tt4 minimum about 98 % of design); a flat-efficiency control traced the cause to the narrow efficiency islands, and the generators were redesigned with wider islands (stated as illustrative). The console's turbojet running line now comes from this solver (72 % to about 103 % of design Tt4 on the default deck; surge line below, overspeed above, both reported). Two-spool turbofan matching done the same day (`turbofan_matching.py`): seven unknowns including the bypass ratio, which now follows the match (5.0 at design to about 6.5 at 85 % Tt4); the default turbofan matches from about 81 % to about 104 % of design Tt4, stopping below at a turning point and above at fan overspeed. Stops are classified (map edge, turning point by Jacobian conditioning, or unexplained). Bleed and cooling decks keep the older matchers |
| 7 | Synthetic maps | `compressor_maps.py`, `turbine_maps.py` | Surge margin and efficiency islands are illustrative shapes, not any engine's | n/a | Label as synthetic everywhere (already in code); user-supplied maps with provenance |
| 8 | Transients are a first-order lag | `transient.py` | Spool acceleration time is set by an assumed time constant, not inertia and excess torque | n/a | Rotor dynamics: I dω/dt = (τ_t - τ_c)/ω with map-based torques |
| 9 | No cooling-air cost model at Level 1 | `cycle_l1.py` refuses it | Level 1 cannot yet run cooled engines | n/a | Done in P2-2 (commit e71d254): bleed and cooling with exact mixing at Level 1 (`components_l1.secondary_air`, tests/test_l1_secondary_air.py), used by the turbojet, turbofan and turboprop; register corrected 2026-12-21 |
| 10 | Station states hold T and p only | `types.py` | No exergy, no species check, no property propagation in Level 0 | n/a | Level 1 station state (done) |
| 11 | No Reynolds-number or tip-clearance effects | component efficiencies | Altitude performance at fixed efficiency | not quantified | Map scaling, Level 2+ |
| 12 | Emissions calibrated to the quantity they are compared with | `emissions.py` | The EINOx band agreement cannot count as validation | n/a | Separate calibration and validation sets |
| 12a | The emissions network mixes perfectly, so its CO is about 25 times low at take-off and further off at idle | `emissions.py` | CO is shown as an ideal-mixing value only | measured: `docs/platform/data/co_databank.json` | An unmixedness or quench model, set on engines held out from the test |
| 12b | The network adds 4 ms of residence for any dilution air, however little, and none without it, so EINOx jumps about threefold where the overall mixture reaches the primary zone's (fuel-air ratio 0.043) | `emissions.py` `_reactor_network` | Only near-stoichiometric combustors | seen while building the table | Keep the residence time in both branches |
| 13 | Scramjet inlet recovery from kinetic-energy efficiency may be wrong (suspected 2026-12-21, not yet confirmed from a read source) | `scramjet.py` `_inlet_compression` | Level 0 uses pi = [1 - (1 - eta_KE)(1 - 1/theta)]^(g/(g-1)), theta = Tt0/T0. If eta_KE is the kinetic energy reached by isentropic re-expansion to freestream pressure over the freestream kinetic energy (the usual definition, seen so far only in search snippets), constant cp gives pi = [1/(theta - eta_KE (theta - 1))]^(g/(g-1)): at Mach 5, eta_KE 0.94 that is 0.40 against Level 0's 0.84, so Level 0 thrust would be high | no | Read the definition in a source (Heiser and Pratt, or a readable NASA/NATO inlet report), then fix Level 0 and port the scramjet to Level 1 on the exact definition (h(Tt0) - h(Tx) = eta_KE V0^2/2). Scramjet Level 1 is held until then |

## The two measured points (gap 1 and 2)

From `compare_levels(TurbojetCycleInputs(...))`, both with every residual below 1e-13:

| Case | Quantity | Level 0 | Level 1 | Difference |
|---|---|---|---|---|
| Default (10 km, M 0.8, PR 12, Tt4 1400 K) | TSFC, kg/(kN h) | 128.45 | 119.58 | -6.9 % |
| | Thrust, kN | 36.04 | 36.55 | +1.4 % |
| | Tt3, K | 554.3 | 550.5 | -3.8 K |
| | Tt5, K | 1139.8 | 1157.1 | +17.3 K |
| Sea-level static, PR 30, Tt4 1700 K | TSFC, kg/(kN h) | 100.01 | 95.99 | -4.0 % |
| | Thrust, kN | 49.33 | 50.86 | +3.1 % |
| | Tt3, K | 838.5 | 813.4 | -25.1 K |
| | Tt5, K | 1227.6 | 1274.6 | +47.0 K |

The sign of every difference follows from the property data: cp of air rises with temperature, so a given
compressor work produces less temperature rise. The hot products' cp is above the constant 1150 J/(kg K) Level 0 uses,
so the turbine drops less temperature for the same work and leaves more enthalpy for the nozzle.

These are differences between two models, not errors against an engine. They indicate (do not prove) that part of the
+19 % TSFC bias in the 26-engine comparison comes from the property model; that can be tested only once the turbofan
runs at Level 1 (roadmap item P2-1).

## ThrustLab

| # | Gap | Where | Effect on reported results | Measured? | Fix (level) |
|---|---|---|---|---|---|
| R1 | Real nozzle chemistry lies between frozen and shifting; only shifting was shown | `liquid.py` | Ideal vacuum Isp moves 3.8 to 6.1 % across the gallery (ENGINEERING_AUDIT T1) | yes | Both limits now shown (Level 1); finite-rate estimate done 2026-12-21 for the gallery engines only (phi 0.97 to 0.99 at high chamber pressure, about 0.9 for RL10B-2); custom operating points still show the bounds alone |
| R2 | c* efficiency and divergence are assumed, not computed | `liquid.py` ETA_CSTAR, bell 0.985 | Isp scales directly with eta_c*: one point of efficiency is one point of Isp | by construction | UQ over eta_c*; Level 2 loss models with cited correlations |
| R3 | Turbine gas properties representative | `cycles.py` | Gas-generator flow and the closed-cycle Pc ceilings depend on them | not quantified; check: sensitivity of GG flow to turbine cp and gamma | Partly closed 2026-12-18: oxygen-rich (all pairs) and hydrogen-rich LOX/LH2 gas now from equilibrium (`data/turbine_gas.json`), mixture ratio following the temperature. Measured effect on the gallery: RD-180 turbine PR 2.455 to 2.235, Vulcain 2 GG fraction 2.36 % to 2.45 %, Isp_vac 442.43 to 442.15 s; others under 0.02 in PR. Fuel-rich RP-1, methane and hydrazine stay representative and are labelled in results: equilibrium predicts methane and carbon (RP-1), decomposition past the target (hydrazines) or methanation (methane), none of which matches kinetically frozen hardware |
| R4 | Solids at constant gamma, no erosive burning, quasi-steady | `solid.py` | Start and tail-off instantaneous; high-Kn motors with narrow ports under-predict early pressure | not quantified | Chamber filling ODE done 2026-12-21 (`solid_transient.py`): ignition rise, gas-density correction to the plateau (0.5 to 1.4 % lower peak pressure on the presets), isothermal blowdown; impulse within 0.4 % of quasi-steady. Erosive burning: a check, not a model, done the same day: aft-port core mass flux against Rogers' (2005) design criteria, read from the article; the presets flag (RSRM and 54 mm APCP erosive within the recommended maximum, 38 mm KNSU beyond it). Burn-rate augmentation still open: no read source gives a rate law with constants |
| R5 | No two-phase flow losses computed for aluminised solids | `solid.py` eta_cf | Folded into an assumed nozzle efficiency | n/a | Particle-lag loss estimate at Level 2 |
| R6 | Hybrid regression constants representative; no scale effects | `hybrid.py` | Regression rate error propagates to O/F shift and Isp | not quantified | UQ over a and n; validation against a published firing with its source |
| R7 | No regenerative cooling or wall heat flux | none | Coolant temperature rise and expander power ceiling are not computed from heat transfer | n/a | Bartz-type convective coefficient along the nozzle, coolant energy balance (Level 3) |
| R8 | No combustion stability, no transients | none | Start-up shown only in the Euler CFD (inviscid) | n/a | Out of scope for now; stated |
| R9 | Electric: one efficiency set per type, plume divergence calibrated | `electric.py`, `plume.js` | NSTAR/NEXT agreement partly a fit; SPT-100 divergence a fit | yes (stated) | Separate calibration and validation thrusters |
| R10 | Euler CFD inviscid, one effective gamma, single grid | `cfd.js` | No boundary layer or separation physics beyond what inviscid flow shows | partially | Grid-convergence study (V-NUM-1); limitation stated |

## PistonLab

| # | Gap | Where | Effect on reported results | Measured? | Fix (level) |
|---|---|---|---|---|---|
| E1 | No dissociation (frozen composition) | `thermo.py` | Burned-zone temperatures read high (about 3070 to 3100 K on the petrol presets); pressure and work less affected | yes (2026-12-21): stoichiometric gasoline default deck, burned-zone peak 3061 K frozen to 2808 K at equilibrium, peak pressure 63.0 to 59.3 bar, thermal efficiency 0.405 to 0.396, exhaust 1645 to 1684 K; at phi 0.8 the burned zone moves only 88 K | Level 2 done 2026-12-21 as an opt-in (`piston/dissociation.py`, table from `scripts/build_piston_dissociation.py`); lean and stoichiometric only (rich refused, E2). The table is for the gasoline products the frozen model already uses for every fuel |
| E2 | Rich mixtures use stoichiometric products | `cycle.py` | No CO or H2 in the burned gas at phi > 1. Until 2026-12-21 every kilogram of fuel also released its full LHV however little oxygen there was, so rich charges released energy the charge could not supply | no | Partly fixed 2026-12-21: heat release is oxygen-limited (only the stoichiometric share burns; the excess is paid for in fuel flow and BSFC), with a rich-mixture notice. Still open: CO/H2 products (equilibrium mode refuses rich charges; gri30 has no species for the excess fuel's frozen reference) |
| E3 | Knock threshold is a rule of thumb | `limits.py` | Knock flags are trends, not predictions | n/a | Livengood-Wu integral of a cited ignition-delay correlation |
| E4 | Wiebe constants typical, not fitted to any engine | `wiebe.py` | Burn rate drives peak pressure and efficiency directly | not quantified | UQ over a, m and duration; fit to cited pressure traces when VAL-4 has data |
| E5 | Friction coefficients tuned to a band | `friction.py` | Brake figures depend on them; 1.2 to 1.5 bar FMEP on the presets | n/a | UQ; cited coefficients |
| E6 | Residual gas has air's properties | `cycle.py` | Small; residual fractions are a few per cent unthrottled | no | Done in Phase 1 (P1-3, commit 870b958): the unburned zone carries the residual as burned gas (`residual_share` in `cycle.py`, test_piston_audit P7); register corrected 2026-12-21 |
| E7 | No soot or NOx | none | Diesel smoke limit is a phi threshold | n/a | Out of scope until a cited model is chosen |
| E8 | Quasi-steady breathing (Taylor Mach index) | `valvetrain.py` | No wave tuning, so no torque-curve shape from intake or exhaust dynamics | n/a | 1D gas dynamics is out of scope; stated |
| E9 | No comparison with any measured engine | none | All absolute figures are unvalidated | n/a | VAL-4 |
