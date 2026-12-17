# System architecture

Current state, and the target the roadmap builds towards, for all three divisions: PropulsionLab, PistonLab and
ThrustLab share one server, one physics package and one set of rules. Measured from the repository on 2026-12-17.

## Current

```
browser (buildless JS)                        FastAPI (app/main.py, ~2160 lines)            engine_core (pure Python)
  /lab/app.js  ── POST /simulate/... ──────▶  routes + Pydantic schemas (schemas*.py) ──▶  turbojet, turbofan, ...
  /piston/      ── POST /piston/...                                                          piston/*
  /thrust/      ── POST /thrust/...                                                          rocket/*
  thrust/cfd.js, plume.js (WebGL2 / canvas, run entirely client-side)                        thermo/  (new, Level 1)
```

- **Physics is isolated.** `app/engine_core` imports nothing from the web layer. That is the property that makes
  everything below feasible, and it must be kept.
- **Two property paths exist today.** `constants.py` (constant cp, every cycle) and `gas_service.py` (Cantera,
  optional, absent in production). The new `thermo/` package is a third. The target is for `thermo/` to become the
  only one: Level 0 as a degenerate constant-cp mixture of the same interface, and Cantera used only offline (data
  extraction) and in tests (verification).
- **Results are untyped dicts** passed through Pydantic output models. Station states are `StationState` (T, p,
  optional statics). Level 1 stations add h, s, cp, gamma, R and composition.
- **Client-side solvers** (Euler CFD, PIC plume) are independent of the server and verified against the server's
  1D models.
- **No persistence.** No database, no user accounts, no stored runs.
- **ThrustLab already uses the target data pattern.** Chemistry is computed offline with Cantera
  (`scripts/build_rocket_tables.py`) into a compact table that the runtime interpolates, with no Cantera in
  production. PropulsionLab's Level 1 follows the same pattern (`scripts/build_nasa7_species.py`). Level 2
  equilibrium for gas turbines should reuse ThrustLab's table builder rather than start a second one.

## Shared across divisions

| Concern | PropulsionLab | ThrustLab | PistonLab |
|---|---|---|---|
| Thermochemistry | `thermo/` NASA-7 mixtures | `rocket/thermo.py` equilibrium tables (shifting + frozen) | `piston/thermo.py` polynomial fits (air, stoichiometric products), blended for lean burned gas |
| Offline data build | `build_nasa7_species.py` | `build_rocket_tables.py` | none yet |
| Result envelope (target) | `valid`, `residuals`, `diagnostics` (Level 1 has it) | `valid`/`invalid_reason` (hybrid has it) | `property_range_exceeded`, `two_zone_max_energy_residual`, `residual_iterations` plus warnings |
| Verification tests | `test_thermo_l1.py` | `test_rocket_verification.py` | `test_piston_audit.py`, `test_piston_numerics.py`, `test_piston_thermo.py` |
| Client-side solvers | none | Euler CFD, PIC plume | none |
| 3D viewer | `/jet/3d/` | `/thrust/3d/` (liquids; solid/hybrid/electric pending) | `/piston/3d/` |

The target is one property interface (`thermo/`) that all three call: NASA-7 frozen mixtures, equilibrium tables
(ThrustLab's, generalised), and a constant-cp degenerate case for Level 0.

## Target (dependency order)

1. **Property interface** (`thermo/properties.py`): `Mixture` with `cp, h, s, gamma, T_from_h, isentropic_T`.
   Implementations: NASA-7 frozen (done), constant-cp (to wrap Level 0), equilibrium (Level 2, later).
2. **Station state v2**: T, p, h, s, composition, mass flow, plus flags (`valid`, `extrapolated`). One dataclass
   for every engine.
3. **Components as functions of (state in, parameters) → (state out, residual contributions, warnings)**: inlet,
   compressor, combustor, turbine, duct, mixer, nozzle. Level 1 turbojet already has this shape inline; it will be
   split into components when the turbofan is ported (the second user is what justifies the abstraction).
4. **Cycle assembler** composing components for each architecture; design point first, then a nonlinear matching
   layer (Newton with a Jacobian from finite differences, explicit `converged`, residual history, failure reason).
5. **Result envelope** shared by every solver: `values`, `stations`, `residuals`, `diagnostics` (solver version,
   fidelity level, property source, tolerance, iterations, wall time, assumptions), `warnings`, `valid`.
6. **Verification and validation runners** consuming the envelope (VALIDATION_PLAN.md).
7. **UI** reads the envelope generically: unavailable values shown as unavailable, fidelity level and validity
   always visible beside the headline numbers.

## Rules the architecture enforces

- A solver that fails to converge returns `valid: false` with a reason, or raises. Never a clamped value marked
  as a success.
- Out-of-range property calls raise (`ThermoRangeError`); they never extrapolate.
- Features a fidelity level does not model are refused, not ignored (`cycle_l1._unsupported`).
- Every numerical constant with physical meaning carries its source in a comment or in the data file.
