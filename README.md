# DAS LABS: PropulsionLab, PistonLab and ThrustLab

Interactive engine simulators in the browser, live at **[daslabs.uk](https://daslabs.uk)**.

| Lab | What it models | Live |
|---|---|---|
| **PropulsionLab** | Airbreathing and gas-turbine propulsion: turbojet, turbofan, turboprop, ramjet, scramjet, station by station | [/lab/](https://daslabs.uk/lab/) |
| **PistonLab** | Reciprocating engines, crank angle by crank angle: petrol, diesel and ethanol, two-zone combustion, turbocharging, the real P-V loop | [/piston/](https://daslabs.uk/piston/) |
| **ThrustLab** (in development) | Rocket and electric propulsion: liquid, solid and hybrid rockets, ion and Hall thrusters, with a live 2D exhaust flow | [/thrust/](https://daslabs.uk/thrust/) |

Also on the site: a [validation report](https://daslabs.uk/validation/) against 26 certified
engines, an [inverse solver](https://daslabs.uk/inverse/) that works backwards from
measurements, a [3D engine viewer](https://daslabs.uk/lab/viewer3d.html), and a phone
console at [/m](https://daslabs.uk/m) that phones are routed to automatically.

All three labs are educational, reduced-order models. They are built to get the trends right and
to be explicit about where the line is; see [the methodology page](app/static/methodology.html).

ThrustLab is open to try but still being built. Its liquid-engine model has been compared with 7 published
engines, and vacuum specific impulse comes out within 3% for all of them, using a typical combustion
efficiency for each propellant pair. Only the RS-25 figure has been traced to its manufacturer so far; the
other six are widely quoted values that still need a source. Its hybrid motors have not been compared with
measured data.

## PropulsionLab

PropulsionLab is an educational and preliminary-performance gas turbine simulation platform
for students, lecturers, and early-stage aerospace learners. The long-term goal is to make
gas turbine thermodynamics easier to inspect, vary, explain, and eventually connect to
dashboards, reports, optimisation workflows, and real engine presets.

## Current scope

The core solver is a station-based, design-point turbojet cycle:

- 0: ambient / freestream static state
- 2: inlet / diffuser exit and compressor inlet stagnation state
- 3: compressor exit
- 4: combustor exit and turbine inlet
- 5: turbine exit and nozzle inlet
- 7: afterburner exit and nozzle inlet when reheat is enabled
- 9: nozzle exit

The API is built with FastAPI and Pydantic v2. The numerical model uses NumPy and keeps
the governing equations visible in small component modules. The frontend is vanilla
JS + Canvas/SVG with no build step, served by FastAPI from `app/static/`.

### What it does today

- **Five engine families** — turbojet (dry + afterburning), separate-flow turbofan,
  gas-generator turboprop, subsonic-combustion ramjet, supersonic-combustion scramjet.
- **Design-point analysis** — full station table (total/static T and P, Mach, velocity),
  thrust breakdown, TSFC, and educational efficiency estimates, with caution flags when
  an input is outside its physically sensible band.
- **Off-design matching** — a calibrate-once-then-match operating line for the turbojet
  (Newton–Raphson) and the two-spool turbofan (fixed-point on fuel-air ratio), holding
  the choked-turbine ratios and turbine corrected flow constant. Reproduces the design
  point exactly and scrubs thrust/TSFC down the throttle. **Reports iteration count and
  work-balance residual on every solve** so convergence quality is visible.
- **Compressor / turbine maps and map matching** — synthetic illustrative characteristics
  sized to the design point (not measured manufacturer data), plus a matching solver that
  projects the operating point onto the maps with surge-margin reporting, for both the
  turbojet and the turbofan.
- **Mission integration** — fly a sequence of legs (altitude, Mach, throttle, duration);
  the engine is matched off-design at each leg and fuel is integrated over time.
- **Transient spool dynamics** — bare rotor-inertia response integrated through a throttle
  slam. **Turbojet is single-spool** (rotor equation of motion I·Ω·dΩ/dt = turbine power −
  compressor power); **turbofan is two-spool**, with an independent HP core and LP fan
  inertia so the light core leads, the heavy fan lags, and thrust follows the fan.
- **Variable-area nozzle scheduling + afterburner flame-stability loop** — a turbojet-only
  add-on that schedules the variable-area nozzle (dry vs reheat throat area, % open,
  thrust augmentation) and checks the AB flame for lean / rich / pressure / velocity
  blowout against an altitude envelope.
- **Bleed and HPT cooling-air fractions** — HPC-exit bleed leaves the engine; HPT cooling
  air is routed around the combustor and re-introduced at the turbine inlet, lowering
  effective Tt4 by mixing. Bulk mass-flow fractions, not channel-resolved geometry.
- **Optional real-gas whole-cycle correction** — a frozen-composition, variable-cp recompute
  of the **compressor, turbine and nozzle** temperatures using Cantera when it is installed,
  reported station-by-station against the constant-cp deck. Additive and off by default; the
  core constant-cp station table, thrust and TSFC are never altered.
- **Combustor emissions** — a two-zone Cantera reactor network (equilibrate the primary
  zone, then grow Zeldovich NO kinetically; an axially-discretised dilution PFR for CO
  burnout) reports NOx / CO / HC emission indices in g/kg fuel, plus an engine-coupled
  ICAO landing–takeoff NOx estimate (`Dp/Foo`). NOx is calibrated to modern-combustor
  take-off levels. Without Cantera the same network is read from a table
  (`scripts/build_emissions_table.py`). CO is the ideal-mixing value and reads far below real
  engines (`scripts/study_co_emissions.py`).
- **Sensitivity analysis (turbojet + turbofan)** — tornado charts ranking each design
  input by its Δ-impact on thrust / TSFC / specific thrust / overall efficiency, computed
  by central differencing around the current design point.
- **Multi-objective design optimisation (turbojet + turbofan)** — a from-scratch NSGA-II
  (non-dominated sorting, crowding distance, simulated-binary crossover, polynomial
  mutation, constraint domination) traces the Pareto front of competing objectives
  (minimise TSFC vs maximise specific thrust) over compressor pressure ratio and
  turbine-inlet temperature (turbojet) or bypass ratio and fan pressure ratio (turbofan),
  subject to material-temperature and fuel-air constraints. Deterministic under a fixed
  seed; no third-party optimiser dependency.
- **Inverse cycle solver** — the gas path run backwards. Feed in what a test cell can
  actually measure (thrust, fuel flow, a few station temperatures and pressures) and
  recover the component efficiencies you cannot instrument, by least-squares fitting the
  forward solver to the data. Reports a covariance-derived uncertainty on every recovered
  parameter, and says plainly when a measurement set does not constrain one.
- **Methodology page** — an explicit page at `/lab/methodology.html` documenting the
  reduced-order model, every per-engine assumption, what the analysis tools assume, and
  what is *not* claimed (no manufacturer validation, no CFD, no real geometry).
- **Tooling** — single-parameter sweeps with distinguishable thrust/TSFC curves, engine
  comparison with an explanatory thrust↔TSFC essay, T-s / P-v and performance charts, a
  branded PDF report (embedded DAS LABS + PropulsionLab logos), a stdlib-only Python
  API-client export, shareable URLs that encode the full input deck, and a global SI ↔ US
  unit toggle that converts every metric, table and chart axis on the dashboard.
- **Case studies** — original long-form write-ups of real engine families (CFM56, LEAP,
  V2500, GE90, GEnx, Trent XWB, GTF, JT8D, CF6, PW4000), each loadable straight into the
  turbofan simulator as a starting design point.
- **Production launch infrastructure** — a `/config` endpoint serves browser-safe
  runtime config (environment, app version, Sentry browser DSN, Plausible domain) read
  from env vars at deploy time, and a `launch.js` bootloader fetches it to prod-gate
  Plausible (cookieless analytics) and Sentry browser error monitoring. Backend Sentry
  is wired separately from `SENTRY_DSN`. Nothing loads, and no third party is contacted,
  in development.

These solvers are useful for comparing architecture behaviour and trends. They are
**not** map-matched against a named engine — see "Validation and integrity" below.

## Assumptions

- Educational-level steady 1D cycle model.
- Perfect gas with constant cp / gamma in each region; separate properties for air and
  combustion gas. An **optional** Cantera real-gas correction recomputes the whole cycle
  with variable cp, reported side-by-side with the constant-cp deck.
- Compressor / turbine maps are **synthetic illustrative characteristics** sized to the
  design point, not measured manufacturer data.
- Transient spool dynamics is the bare rotor-inertia response (turbojet single-spool,
  turbofan two-spool); no fuel-control acceleration schedule.
- Variable-area nozzle scheduling and the afterburner flame-stability loop are
  reduced-order estimates (turbojet only).
- Bleed and HPT cooling are bulk mass-flow fractions, not channel-resolved geometry.
- No blade-row aerodynamics or CFD.
- Heat transfer enters only through energy balances and the cooling-air mixing fraction.
- **Not certified design software** — every number is trend-correct, not a sizing figure.
- See [`/lab/methodology.html`](app/static/methodology.html) for the full disclosure.

## Validation and integrity

This project draws a deliberate line between two very different claims:

- **Conservation-law verification (done).** `app/validation.py` runs the solver and
  checks that its *own* outputs obey the governing balances — spool power balance,
  combustor energy balance, and thrust reconstruction from momentum + pressure terms.
  Residuals come back at machine precision (~1e-14). This proves the code is internally
  consistent with the model it claims to implement.
- **Validation against certified engines (done, for TSFC).** The turbofan solver is run
  against 26 real engines from the ICAO Aircraft Engine Emissions Databank, from a 1968
  Spey to a 2016 geared turbofan, bypass ratio 0.64 to 11.58 and overall pressure ratio
  13.3 to 47.5. Each case keeps its ICAO engine UID so every figure can be checked against
  the source, and the reference TSFC is plain arithmetic on published takeoff fuel flow and
  rated thrust, so PropulsionLab had no hand in producing it
  (`app/engine_core/validation.py`, `app/data/validation_cases.json`).

  The databank does not publish turbine temperature or component efficiencies, so those
  come from **one fixed assumption set applied identically to all 26 engines**. Nothing is
  fitted per engine. The result, with 95% bootstrap intervals from resampling the library:

  | Figure | Value | 95% interval |
  |---|---|---|
  | Rank correlation with certified TSFC | 0.85 | 0.58 to 0.97 |
  | Mean signed percentage error, constant gas properties | +13.0% | +10.9% to +15.0% |
  | Mean signed percentage error, variable gas properties | +2.6% | −0.1% to +5.1% |

  Until 28 December 2026 these cases were solved at Mach 0.05, although the databank certifies
  static engines, and the first figure read +19.2%. The old condition is kept as a sensitivity case.

  The solver orders real engines broadly the way certification does. With constant gas
  properties it over-predicts fuel burn for every one of the 26; with variable ones it reads
  high for 18 and low for 8. The intervals say how far each figure would move with a
  different sample of engines. They do not say which assumption causes the bias. It is reported rather than tuned away. The full table is at
  [/validation/](https://daslabs.uk/validation/) and as JSON at `/validation/report`.

- **What is still not claimed.** Thrust is not validated: it scales with air mass flow,
  which the databank does not publish, and back-solving it from rated thrust would make the
  comparison circular. No engine has been matched to a manufacturer's own performance deck,
  and the presets remain labelled "-like".

In short: the numbers are physically meaningful and self-consistent for the reduced-order
model, measured against real engines where public data allows it, and every quantity in the
UI is either computed or clearly labelled as an estimate. They are educational, not
certification-grade, and the project never fabricates a reference figure to look more
validated than it is.

Run the checks with `pytest` (the suite includes the conservation cases).

## Equations used

ISA atmosphere, troposphere to 11 km:

```text
T = T_SL - L*h
P = P_SL * (T/T_SL)^(g0/(R*L))
rho = P/(R*T)
```

Lower stratosphere above 11 km:

```text
T = 216.65 K
P = P_11 * exp(-g0*(h-11000)/(R*T))
rho = P/(R*T)
```

Freestream:

```text
a = sqrt(gamma_air * R_air * T)
V0 = M*a
T0 = T*(1 + (gamma - 1)/2*M^2)
P0 = P*(1 + (gamma - 1)/2*M^2)^(gamma/(gamma - 1))
```

Compressor:

```text
P03 = P02 * pressure_ratio
T03s = T02 * pressure_ratio^((gamma_air - 1)/gamma_air)
T03 = T02 + (T03s - T02)/compressor_efficiency
w_c = cp_air * (T03 - T02)
```

Combustor:

```text
P04 = P03 * (1 - pressure_loss_fraction)
f = (cp_gas*T04 - cp_air*T03) / (eta_b*LHV - cp_gas*T04)
```

Turbine:

```text
(1+f)*cp_gas*(T04 - T05)*eta_mech = cp_air*(T03 - T02)
T05s = T04 - (T04 - T05)/eta_t
P05 = P04 * (T05s/T04)^(gamma_gas/(gamma_gas - 1))
```

Optional afterburner:

```text
P07 = P05 * (1 - afterburner_pressure_loss_fraction)
f_ab = (1+f_core)*cp_gas*(T07 - T05) / (eta_ab*LHV - cp_gas*T07)
f_total = f_core + f_ab
```

Nozzle:

```text
P_critical = P05 * (2/(gamma_gas+1))^(gamma_gas/(gamma_gas-1))
```

If choked, station 9 is set to Mach 1. If unchoked, the exit pressure is ambient and
the exit velocity comes from the ideal static temperature drop with nozzle efficiency.

Thrust:

```text
F_momentum = mdot_air*((1+f)*V9 - V0)
F_pressure = (P9 - P_ambient)*A9
F_net = F_momentum + F_pressure
TSFC = mdot_fuel/F_net
```

Efficiency estimates:

```text
jet_kinetic_power_change = 0.5*mdot_air*((1+f)*V9^2 - V0^2)
pressure_thrust_power = F_pressure*V0
jet_power_available = jet_kinetic_power_change + pressure_thrust_power
propulsive_power = F_net*V0
thermal_efficiency = jet_power_available/fuel_power
propulsive_efficiency = propulsive_power/jet_power_available
overall_efficiency = propulsive_power/fuel_power
```

## Install

```bash
python -m venv .venv
# Windows:  .venv\Scripts\activate
# macOS/Linux:  source .venv/bin/activate
pip install -r requirements.txt
```

Cantera (the optional real-gas dependency) is heavy and not required. If it is absent the
real-gas hot-section correction degrades gracefully and the constant-cp model is used.

## Run

From the `propulsion_lab` directory:

```bash
uvicorn app.main:app --reload
```

| What | URL |
| --- | --- |
| Frontend lab | `http://127.0.0.1:8000/lab/` |
| Interactive API docs | `http://127.0.0.1:8000/docs` |

The DAS LABS dashboard is served by FastAPI static files from `app/static/`.

## Test

```bash
pytest
```

1,407 tests. The suite covers each engine solver, off-design matching, mission integration,
the real-gas path, the cycle diagrams, the Python export, the conservation-law checks, the
certified-engine validation and its intervals, every PistonLab sub-model, the PistonLab
step-size convergence study, and the routing and accessibility floors of the phone console.

Browser tests drive the running site with Playwright, which is not a dependency of the app:

```bash
PLAYWRIGHT=/path/to/playwright node tests/e2e/research.cjs     # also home, workspace, viewers and access
```

## Links that open an engine

`/lab/?engine=cfm56`, `/piston/?engine=f136` and `/thrust/?engine=rs25` open that engine, solved. `view`, `layout`, `station`
and `units` are optional. The names are in `app/static/ds/engines.json`. What a link asks for and does not exist is reported.

## Example request

```json
{
  "altitude_m": 10000,
  "mach": 0.8,
  "mass_flow_air_kg_s": 50.0,
  "compressor_pressure_ratio": 12.0,
  "compressor_efficiency": 0.86,
  "turbine_inlet_temperature_K": 1400.0,
  "turbine_efficiency": 0.88,
  "combustor_efficiency": 0.99,
  "combustor_pressure_loss_fraction": 0.05,
  "mechanical_efficiency": 0.99,
  "nozzle_efficiency": 0.95,
  "inlet_pressure_recovery": 0.98,
  "fuel_heating_value_J_kg": 43000000.0,
  "nozzle_exit_area_m2": null,
  "include_pressure_thrust": true
}
```

## Example response

Values will vary if inputs change. A default case returns this shape:

```json
{
  "thrust_N": 36040.17,
  "thrust_kN": 36.04,
  "specific_thrust_N_per_kg_s": 720.8,
  "fuel_air_ratio": 0.02572,
  "fuel_flow_kg_s": 1.2859,
  "TSFC_kg_per_N_s": 0.00003568,
  "TSFC_kg_per_kN_hr": 128.45,
  "exit_velocity_m_s": 595.64,
  "freestream_velocity_m_s": 239.55,
  "nozzle_choked": true,
  "nozzle_exit_pressure_Pa": 93491.03,
  "ambient_pressure_Pa": 26429.7,
  "pressure_thrust_N": 17469.64,
  "momentum_thrust_N": 18570.53,
  "thermal_efficiency_estimate": 0.2143,
  "propulsive_efficiency_estimate": 0.7287,
  "overall_efficiency_estimate": 0.1561,
  "station_table": {
    "0": {
      "station": 0,
      "name": "Ambient / freestream",
      "static_temperature_K": 223.15,
      "static_pressure_Pa": 26429.7,
      "stagnation_temperature_K": 251.7,
      "stagnation_pressure_Pa": 40287.85,
      "mach": 0.8,
      "velocity_m_s": 239.55
    }
  },
  "warnings": []
}
```

## Useful endpoints

Full, always-current list at `GET /` and `GET /docs`. Highlights:

**Design point**
- `POST /simulate/turbojet` · `/turbofan` · `/turboprop` · `/ramjet` · `/scramjet`
- `POST /simulate/{engine}/sweep` — single-parameter sweep
- `POST /compare/engines`

**Off-design, maps and mission**
- `POST /simulate/turbojet/off-design` · `POST /simulate/turbofan/off-design` — returns
  iteration count and work-balance residual as solver diagnostics
- `POST /simulate/turbojet/map-match` · `POST /simulate/turbofan/map-match` — match the
  operating point onto the (synthetic) compressor / fan / HPC maps with surge margins
- `GET /maps/compressor` — synthetic compressor characteristic for the map viewer
- `POST /mission/turbojet` · `POST /mission/turbofan`

**Transient and variable geometry (turbojet + turbofan)**
- `POST /simulate/turbojet/transient` — single-spool rotor-inertia response to a throttle
  slam
- `POST /simulate/turbofan/transient` — two-spool (HP core + LP fan) response; core leads,
  fan lags, thrust follows the fan
- `POST /simulate/turbojet/variable-geometry` — VAN scheduling + AB flame-stability loop

**Emissions**
- `POST /emissions/combustor` — reactor-network NOx / CO / HC emission indices
- `POST /emissions/turbojet/lto` — engine-coupled ICAO landing–takeoff NOx (`Dp/Foo`)

**Analysis (turbojet + turbofan)**
- `POST /optimize/turbojet` · `POST /optimize/turbofan` — NSGA-II Pareto front of
  competing design objectives
- `POST /analyze/turbojet/sensitivity` · `POST /analyze/turbofan/sensitivity` — tornado
  rank of each design input's impact on a chosen metric

**Profiles, presets, exports**
- `POST /simulate/turbojet/from-profile`
- `POST /simulate/{engine_type}/from-preset/{preset_name}`
- `POST /reports/{engine_type}/pdf` — branded PDF report
- `POST /export/python` — stdlib-only Python API-client script
- `GET /presets`

**Launch / runtime config**
- `GET /config` — browser-safe runtime config (environment, app version, browser Sentry
  DSN, Plausible domain). Empty in development so no third party is contacted.

## Graphs and reports

The `/lab/` frontend has a `Graphs & Reports` tab with:

- Station stagnation temperature
- Station stagnation pressure
- T-s diagram with process labels
- P-v diagram
- Sweep thrust
- Sweep TSFC
- Efficiency estimates
- Momentum and pressure thrust breakdown

The `Download PDF` button calls `POST /reports/turbojet/pdf` with the current input
deck and returns a branded DAS LABS performance report with input summary, station
table, warnings, assumptions, and educational disclaimer.

The dashboard station table includes total/static temperature and pressure, Mach,
velocity, notes, row hover highlighting, and CSV export.

The compare tab runs all five engine families side-by-side at their own design points
and includes a thrust↔TSFC essay explaining the trade for each engine type with named
real engines (J58, CFM56, GTF, Trent XWB, PW127, AE2100, D-21, X-43A) and concrete
"try this in PropulsionLab" nudges. It does not claim manufacturer-level validation
of any preset.

## Inlet area mass flow

By default, air mass flow is a direct input. For inlet sizing experiments, enable
`use_inlet_area_mass_flow` and provide `inlet_capture_area_m2`. The model estimates:

```text
mdot_air = rho_ambient * V0 * inlet_capture_area
```

This is a first-order capture-area estimate, not an inlet distortion or boundary-layer
model.

## Custom jet profiles

The frontend can save custom jet profiles in browser local storage. The backend also
accepts one-off custom profile simulations with `POST /simulate/turbojet/from-profile`.
Profiles are not persisted on the server yet.

```json
{
  "name": "My Custom Reheat Jet",
  "engine_type": "afterburning_turbojet",
  "default_inputs": {
    "engine_variant": "afterburning_turbojet",
    "altitude_m": 6000,
    "mach": 0.85,
    "mass_flow_air_kg_s": 42,
    "compressor_pressure_ratio": 10,
    "turbine_inlet_temperature_K": 1350,
    "afterburner_exit_temperature_K": 1800
  }
}
```

## Example sweep request

```json
{
  "base_input": {
    "altitude_m": 10000,
    "mach": 0.8,
    "mass_flow_air_kg_s": 50,
    "compressor_pressure_ratio": 12,
    "turbine_inlet_temperature_K": 1400
  },
  "sweep_parameter": "compressor_pressure_ratio",
  "values": [6, 10, 14, 18]
}
```

## My first study

Use the frontend lab at `http://127.0.0.1:8000/lab/`.

1. Choose the `PLab-01 Student Turbojet` preset.
2. Run the baseline simulation and record `thrust_kN` and `TSFC_kg_per_kN_hr`.
3. Run a sweep with:

```json
{
  "sweep_parameter": "compressor_pressure_ratio",
  "values": [6, 8, 10, 12, 14, 16]
}
```

4. Compare how thrust and TSFC change as compressor pressure ratio rises.

Conclusion template to rewrite:

```text
In my first PropulsionLab study, increasing compressor pressure ratio from __ to __ made thrust __ and TSFC __. The nozzle was __ across the cases. My explanation is that the compressor raised the core pressure and temperature before combustion, changing the available nozzle expansion and fuel required for the selected turbine inlet temperature.
```

## Deployment

Production artifacts (Docker, Fly.io, Gunicorn/Uvicorn) and a step-by-step guide live in
[`DEPLOY.md`](DEPLOY.md). The production image deliberately excludes Cantera to stay light;
the real-gas path degrades gracefully without it.

**Launch-time env vars** (set as Fly secrets before the first prod deploy):

```bash
fly secrets set \
  APP_ENVIRONMENT=production \
  SENTRY_DSN=<server DSN>          \   # backend error monitoring
  SENTRY_DSN_BROWSER=<browser DSN> \   # frontend error monitoring
  PLAUSIBLE_DOMAIN=<your domain>   \   # cookieless pageview analytics
  SENTRY_ENVIRONMENT=production
```

The server-side `SENTRY_DSN` is read at module import; the browser-side `SENTRY_DSN_BROWSER`
is served via `/config` and read by the prod-gated `launch.js`. Both are no-ops in
development and never load a third-party script unless their env var is set.

## Roadmap

See [`ROADMAP.md`](ROADMAP.md) for the full list. In short, the following are now in
place: the five engine families, off-design matching with solver diagnostics, synthetic
compressor / turbine maps with map matching (turbojet + turbofan), mission integration,
two-spool turbofan transient (in addition to the single-spool turbojet transient),
variable-area nozzle scheduling + afterburner flame-stability loop, bleed + HPT cooling
fractions, the optional **whole-cycle** real-gas variable-cp correction, reactor-network
combustor emissions (NOx / CO + ICAO LTO), NSGA-II multi-objective design optimisation
(turbojet + turbofan), tornado sensitivity (turbojet + turbofan), the inverse cycle
solver, a methodology / limitations page, the reporting/export tooling, and the
production launch infrastructure (Plausible + Sentry, env-var gated).

The sibling **PistonLab** is live. It solves the closed cycle crank angle by crank angle
for petrol, diesel and ethanol, with Wiebe heat release, two-zone (burned and unburned)
combustion with knock warnings, Woschni wall heat transfer, friction, pumping work,
turbocharging with exhaust back-pressure, residual gas, and a real-gas cycle. It has a
step-by-step custom engine builder, a dyno sweep, and a live engine animation drawn from
the solver's own trace. Its integration step is exposed and checked: a convergence study
halves the step across a ladder and reports the observed order, which comes out at about
first order, as the march should.

The **phone console** at `/m` is a separate thin client on the same solver, not a squeezed
desktop page. Phones in either orientation are routed to it; `?nomobile=1` opts out.

A **cloud-CFD control plane** (job state machine, mesh spec, pluggable solver runner
with a local quasi-1D mock; `app/cfd.py`) is scaffolded but **gated off** — its
`/cfd/*` endpoints only appear when `ENABLE_CFD=1`, so it ships dark and adds nothing
to the public launch surface. Wiring the production runner (containerised SU2/OpenFOAM
on AWS Batch) is future work.

## License

Released under the [MIT License](LICENSE).
