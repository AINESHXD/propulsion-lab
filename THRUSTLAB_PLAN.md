# ThrustLab: build plan

> **Status:** living document, updated at the end of each session.
> **Platform programme:** ThrustLab is one of three divisions with equal priority in the DAS LABS research-platform
> plan (`docs/platform/`). Its audit is ENGINEERING_AUDIT.md section T; its later phases are in DEVELOPMENT_ROADMAP.md.
> **Progress:** Phases 1 to 4 done (liquid core, cycles, solid / hybrid / electric solvers, API and console); phase 5
> (3D) done for the liquid engines. Next: 3D for solids, hybrids and electric, then launch (phase 6).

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
- 2026-11-30: **Phase 2 done.** `rocket/cycles.py`: pressure-fed, gas generator, fuel-rich and oxygen-rich staged
  combustion, full-flow staged combustion and expander. Shaft power balance per turbine (pump power from tank to
  discharge pressure; only the propellant that passes the turbine must reach its inlet pressure, plus a kick stage for
  the preburner's cross-flow). Gas generator flow solved from the balance and dumped at low Isp; closed cycles solve
  the turbine pressure ratio and report when none balances (expander ceiling between 8 and 10 MPa for an RL10-class
  engine; oxygen-rich staging out of reach past about 30 MPa with the default turbine gas). Turbine gas properties
  are representative literature values per propellant and preburner side, stated as assumptions. All seven
  published engines now within 3 % of vacuum Isp through their real cycle: RS-25 -0.2 %, Merlin 1D -0.6 %, RD-180
  +0.7 %, RL10B-2 +0.8 %, F-1 +2.1 %, Raptor 2 +2.3 %, Vulcain 2 +2.7 %. RS-25 turbopump power about 68 MW
  (published about 70 MW), fuel pump discharge 40 MPa (about 41 MPa).
- 2026-11-30: **Phase 4 done** (ahead of phase 3, liquids only). `app/schemas_rocket.py` and routes
  `/thrust/simulate`, `/thrust/sweep`, `/thrust/propellants`, `/thrust/presets`, all out of the public schema until
  launch. Engine-level figures add the dumped gas-generator flow to the chamber; a cycle with no solution comes back
  as `cycle_error` beside a still-rated chamber. The gallery moved to `app/engine_core/rocket/gallery.py`, with an
  ambient model (ISA to 25 km, exponential above). Console at `/thrust/` (`app/static/thrust/`): violet accent on
  the DAS LABS graphite, the seven real engines as presets, live Isp, flow state, altitude and O/F charts, cycle
  table, a nozzle and plume drawing that follows altitude, and a validation table computed in the browser from the
  API. `noindex` and not linked from the portal until phase 6. Tests: `tests/test_thrust_api.py`.
- 2026-11-30: console additions. Live start-up CFD of each engine's nozzle on the GPU (`app/static/thrust/cfd.js`:
  2D axisymmetric Euler, MUSCL/HLLC/RK2, exhaust tracer, effective gamma matched to the equilibrium exit pressure).
  **Phase 5 started:** `teardown/thrustlab-3d` (built with `teardown/build_thrustlab_3d.py` to
  `app/static/thrust/3d/index.html`, served at `/thrust/3d/`, noindex). The JetLab 3D shell (stage, UI, photo mode,
  parts list) with a new rocket layout (`kin.js`) and model (`engine.js`): chamber by L*, Rao 80 % bell from the
  solved throat and exit, tube-wall or channel cooling, nozzle extensions (RL10 carbon, F-1 exhaust-cooled), coaxial,
  pintle or baffled injectors, turbopumps per cycle sized from pump pressure rise and published speeds, preburners or
  gas generator, lines, valves, manifolds, gimbal, actuators, test stand, gas tracers at the solved velocities, and a
  plume that follows the exit-to-ambient pressure ratio. Tests: `tests/test_thrust_3d_page.py`. Still to do for
  phase 5: solid motor, hybrid and ion thruster models (after phase 3).
- 2026-12-01: **Phase 3 done.** `rocket/solid.py`: grain burn-back (BATES, tube, end-burner, exact star by distance
  transform), Saint-Robert burn rate, quasi-steady pressure, thrust curve; PBAN, APCP, KNSU. Shuttle RSRM within 2 %
  on burn time, peak pressure, peak thrust, propellant mass, vacuum impulse and Isp (bores and segment inhibitors
  fitted within the real layout to burn time and peak pressure; the rest follows). `rocket/hybrid.py`: Marxman
  regression, port growth, O/F shift (richer for n < 0.5, steady at 0.5), c* and thrust from the liquid tables;
  N2O/HTPB and N2O/paraffin, representative motors. `rocket/electric.py`: ion and Hall, one set of typical
  efficiencies per type; NSTAR, NEXT, SPT-100 within 4 %, PPS-5000 11 % low on thrust (a newer, more efficient
  thruster than the model). Routes `/thrust/solid`, `/thrust/hybrid`, `/thrust/electric` (+ presets); the console's
  Solid, Hybrid and Electric families with their own views (grain burn-back, port opening, thruster in section).
  A PistonLab in-cylinder CFD was tried and dropped the same day (2026-11-30 to 12-01).
- 2026-12-01: Electric plume simulation (`app/static/thrust/plume.js`) replaces the drawn section: hybrid
  particle-in-cell on an axisymmetric grid, Boltzmann electrons, effusing neutrals, charge exchange (Miller et al.
  for xenon). Runs until thrust and the charge-exchange population settle. NSTAR: 95 mN vs model 92 mN, 17 deg
  divergence, 1.3 % charge exchange. SPT-100: 86 vs 83 mN, 45 deg, 4.8 %, 1.4 % backflow. Beam starting angles are
  typical per type (set so SPT-100 gives its measured ~45 deg); exit sizes from typical current densities.
- 2026-12-17: **Platform audit (ENGINEERING_AUDIT.md, section T).** Frozen-composition expansion added to
  `build_rocket_tables.py` and the tables (shifting data byte-identical, 212 KB). `liquid_performance` reports
  `isp_vacuum_frozen_s`; the console shows the frozen-to-shifting range as a metric and a validation column, and says
  in words that this bracket (3.8 to 6.1 % ideal) is wider than the errors in the table. Verified table interpolation
  (<= 0.10 %) and the expansion grid (<= 0.08 %) against direct Cantera (`tests/test_rocket_verification.py`).
  Hybrid: O/F outside the tables now marks the result invalid ("Outside model range"), and chamber pressure converges
  to 1e-7 or raises. Solid: Summerfield separation warning. Hero and footer copy name all four families.
