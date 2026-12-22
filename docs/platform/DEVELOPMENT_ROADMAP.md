# Development roadmap

The master plan for all three DAS LABS divisions, in dependency order. PropulsionLab, PistonLab and ThrustLab have
equal priority. Each phase has an item for each division, and a phase closes only when all three are done. Sizes:
S hours, M days, L weeks. Nothing is shown to users as complete until its verification items pass and its limitations
are written beside it. Existing working capabilities are kept.

## Done

| Date | Division | Item | Evidence |
|---|---|---|---|
| 2026-12-17 | all | Audit, physics gaps, architecture, V&V plan, this roadmap (`docs/platform/`) | n/a |
| 2026-12-17 | PropulsionLab | Level 1 property library (NASA-7, McBride, Gordon and Reno 1993) and Level 1 turbojet with conservation residuals and diagnostics; `POST /simulate/turbojet/fidelity-compare` | V-P-1..4, V-L1-1..5 |
| 2026-12-17 | PropulsionLab | "Real-gas" toggle relabelled honestly; stale cycle responses discarded; validation docstring corrected | n/a |
| 2026-12-17 | ThrustLab | Frozen-composition expansion added to the chemistry tables and runtime; console shows the frozen-to-shifting range per engine and in the validation table | V-R-3, V-R-4 |
| 2026-12-17 | ThrustLab | Table interpolation and expansion-grid error measured against direct Cantera (<= 0.10 %, <= 0.08 %) | V-R-1, V-R-2 |
| 2026-12-17 | ThrustLab | Hybrid: out-of-table O/F marked invalid, chamber-pressure iteration converges or raises. Solid: separation warning | V-R-5..7 |
| 2026-12-17 | ThrustLab | Hero and footer copy covers all four families | n/a |
| 2026-12-17 | PistonLab | Audit (ENGINEERING_AUDIT section P): two-zone work now on the two-zone pressure; lean burned gas carries excess air; out-of-fit temperatures and unclosed zone splits flagged; residual gas converged; stale docstring corrected; knock and validation caveats in the methodology note | V-E-1..4 |
| 2026-12-18 | PropulsionLab | P1-1: static efficiencies listed in unavailable_quantities and shown n/a (B3); out-of-range efficiencies listed, not only clamped; turbine-efficiency clamp warned (B4); transient operating-line failures counted, transient notes describe the reduced-order quasi-steady model (B5, B6); off-design mass residual documented as an identity (B2) | tests/test_phase1_propulsion.py |
| 2026-12-18 | PistonLab | P1-3: a point with negative brake power returned BSFC = inf and a 500; BSFC and AFR now null with a no_brake_work warning; sweep -1 sentinel removed (P8); residual gas carries burned-gas properties in both zones (P7, IMEP +0.03 to +0.16 %) | tests/test_piston_audit.py |
| 2026-12-18 | ThrustLab | P1-2 (T5): RSRM burn time and peak pressure labelled fitted, other figures predicted; ion comparisons labelled partly a fit; c* efficiency stated as one typical value per pair, untraced | tests/test_rocket_verification.py |
| 2026-12-18 | all | P1-4: model_status envelope (division, model, fidelity level, valid, invalid_reason, validation statement) on every single-point route, shown as one line beside the headline numbers in all consoles. Invalid only for stated model-range reasons: separated liquid nozzle, cycle that cannot close, solid separation over more than 5 % of the impulse, hybrid outside the tables, piston temperature past the property fit or unclosed zone split | tests/test_model_status.py |
| 2026-12-18 | PropulsionLab | P2-1: Level 1 separate-flow two-spool turbofan (`thermo/turbofan_l1.py`), residuals about 1e-13, 1 ms; independent check: zero-bypass ideal turbofan reproduces the Level 1 turbojet to 1e-7. VAL-1 at Level 1 on unchanged assumptions: +8.0 % (5.2 to 10.8), rank 0.82; validation page has a Level 0 / Level 1 switch | tests/test_turbofan_l1.py |
| 2026-12-18 | ThrustLab | P2-4 (partial): turbine gas from Cantera equilibrium where it applies (`scripts/build_turbine_gas.py`); out-of-table temperatures refused, not clamped; gas source shown per turbine on the console | tests/test_turbine_gas.py |
| 2026-12-18 | PropulsionLab | P2-2: shared Level 1 components (`thermo/components_l1.py`); bleed and HP-turbine cooling air at Level 1 with the Level 0 definitions, mixing done as an exact enthalpy sum (lean frozen products plus air are the products at the leaner overall ratio). Checks: residuals below 1e-9 with bleed and cooling; mix temperature equals Cantera constant-H,P mixing to 0.05 K; zero-bypass turbofan with bleed and cooling reproduces the turbojet to 1e-7. Still refused at Level 1: afterburner, mixed exhaust, third stream, equilibrium combustion, inlet-area mass flow | tests/test_l1_secondary_air.py |
| 2026-12-18 | PropulsionLab | P2-3 (turbojet): full component matching (N, compressor beta, turbine beta; turbine flow, shaft power, nozzle flow), continuation from design, bicubic map reading, explicit failure; design deck reproduced to 1e-12. Finding: the default synthetic compressor map folds the operating line a few per cent below design throttle, so the console keeps the constant-ratio matcher. The old map-match route now reports failed throttle points (`failed_points`) instead of dropping them | tests/test_turbojet_matching.py |
| 2026-12-18 | PropulsionLab | Synthetic map generators redesigned: wider efficiency islands (compressor speed falloff 6.0 to 0.6, beta 1.5 to 0.5; turbine speed 4.0 to 0.5), stated as illustrative. Control with flat islands showed the old fold came from the islands, not the speed-line shape (first diagnosis corrected). The console turbojet running line now uses full matching; off-map failures name the surge line or overspeed | tests/test_turbojet_matching.py |
| 2026-12-18 | PropulsionLab | P2-3 (turbofan): full two-spool matching (shaft speeds, fan/HPC/HPT/LPT map positions, bypass ratio; flow split, both turbine capacities, both shafts, both nozzles); design deck reproduced to 1e-12; console turbofan running lines now from it. Stop diagnosis shared with the turbojet: map edge, turning point (Jacobian conditioning below 15 % of design), or unexplained, judged at the last matched point. Default turbofan folds at about 81 % of design Tt4 | tests/test_turbofan_matching.py |
| 2026-12-21 | PistonLab | E2 (partial): rich heat release made oxygen-limited. `specific_heat_release_J_per_kg_charge` burned all fuel at full LHV for phi > 1, creating energy without oxygen; it now burns min(phi, 1) of the stoichiometric fuel. Fuel flow and BSFC still count all the fuel. Rich-mixture notice in the warnings and the console summary. No preset runs rich; the lambda-sweep test that asserted heat rising past phi 1 was rewritten | tests/test_piston_fuel.py |
| 2026-12-21 | PropulsionLab | Gap 4 quantified: dissociation in the gas-turbine combustor, equilibrium (Cantera, NASA thermo, nitrogen inert) against frozen products over Tt4 1400 to 2300 K at 10, 30 and 45 bar. Fuel-air ratio effect under 0.15 % to 1800 K, 1.2 to 2.2 % at 2300 K; equilibrium NO roughly doubles it. Level 1 frozen products agree with Cantera frozen to 0.000 %. Also logged PHYSICS_GAPS 13 (suspected scramjet inlet recovery error, held for a read source) and corrected stale rows 9 and E6 | tests/test_combustor_dissociation_study.py |
| 2026-12-21 | PropulsionLab | Gap 5 (partial): turboprop Level 1 (`thermo/turboprop_l1.py`, POST /simulate/turboprop/fidelity-compare): the Level 0 components, power-turbine sizing rule and propeller curve on the NASA-7 property model, with element, mass, energy and gas-generator shaft residuals (below 1e-12 on four decks incl. static and bleed/cooling). Shaft power 0.6 to 6.5 % above Level 0, fuel-air ratio 5 to 9 % below. Fixed a Level 0 bug found while porting: the power-turbine work multiplied the actual drop by eta_pt again, counting the turbine loss twice; default-deck shaft power rises from 2457 to 2792 kW (+13.6 %). No validation figure depended on it | tests/test_turboprop_l1.py |
| 2026-12-21 | PropulsionLab | Gap 5 (partial): ramjet Level 1 on the Level 0 component definitions (`thermo/ramjet_l1.py`), with POST /simulate/ramjet/fidelity-compare. Element, mass and energy residuals below 1e-13; thrust 1.4 % (Mach 1.5) to 6.3 % (Mach 4) above Level 0, fuel-air ratio 1 to 8 % higher. Refuses a convergent-divergent nozzle and equilibrium combustion. Also: PHYSICS_GAPS E6 was already closed in P1-3; register corrected | tests/test_ramjet_l1.py |
| 2026-12-21 | ThrustLab | P2-5 (partial): finite-rate nozzle estimate for the 7 gallery engines. `scripts/build_finite_rate_nozzle.py` marches the quasi-1D nozzle flow with finite-rate kinetics (GRI-Mech 3.0 reactions among the rocket tables' 21 species, NASA thermo), shifting equilibrium to area ratio 1.1, conical 15 and 30 degree divergence, and stores phi, the position between its own frozen and shifting bounds; the route applies phi to this model's bounds. Asserted checks: between the bounds; rates x30 move towards shifting; rates x1e-6 reproduce flow frozen at the start state to 0.1 %; start at 1.3 instead of 1.1 moves phi under 0.005. Result: phi 0.97 to 0.99 for the high-pressure engines, 0.89 to 0.92 for RL10B-2 (4.4 MPa, area ratio 280). Other operating points return no estimate. GRI rate constants are used above the temperatures they were fitted for (stated in the output) | tests/test_finite_rate_nozzle.py |
| 2026-12-21 | ThrustLab | P2-6 (partial): solid chamber filling from the chamber mass balance (`rocket/solid_transient.py`): ignition from ambient, unchoked and choked nozzle flow, isothermal blowdown; RT from the delivered c* so it reduces to the quasi-steady equation. Checks: mass closes to 1e-3; plateau equals quasi-steady times (1 - rho_gas/rho_p)^(1/(1-n)) to 0.2 %; choked blowdown time constant V c*/(RT At) to 0.1 %. Console overlays the transient thrust and lists rise time and tail-off. Roadmap P2-5 status corrected to none | tests/test_solid_chamber_filling.py |
| 2026-12-21 | ThrustLab | P2-6: erosive burning check: core mass flux at the aft port end through the burn against Rogers (High Power Rocketry, Jan 2005) criteria, stepped at his stated pressures without interpolation; warning names the verdict, the limits and that the criteria come from composite data. The burn rate is not augmented. Sources read recorded in REFERENCES_READ.md | tests/test_solid_chamber_filling.py |
| 2026-12-21 | all | P2-8 (partial): one GasModel interface (`thermo/interface.py`): R, cp, h, s0, gamma, T_from_h, isentropic_T; adapters for Level 0 constant cp, NASA-7 mixtures and PistonLab's fitted charge; all raise outside range (the PistonLab adapter raises where the piston module clamps). Identities checked for every model. Cross-division finding: PistonLab air matches NASA-7 air within 0.3 %; its products match NASA-7 at its own composition (3.762 N2/O2, no argon) within 0.2 %, but differ by about 0.7 % from products of the argon-bearing NASA dry air, a composition convention to unify in P2-10 | tests/test_thermo_interface.py |
| 2026-12-21 | PistonLab | P2-10: Level 2 equilibrium burned gas. Cantera (GRI-Mech 3.0) TP equilibrium minus frozen, du and dR tabulated over products share, 900 to 3500 K and 0.42 to 562 bar; only differences, so the frozen datum and Wiebe heat release stand. The march solves T and p together; the two-zone burned temperature solves p v = m (R + dR) T. Checks: interpolation within 1.2 % of direct equilibrium where du > 20 kJ/kg (0.12 % of sensible u) over 300 random states; first law closes to 1e-12 J (a bulk-pressure bug found on the way: the closing energy used the two-zone pressure); default deck burned-zone peak 3061 to 2808 K. Console selector; model status reads Level 2 | tests/test_piston_dissociation.py |
| 2026-12-21 | all | P1-4 remainder: `model_status` on every sweep (thrust, piston, turbojet, turbofan, turboprop, ramjet, scramjet), both spool transients and the three map-matching routes. A sweep is invalid only if a computed point is (count and first reason given); refused points stay listed with their reasons. A transient is invalid if most of its steady operating line is unmatched | tests/test_sweep_status.py |

## Phase 0: audit parity

Done: all three divisions audited at the same depth (ENGINEERING_AUDIT sections A to D, T and P).

## Phase 1: correctness

| ID | Division | Item | Size | Status |
|---|---|---|---|---|
| P1-1 | PropulsionLab | Static efficiencies as `null` with a reason (B3); clamped turbine efficiency warned (B4); skipped transient samples reported and transients labelled quasi-steady (B5, B6); off-design continuity residual restated (B2) | S | done 2026-12-18 |
| P1-2 | ThrustLab | Cite or replace each eta_c* default and turbine-gas value (T7); separate calibration from prediction in the console's validation table (T5) | M | T5 done 2026-12-18; T7 open (needs sources read, not recalled) |
| P1-3 | PistonLab | BSFC null instead of -1 in sweeps (P8); residual gas blended as burned gas (P7); cite or replace the LHV, density and Woschni constants with read sources | S | P7, P8 done 2026-12-18; ethanol and methanol LHV traced to NIST (REFERENCES_READ.md); gasoline/diesel LHV, densities and Woschni constants open |
| P1-4 | all | Result envelope (`valid`, `invalid_reason`, `residuals`, `diagnostics`) on every route; UI shows fidelity level and validity beside headline numbers | M | done 2026-12-18 as `model_status` on single-point routes; sweeps, transients and map matching added 2026-12-21 |

## Phase 2: foundations

| ID | Division | Item | Size | Depends on |
|---|---|---|---|---|
| P2-1 | PropulsionLab | Turbofan at Level 1; re-run VAL-1 and record old and new figures | M | done (2026-12-18: separate-flow two-spool; VAL-1 +19.2 % to +8.0 %) |
| P2-2 | PropulsionLab | Level 1 components shared by turbojet and turbofan; cooling and bleed | M | done (2026-12-18) |
| P2-3 | PropulsionLab | Nonlinear off-design matching on maps, explicit failure | L | done (2026-12-18: turbojet and two-spool turbofan, both driving the console running lines; bleed and cooling decks still on the older matchers) |
| P2-4 | ThrustLab | Turbine gas from preburner/gas-generator equilibrium in the same tables instead of representative values | M | partly done (2026-12-18: oxygen-rich gas for every pair and hydrogen-rich LOX/LH2 from equilibrium; fuel-rich RP-1, methane and hydrazine kept representative and labelled, since equilibrium does not describe them) |
| P2-5 | ThrustLab | Level 2 nozzle: finite-rate estimate between the bounds (sudden freezing), computed divergence and boundary-layer losses with cited correlations | L || partial 2026-12-21: finite-rate estimate for the gallery engines (offline quasi-1D kinetics march); computed divergence and boundary-layer losses still open |
| P2-6 | ThrustLab | Solids: chamber filling ODE (ignition and tail-off), erosive burning, variable gamma from tables where the chemistry allows | M || partly done (2026-12-21: chamber filling ODE; erosive burning checked against Rogers' criteria; erosive rate law and variable gamma open) |
| P2-7 | PistonLab | Knock from a cited ignition-delay correlation integrated over the end-gas history (P5) | M || blocked on a read source (2026-12-21: open copies of papers quoting Douaud and Eyzat refused automated fetches or were unreadable; constants not entered from memory). Needs the user to supply a readable copy |
| P2-9 | PistonLab | VAL-4: one or more published engines with citable dyno or pressure data, constants fixed before comparison | M | none |
| P2-10 | PistonLab | Burned zone on the shared `thermo/` interface; equilibrium (dissociating) burned gas at Level 2 | M | P2-8; done (2026-12-21: equilibrium burned gas as an opt-in Level 2; the burned zone keeps its fitted frozen base, which the P2-8 tests hold to the NASA-7 data within 0.2 %) |
| P2-8 | all | One property interface (`thermo/`): NASA-7 mixtures, equilibrium tables (generalised from ThrustLab's builder), constant-cp Level 0 | M | P2-2; partly done (2026-12-21: `thermo/interface.py` GasModel with Level 0, NASA-7 and PistonLab adapters held to the same identities; consumers migrate as they are touched, P2-10 first; equilibrium tables not generalised) |

## Phase 3: analysis capabilities (same capability, each domain's own variables)

| Capability | PropulsionLab | ThrustLab | PistonLab |
|---|---|---|---|
| Uncertainty propagation | Monte Carlo over the 26-engine assumption set | Over eta_c*, divergence, turbine gas, a and n of solids and hybrids | Over Wiebe and heat-transfer constants |
| Sensitivity / maps | Compressor and turbine maps, sensitivity tab (exists) | Isp/thrust maps over O/F x Pc x area ratio; throttle maps | Torque and BSFC maps over speed x load |
| Optimisation | NSGA-II (exists) on Level 1 | Area ratio and O/F for a trajectory-averaged Isp; cycle Pc limits | Compression ratio, timing, boost |
| Thermal | Turbine cooling | Regenerative cooling: Bartz-type wall heat flux, coolant temperature rise, expander power ceiling from heat transfer | Wall heat transfer (Woschni, exists) |
| Mission | Mission tab (exists) | Stage Delta-v and burn-out with gravity and drag losses; electric spiral transfers | Drive-cycle fuel use |
| Transients | Rotor dynamics | Start-up sequence (CFD exists, inviscid); chamber filling | Speed transients |
| Second law | Exergy by station | Exergy destruction in combustion and nozzle | Exergy of the cycle |

## Phase 4: V&V centre and presentation

- A V&V page per division rendering VALIDATION_PLAN.md from test results, with calibration and validation separated.
- ThrustLab launch (THRUSTLAB_PLAN.md phase 6), and 3D models for solid, hybrid and electric at the standard the
  liquid, jet and piston viewers set.
  - First pass done: /thrust/3d/motors/ (teardown/thrustlab-motors-3d). Solid grains burn back along the solver's
    web (star ports by the solver's own distance rule), hybrid ports open along the solved port diameter, the plume
    follows the solved thrust. Electric thrusters are schematic (the solver models no dimensions). Horizontal test stand
    (cradles, load cell, braced thrust wall; pedestal for electric) and the liquid viewer's flame shader and jet-shape
    rule added, the plume reshaping with each instant's solved exit and ambient pressures, plus exhaust smoke. Part
    inspector (click a part: what it does, preset and solved figures, live ones following the burn) and an animated
    exploded view. Photo mode (the shared panel: camera presets, focal length, depth of field, exposure,
    stills up to 4K with an optional transparent background).
- Research deliverables (REFERENCES.bib, LITERATURE_REVIEW.md, MODEL_EQUATIONS.md, MODEL_REGISTRY.json,
  ASSUMPTIONS_REGISTER.md, DATASET_PROVENANCE.md, VERIFICATION_MATRIX.md, VALIDATION_REPORT.md,
  SCIENTIFIC_LIMITATIONS.md, THIRD_PARTY_LICENSES.md) covering all three divisions, written only from sources that have
  been read.

## Phase 5: visual programme

Homepage, 3D inspection tools, workstation layer and design tokens: [VISUAL_PROGRAMME.md](VISUAL_PROGRAMME.md).

## Not doing

- Claiming compliance with or certification to any standard.
- Tuning any assumption to reduce a validation error.
- Removing Level 0 or any working feature to simplify development.
- Launching an unfinished division or module as if it were complete.
