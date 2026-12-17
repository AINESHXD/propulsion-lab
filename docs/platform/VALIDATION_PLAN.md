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
| V-P0-1 | PistonLab verification set | to be defined by the P0-1 audit | | not started |

## Validation

| ID | Comparison | Data | Criterion fixed in advance | Status |
|---|---|---|---|---|
| VAL-1 | 26 turbofans, sea-level-static TSFC, one assumption set | ICAO Aircraft Engine Emissions Databank (`app/data/validation_cases.json`) | Report mean signed and absolute error with bootstrap intervals and rank correlation; no pass threshold, because the fixed assumptions dominate | Level 0: +19.2 % (16.9 to 21.3), rank 0.86. Level 1: needs the turbofan port |
| VAL-2a | ThrustLab liquids: 7 engines, vacuum and sea-level Isp through their own cycles | published figures in `rocket/gallery.py` | Report the error **beside the frozen-to-shifting bracket**; agreement inside the bracket is consistent with the model, not proof of it, because eta_c* defaults are typical values | Shifting with defaults: -0.6 to +2.7 % vacuum; every published value within or within 1 s of the chamber bracket |
| VAL-2b | ThrustLab solids: RSRM | published RSRM data | Burn time and peak pressure are **calibration** (fitted); Isp, peak thrust and impulse are predictions | within 2 % (existing test) |
| VAL-2c | ThrustLab electric: SPT-100 and PPS-5000 predicted; NSTAR and NEXT partly calibration | published operating points | Reported separately | existing |
| VAL-2d | ThrustLab hybrids | none yet: the gallery motors are representative | Needs one published firing with its source | blocked |
| VAL-3 | Emissions EINOx | ICAO databank | **Cannot count as validation**: phi_primary was tuned to this band. A held-out subset is needed | blocked |
| VAL-4 | PistonLab BSFC and power | to be chosen; only published dyno data with a citable source | Reported, with the source | not started |

## Rules

- Calibration data and validation data are never the same records.
- Every external reference value has a citation that someone else can check. Values that cannot be traced are
  removed, not kept "for now".
- When a model change moves a validation figure, the old and new figures are both recorded in the commit message.
