# ThrustLab: build plan

> **Status:** living document, updated at the end of each session.
> **Progress:** Phase 1 done (liquid core). Next: phase 2, liquid engine cycles.

ThrustLab is the third DAS LABS lab, beside PropulsionLab (air-breathing) and PistonLab (reciprocating): rocket and
spacecraft propulsion. Same rules as the other two: every number on screen comes from a solver, every assumption is
stated, and the 3D model is placed and driven by the same solution. ("Rocket Lab" was ruled out: it is a listed
launch company.)

## Scope (v1)

Four engine families:

| Family | Model | Real engines in the gallery |
|---|---|---|
| Liquid bipropellant | Shifting-equilibrium chamber and nozzle (propellant chemistry precomputed with Cantera), c* and Cf efficiencies, ambient back-pressure and flow separation, engine cycle with a turbopump power balance (pressure-fed, gas generator, staged combustion, full-flow staged, expander) | Merlin 1D, Raptor, RS-25, F-1, RL10, BE-4, Vulcain 2, RD-180 |
| Solid rocket motor | Saint-Robert burn law r = a·Pcⁿ, equilibrium chamber pressure, grain burn-back time march (BATES, tube, end-burner, star approximation), thrust curve, total impulse, Kn | Space Shuttle SRB, a Cesaroni/Aerotech-class APCP motor, a KNSU sugar motor |
| Hybrid | Oxidiser-flux regression r = a·G_oxⁿ, port growth and O/F shift over the burn, thrust curve, chemistry from the same tables | N2O/HTPB and N2O/paraffin university-class motors, SpaceShipOne-class |
| Electric | Ion (beam voltage, Isp = √(2qV/m)), Hall (anode voltage and efficiency), thrust-to-power T/P = 2η/(g₀·Isp), propellant Xe/Kr/Ar | NSTAR, NEXT, SPT-100, Starlink-class Hall |

Pages: `/thrust/` console (like `/piston/`), `/thrust/3d/` viewer, a portal card, sitemap and SEO entries.

## Design decisions

- **Chemistry offline, tables online.** Production does not install Cantera (see requirements-prod.txt). A build
  script (`scripts/build_rocket_tables.py`) runs Cantera locally over a grid of propellant pair × O/F × chamber
  pressure, expands each case isentropically in shifting equilibrium, and writes compact tables to
  `app/engine_core/rocket/data/`. The runtime solver only interpolates. Re-run the script when propellants change.
- **Reactants enter as stored.** Cryogens and storables carry their liquid enthalpy of formation at storage
  temperature (CEA reference values), so LOX/LH2 is not computed as if it were gaseous at 298 K.
- **Solids use published propellant parameters** (c*, γ, Tc, molar mass, a, n, density) rather than equilibrium,
  because aluminised propellants need condensed-phase species. Sources stated per propellant.
- **Validation against published engines** is part of the tests, as for PropulsionLab's ICAO set.

## Phases

1. **Liquid core.** Table builder, table loader and interpolation, ideal performance (c*, Cf, Isp vac/SL, thrust,
   mass flows, exit state), efficiencies, separation check. Tests: thermochemistry sanity, monotonic trends,
   published-engine validation.
2. **Liquid cycles.** Turbopump power balance per cycle; gas-generator Isp penalty; staged-combustion pump
   pressure; expander power ceiling; pressure-fed tank pressure.
3. **Solid, hybrid, electric solvers** with their own tests.
4. **API and console.** Pydantic schemas, `/thrust/simulate/*` routes, `/thrust/` console in the DAS LABS style.
5. **ThrustLab 3D.** Rao bell nozzle from the solved area ratio, chamber, injector, turbopumps, regen channels,
   plume that changes with altitude (overexpanded at sea level, underexpanded in vacuum); solid motor with a
   burning grain; hybrid; ion thruster with its beam.
6. **Launch.** Portal card, sitemap, SEO tags and preview images, gallery validation, deploy.

## Log

- 2026-11-30: plan written. **Phase 1 done.** `scripts/build_rocket_tables.py` (Cantera, about 2 s) writes
  `app/engine_core/rocket/data/liquid_tables.json.gz` (126 KB): 7 propellant pairs (LOX/LH2, LOX/RP-1, LOX/CH4,
  NTO/MMH, NTO/UDMH, N2O/HTPB, N2O/paraffin) x O/F x 7 chamber pressures (0.5 to 35 MPa), shifting-equilibrium
  expansion to area ratios of several hundred. `rocket/thermo.py` interpolates; `rocket/liquid.py` rates an engine
  (c*, Cf, Isp vacuum / sea level / ambient, thrust, flows, exit state and Mach, ideal area ratio, Summerfield
  separation), sizing from a throat diameter or a thrust. Default c* efficiencies by propellant (0.99 hydrogen to
  0.965 kerosene). Validation (`tests/test_rocket_liquid.py`): RS-25 -0.2 % vacuum Isp, RD-180 +0.7 %, Raptor 2
  +2.3 %, RL10B-2 +0.8 %; gas-generator engines read high (Merlin 1D +2.9 %, Vulcain 2 +3.9 %, F-1 +4.5 %) because
  their turbine exhaust dump is phase 2.
