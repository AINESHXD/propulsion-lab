# Verification and validation plan

**Verification** asks whether the code solves the equations it claims to solve. **Validation** asks whether those
equations describe real engines. Each item names the evidence and the pass criterion before any result is seen. A
failing item stays failing. Nothing is tuned to pass.

## Verification

| ID | Check | Reference | Criterion | Status |
|---|---|---|---|---|
| V-P-1 | NASA-7 cp, h of air against Cantera on the same data | Cantera 3.2 `nasa_gas.yaml` | rel. 1e-9 (cp), 1e-4 (h) at 7 temperatures including both sides of 1000 K | pass (`tests/test_thermo_l1.py`) |
| V-P-2 | Entropy differences of products against Cantera | same | rel. 1e-9; absolute offset = R ln(101325/1e5) exactly | pass |
| V-P-3 | Inversions T(h), T(s0) round trip | self | rel. 1e-10 | pass |
| V-P-4 | Out-of-range temperature and rich mixture refused | self | raises | pass |
| V-L1-1 | Element, mass, energy and shaft residuals | self (independent routes) | each < 1e-9 at the default point | pass (measured about 1e-14) |
| V-L1-2 | Compressor exit and turbine exit pressure against Cantera SP/HP state setting | Cantera | rel. 1e-7 | pass |
| V-L1-3 | Combustor balance with Cantera enthalpies | Cantera | rel. 1e-9 | pass |
| V-L1-4 | Level 1 tends to Level 0 at small temperature rise | Level 0 | Tt3 within 0.5 % at PR 2, Tt4 700 K | pass |
| V-L1-5 | Direction of the property effect | thermodynamics | Tt3(L1) < Tt3(L0), Tt5(L1) > Tt5(L0) at PR 30 | pass |
| V-L0-1 | Existing analytical cycle cases | `app/validation.py` closed-form relations | existing tolerances | pass (existing suite) |
| V-NUM-1 | Grid and time-step convergence of ThrustLab CFD | Richardson extrapolation on 3 grids | observed order reported; thrust change < 1 % between the two finest | not started |
| V-NUM-2 | PIC plume: thrust against the 1D model | ThrustLab 1D | reported, not a pass/fail: it is a check, not validation | reported in UI |
| V-OD-1 | Off-design matching recovers the design point at design throttle | design point | rel. 1e-6 | pass (existing) |
| V-R-1 | Rocket table interpolation against direct Cantera at each gallery engine's off-grid O/F and Pc | Cantera, same species and reactants | rel. 2e-3 on c* and ideal vacuum Isp | pass (measured <= 0.10 %) |
| V-R-2 | Rocket expansion grid: 28 against 170 pressure ratios | same | rel. 2e-3 on Isp | pass (measured <= 0.08 %) |
| V-R-3 | Frozen limit below shifting at every gallery engine, bracket 2 to 8 % | thermodynamics | as stated | pass (3.8 to 6.1 %) |
| V-R-4 | Frozen throat pressure ratio against (2/(g+1))^(g/(g-1)) | ideal-gas relation | rel. 2 % (gamma drifts with T) | pass |
| V-R-5 | Out-of-range hybrid O/F reported as invalid; gallery hybrids valid | rule | as stated | pass |
| V-R-6 | Hybrid chamber pressure converges or raises | rule | rel. 1e-7 | pass |
| V-R-7 | Solid separation warned | Summerfield criterion | as stated | pass |
| V-R-8 | ThrustLab CFD grid convergence | Richardson, 3 grids | as V-NUM-1 | not started |
| V-E-1 | PistonLab: drawn p-V loop encloses the reported indicated work (two zones) | self, independent route (trace quadrature) | rel. 1e-4 on all four presets | pass (measured 0.001 %; was 1.0 to 1.7 %) |
| V-E-2 | PistonLab: lean burned-gas cp against NASA-7 lean products | `thermo/properties.py` (independent data) | rel. 1.5 % at phi 0.65, 2000 K | pass (was +5.0 %) |
| V-E-3 | PistonLab: residual gas is a converged fixed point | re-solve at the returned exhaust temperature | residual fraction rel. 1e-3 | pass (was 2.5 % off) |
| V-E-4 | PistonLab: temperatures past the property fit flagged; presets inside it | rule | as stated | pass |
| V-E-5 | PistonLab: property fits against Cantera | Cantera GRI-Mech 3.0 | 0.5 % (existing `test_piston_thermo.py`) | pass |
| V-E-6 | PistonLab: step-size convergence ladder | Richardson-style halving | 0.1 % (existing `run_piston_convergence`) | pass (existing) |
| V-E-7 | PistonLab: motored cycle returns to its start state | thermodynamics | existing tests | pass (existing) |

## Validation

| ID | Comparison | Data | Criterion fixed in advance | Status |
|---|---|---|---|---|
| VAL-1 | 26 turbofans, sea-level-static TSFC, one assumption set | ICAO Aircraft Engine Emissions Databank (`app/data/validation_cases.json`) | Report mean signed and absolute error with bootstrap intervals and rank correlation; no pass threshold, because the fixed assumptions dominate | **Corrected 2026-12-28: the cases had been solved at Mach 0.05, but certification is static. At Mach 0: Level 0 +13.0 % (10.9 to 15.0), rank 0.85, all 26 over; Level 1 +2.5 % (-0.1 to 5.1), mean absolute 6.1 %, rank 0.81, 18 over and 8 under, worst 17.1 %.** Before the correction: Level 0: +19.2 % (16.9 to 21.3), rank 0.86 (0.61 to 0.97), all 26 over. Level 1 (2026-12-18, same assumptions, nothing refitted): +8.0 % (5.2 to 10.8), mean absolute 9.0 %, rank 0.82 (0.54 to 0.95), 21 over and 5 under, worst 24.1 % (GEnx-1B76). Shifts are largest (12 to 16 points) on the low-pressure-ratio, cool-turbine engines (CF34-3A, JT15D, TFE731, JT3D), where the assumption set leaves the core nozzle within a few kPa of ambient, so core thrust is ill-conditioned at both levels; this is a fragility of the fixed assumptions, recorded rather than adjusted |
| VAL-2a | ThrustLab liquids: 7 engines, vacuum and sea-level Isp through their own cycles | published figures in `rocket/gallery.py` | Report the error **beside the frozen-to-shifting bracket**; agreement inside the bracket is consistent with the model, not proof of it, because eta_c* defaults are typical values | Shifting with defaults: -0.6 to +2.7 % vacuum; every published value within or within 1 s of the chamber bracket |
| VAL-2b | ThrustLab solids: RSRM | published RSRM data | Burn time and peak pressure are **calibration** (fitted); Isp, peak thrust and impulse are predictions | within 2 % (existing test) |
| VAL-2c | ThrustLab electric: SPT-100 and PPS-5000 predicted; NSTAR and NEXT partly calibration | published operating points | Reported separately | existing |
| VAL-2d | ThrustLab hybrids | none yet: the gallery motors are representative | Needs one published firing with its source | blocked |
| VAL-3 | Emissions EINOx | ICAO databank | **Cannot count as validation**: phi_primary was tuned to this band. A held-out subset is needed | blocked |
| VAL-4 | PistonLab BSFC, power and cylinder pressure | to be chosen; only published dyno or indicated data with a citable source. The console's four presets are generic, not real engines, so they cannot serve | Reported, with the source; Wiebe and friction constants fixed before comparison | started 2026-12-28: Honda GX160 on ethanol, 10 points (`app/data/piston_fei_gx160.json`). BSFC +12.9 % mean signed, worst 17.4 %; torque +42.9 %, worst 48.0 %. No cylinder pressure yet |

## Rules

- Calibration data and validation data are never the same records.
- Every external reference value has a citation that someone else can check. Values that cannot be traced are
  removed, not kept "for now".
- When a model change moves a validation figure, the old and new figures are both recorded in the commit message.
