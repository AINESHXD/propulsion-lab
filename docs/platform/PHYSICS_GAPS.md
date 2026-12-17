# Physics gaps

What the solvers do not model, ranked by how much it changes the answers a user is shown. "Effect" is measured where
a measurement exists in this repository; otherwise it says "not quantified" and names the check that would quantify it.
No literature magnitudes are quoted that have not been checked against a source.

| # | Gap | Where | Effect on reported results | Measured? | Fix (fidelity level) |
|---|---|---|---|---|---|
| 1 | Constant cp, two gases | all gas-turbine cycles | Turbojet TSFC 4 to 7 % high, thrust 1.4 to 3.1 % low against Level 1 at the two test points below | yes, `compare_levels` | Level 1 kernel (done for the turbojet design point) |
| 2 | Combustor balance on mixed cp, no fuel enthalpy | `combustor.py` | Fuel-air ratio 1.0 to 5.6 % high against the Level 1 sensible-enthalpy balance at the same points | yes | Level 1 (done for the turbojet) |
| 3 | "Real gas" option changes no performance figure | `turbojet.py:265`, `real_gas.py` | Users can read it as a fidelity upgrade; it is a temperature comparison only | n/a (wording) | Wording fixed; replace with Level 1 in the UI |
| 4 | No dissociation or equilibrium products | all except the optional Cantera combustor | Small at lean gas-turbine Tt4; grows above about 2000 K | not quantified; check: Level 2 (equilibrium) against Level 1 over a Tt4 sweep | Level 2 |
| 5 | Turbofan, turboprop, ramjet, scramjet still constant cp | `turbofan.py` etc. | Expected same sign as gap 1; size unknown until run | no | Level 1 port, turbofan first (it is what the 26-engine validation uses) |
| 6 | Off-design is not map matching | `off_design.py` | Constant turbine ratios hold only with choked turbine and nozzle; part-power and windmill points are outside the model | partially (model refuses unchoked nozzle) | Phase 2 nonlinear matching with maps and explicit failure |
| 7 | Synthetic maps | `compressor_maps.py`, `turbine_maps.py` | Surge margin and efficiency islands are illustrative shapes, not any engine's | n/a | Label as synthetic everywhere (already in code); user-supplied maps with provenance |
| 8 | Transients are a first-order lag | `transient.py` | Spool acceleration time is set by an assumed time constant, not inertia and excess torque | n/a | Rotor dynamics: I dω/dt = (τ_t - τ_c)/ω with map-based torques |
| 9 | No cooling-air cost model at Level 1 | `cycle_l1.py` refuses it | Level 1 cannot yet run cooled engines | n/a | Cooling bleed with mixing at Level 1 |
| 10 | Station states hold T and p only | `types.py` | No exergy, no species check, no property propagation in Level 0 | n/a | Level 1 station state (done) |
| 11 | No Reynolds-number or tip-clearance effects | component efficiencies | Altitude performance at fixed efficiency | not quantified | Map scaling, Level 2+ |
| 12 | Emissions calibrated to the quantity they are compared with | `emissions.py` | The EINOx band agreement cannot count as validation | n/a | Separate calibration and validation sets |
| 13 | PistonLab: single-zone combustion, no knock chemistry | `piston/cycle.py` | Knock is flagged by limit checks, not predicted | n/a | Two-zone model; ignition-delay correlation with a cited source |
| 14 | ThrustLab CFD: inviscid, frozen gamma | `cfd.js` | No boundary layer or separation; overexpanded separation is not captured | partially (thrust within about 6 % of the 1D model on test cases) | Documented limitation; not planned for the browser solver |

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
