"""FastAPI application for the PropulsionLab backend MVP."""

from __future__ import annotations

import json
import os
from dataclasses import replace
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import Body, FastAPI, HTTPException, Response
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from app.model_status import status as model_status, sweep_status
from app.piston_feasibility import FeasibilityReport, analyse as analyse_feasibility
from app import benchmarks, seo
from app.engine_core import accuracy
from app.schemas_report import ReportInput
from app.study_report import build as study_report_builder
from app.version import APP_VERSION
from app.schemas_rocket import (
    ThrustElectricInput,
    ThrustElectricOutput,
    run_electric,
    electric_gallery,
    ThrustHybridInput,
    ThrustHybridOutput,
    run_hybrid,
    hybrid_catalogue,
    hybrid_gallery,
    ThrustSolidInput,
    ThrustSolidOutput,
    run_solid,
    solid_catalogue,
    solid_gallery,
    ThrustSimulateInput,
    ThrustSimulateOutput,
    ThrustSweepInput,
    ThrustSweepOutput,
    gallery as thrust_gallery,
    propellant_catalogue,
    run_thrust_simulation,
    run_thrust_sweep,
)
from starlette.middleware.gzip import GZipMiddleware
from pydantic import BaseModel, ValidationError

# Optional error monitoring. Active only when SENTRY_DSN is set at runtime *and*
# sentry-sdk is installed; otherwise it no-ops, so dev and test runs are
# unaffected and no third party is contacted without an explicit DSN.
_SENTRY_DSN = os.environ.get("SENTRY_DSN")
if _SENTRY_DSN:
    try:
        import sentry_sdk

        sentry_sdk.init(
            dsn=_SENTRY_DSN,
            traces_sample_rate=float(os.environ.get("SENTRY_TRACES_SAMPLE_RATE", "0.1")),
            environment=os.environ.get("SENTRY_ENVIRONMENT", "production"),
        )
    except ImportError:  # pragma: no cover - sentry-sdk absent in dev/test
        pass

from app.engine_core.advanced_cycles import (
    simulate_ramjet_cycle,
    simulate_scramjet_cycle,
    simulate_turbofan_cycle,
    simulate_turboprop_cycle,
)
from app.engine_core.mission import (
    MissionLeg,
    fly_turbofan_mission,
    fly_turbojet_mission,
)
from app.engine_core.off_design import (
    calibrate_turbofan_reference,
    calibrate_turbojet_reference,
    solve_turbofan_off_design,
    solve_turbojet_off_design,
)
from app.engine_core.emissions import (
    ICAO_LTO_MODES,
    LTOModePoint,
    combustor_emissions,
    icao_lto_nox,
)
from app.engine_core.optimization import (
    TurbofanDesignProblem,
    TurbojetDesignProblem,
    nsga2,
)
from app.engine_core.sensitivity import turbofan_sensitivity, turbojet_sensitivity
from app.engine_core.transient import (
    calibrate_spool_reference,
    simulate_spool_transient,
    step_throttle_schedule,
)
from app.engine_core.turbofan_transient import (
    calibrate_two_spool_reference,
    simulate_two_spool_transient,
)
from app.engine_core.turbofan_transient import step_throttle_schedule as step_two_spool_schedule
from app.cfd import CFDCase, cfd_enabled, service as cfd_service
from app.engine_core.compressor_maps import synthetic_compressor_map
from app.engine_core.map_matching import (
    default_maps_for_reference,
    match_turbojet_on_maps,
)
from app.engine_core.turbojet_matching import match_turbojet, prepare_design as prepare_matching_design
from app.engine_core.turbofan_matching import match_turbofan, prepare_turbofan_design
from app.engine_core.turbofan_map_matching import (
    default_maps_for_turbofan,
    match_turbofan_on_maps,
)
from app.engine_core.variable_geometry import variable_geometry_analysis
from app.engine_core.turbofan import TurbofanCycleInputs
from app.engine_core.turbojet import simulate_turbojet_cycle
from app.engine_core.types import CycleCalculationError
from app.engine_core.validation import (
    ASSUMPTIONS as VALIDATION_ASSUMPTIONS,
)
from app.engine_core.validation import (
    load_cases as load_validation_cases,
)
from app.engine_core.validation import (
    run_all as run_validation,
)
from app.engine_core.validation import (
    summarise as summarise_validation,
)
from app.engine_core.validation import turbine_inlet_temperature_for
from app.python_export import generate_python_script
from app.reporting import build_turbojet_pdf_report
from app.schemas_inverse import (
    InverseCatalogueOutput,
    InverseSolveInput,
    InverseSolveOutput,
    inverse_catalogue,
    run_inverse_solve,
)
from app.schemas_validation import (
    CompareInput,
    ValidationCaseOutput,
    ValidationReportOutput,
    ValidationSummaryOutput,
)
from app.schemas_piston import (
    ConvergenceReportOutput,
    PistonSimulateInput,
    PistonSimulateOutput,
    PistonSweepInput,
    PistonSweepOutput,
    run_piston_convergence,
    run_piston_simulation,
    run_piston_sweep,
)
from app.schemas import (
    AdvancedEngineOutput,
    AdvancedEngineSweepOutput,
    AdvancedEngineType,
    AdvancedSweepCaseOutput,
    AdvancedSweepSummary,
    CustomJetProfileInput,
    CustomJetProfileSimulationOutput,
    EngineComparisonCase,
    EngineComparisonInput,
    EngineComparisonOutput,
    MapMatchInput,
    MissionOutput,
    OffDesignEnvelopeOutput,
    OffDesignGridInput,
    OffDesignPointOutput,
    OffDesignSummary,
    PythonExportInput,
    AxialEmissionPoint,
    EmissionsInput,
    EmissionsOutput,
    LTOModeOutput,
    ParetoPoint,
    CFDJobOutput,
    CFDResultOutput,
    CFDSubmitInput,
    TurbojetLTOInput,
    TurbojetLTOOutput,
    TurbojetOptimizeInput,
    TurbojetOptimizeOutput,
    TurbojetSensitivityInput,
    TurbojetSensitivityOutput,
    TurbofanSensitivityInput,
    TurbofanOptimizeInput,
    TurbofanTransientInput,
    TurbojetTransientInput,
    TurbojetTransientOutput,
    TurbofanMapMatchInput,
    VariableGeometryInput,
    TurbofanMissionInput,
    TurbojetMissionInput,
    RamjetInput,
    RamjetSweepInput,
    ScramjetInput,
    ScramjetSweepInput,
    TurbofanInput,
    TurbofanOffDesignInput,
    TurbofanSweepInput,
    TurbojetInput,
    TurbojetOffDesignInput,
    TurbojetOutput,
    TurbojetOverrideInput,
    TurbojetSweepCaseOutput,
    TurbojetSweepInput,
    TurbojetSweepOutput,
    TurbojetSweepSummary,
    TurbopropInput,
    TurbopropSweepInput,
)

MAX_ENVELOPE_POINTS = 400

PRESETS_PATH = Path(__file__).resolve().parent / "data" / "engine_presets.json"
STATIC_PATH = Path(__file__).resolve().parent / "static"

app = FastAPI(
    title="PropulsionLab API",
    version=APP_VERSION,
    description=(
        "Educational station-based gas-turbine and ramjet cycle simulation. "
        "Includes a mature turbojet model plus dedicated turbofan, turboprop, "
        "ramjet, and scramjet preliminary-design solvers, with sweeps and "
        "side-by-side comparison."
    ),
)
# The old Blender-model viewer is replaced by the JetLab 3D page; old links and bookmarks land on the same engine
# family there. Registered before the /lab mount so it wins over the static file.
_VIEWER3D_ENGINE = {"turbofan": "cfm56", "turbojet": "j85", "turboprop": "turboprop", "ramjet": "ramjet", "scramjet": "scramjet"}


@app.get("/lab/viewer3d.html", include_in_schema=False)
def viewer3d_moved(engine: str = "turbofan") -> RedirectResponse:
    """Send the retired 3D viewer to the JetLab 3D page."""

    return RedirectResponse(f"/jet/3d/#g={_VIEWER3D_ENGINE.get(engine, 'cfm56')}", status_code=301)


app.mount("/lab", StaticFiles(directory=STATIC_PATH, html=True), name="lab")

# Nothing compressed responses before this: three.module.js alone was leaving
# the server as 1,272,972 bytes with no content-encoding, and the Fly proxy does
# not compress on our behalf. Text assets lose roughly three quarters of their
# size here. 500 bytes is the usual floor, below which the gzip header costs
# more than the saving; already-compressed replies are skipped by the middleware
# itself, and it honours the client's Accept-Encoding rather than assuming.
app.add_middleware(GZipMiddleware, minimum_size=500)


@app.middleware("http")
async def cache_control(request, call_next):
    """Stop browsers serving stale HTML.

    HTML documents are served with ``no-cache`` so the browser always
    revalidates them (cheap — the ETag means a 304 when unchanged). That
    guarantees a returning visitor always gets the *current* HTML, and thus
    the *current* ``styles.css?v=...`` / ``app.js?v=...`` token, instead of a
    cached page that points at a stale, broken stylesheet.

    Versioned static assets (.css/.js/.png with a ``?v=`` query) are safe to
    cache for a long time because their URL changes whenever the file does, so
    they get a 1-year immutable cache. Everything else is left untouched.
    """

    response = await call_next(request)
    path = request.url.path
    if path.endswith(".html") or path in ("/", "/lab", "/lab/", "/pro", "/pro/",
                                          "/piston", "/piston/", "/piston/3d", "/piston/3d/",
                                          "/jet/3d", "/jet/3d/",
                                          "/thrust", "/thrust/", "/thrust/3d", "/thrust/3d/", "/thrust/3d/motors", "/thrust/3d/motors/",
                                          "/m", "/m/",
                                          "/privacy", "/privacy/",
                                          "/inverse", "/inverse/",
                                          "/validation", "/validation/", "/research", "/research/", "/learn", "/learn/",
                                          "/documentation", "/documentation/", "/changelog", "/changelog/"):
        response.headers["Cache-Control"] = "no-cache, must-revalidate"
    elif request.url.query.startswith("v=") and path.rsplit(".", 1)[-1] in (
        "css", "js", "png", "jpg", "jpeg", "svg", "webp", "mp4", "woff", "woff2", "ico"
    ):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


@app.get("/pro", include_in_schema=False)
@app.get("/pro/", include_in_schema=False)
def pro_stub() -> FileResponse:
    """Serve the PropulsionLab Pro teaser page at a clean /pro/ URL."""

    return FileResponse(STATIC_PATH / "pro" / "index.html")


@app.get("/m", include_in_schema=False)
@app.get("/m/", include_in_schema=False)
def mobile_console() -> FileResponse:
    """Serve the PropulsionLab mobile console at a clean /m URL.

    This is a ground-up phone build (its own HTML/CSS/JS under static/m/),
    not a responsive squeeze of the desktop console. It is a thin client on the
    same SI solver: it POSTs to /simulate/<engine> and /simulate/<engine>/sweep
    and reuses the same unit-display layer. Desktop visitors who land here get a
    link back to the full console; phones hitting /lab are redirected here.
    """

    return FileResponse(STATIC_PATH / "m" / "index.html")


@app.get("/inverse", include_in_schema=False)
@app.get("/inverse/", include_in_schema=False)
def inverse_page() -> FileResponse:
    """Serve the gas-path analysis page at a clean /inverse/ URL."""

    return FileResponse(STATIC_PATH / "inverse.html")


@app.get("/validation", include_in_schema=False)
@app.get("/validation/", include_in_schema=False)
def validation_page() -> FileResponse:
    """Serve the certified-engine validation report at a clean /validation/ URL."""

    return FileResponse(STATIC_PATH / "validation.html")


@app.get("/research/", include_in_schema=False)
@app.get("/research", include_in_schema=False)
def research_page() -> FileResponse:
    """Studies saved in this browser, the datasets and the sources."""

    return FileResponse(STATIC_PATH / "research.html")


@app.get("/learn/", include_in_schema=False)
@app.get("/learn", include_in_schema=False)
def learn_page() -> FileResponse:
    """Guided exercises that run on the site's own solvers."""

    return FileResponse(STATIC_PATH / "learn.html")


@app.get("/documentation/", include_in_schema=False)
@app.get("/documentation", include_in_schema=False)
def documentation_page() -> FileResponse:
    return FileResponse(STATIC_PATH / "documentation.html")


@app.get("/changelog/", include_in_schema=False)
@app.get("/changelog", include_in_schema=False)
def changelog_page() -> FileResponse:
    return FileResponse(STATIC_PATH / "changelog.html")


@app.get("/validation/benchmarks", tags=["validation"])
def validation_benchmarks() -> dict[str, Any]:
    """Every comparison and check for the three labs, with its cases, statistics, assumptions and sources.

    Solving them takes about 20 seconds, so these are saved results; a test re-solves each one and compares.
    """

    return {**benchmarks.saved(), "kinds": benchmarks.KINDS, "references": benchmarks.references()["references"]}


@app.get("/validation/benchmarks/{benchmark_id}.csv", tags=["validation"])
def validation_benchmark_csv(benchmark_id: str) -> Response:
    """One comparison as CSV, unrounded, with its source and licence at the top."""

    rec = benchmarks.find(benchmark_id)
    if rec is None:
        raise HTTPException(status_code=404, detail=f"There is no benchmark called {benchmark_id!r}. The list is at /validation/benchmarks.")
    return Response(benchmarks.as_csv(rec), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="daslabs-{benchmark_id}.csv"'})


@app.post("/validation/compare", tags=["validation"])
def validation_compare(body: CompareInput) -> dict[str, Any]:
    """Statistics for your own reference and predicted values: the same calculation the validation page uses.

    Signed and absolute percentage errors are different numbers with different names; both are returned."""

    cases = [{"id": str(i), **c.model_dump()} for i, c in enumerate(body.cases)]
    return {"statistics": accuracy.agreement(cases, near_zero=body.near_zero), "names": accuracy.NAMES,
            "cases": [{**c, "percent": accuracy.percentage_error(c["reference"], c["predicted"], body.near_zero)} for c in cases]}


@app.get("/references", tags=["validation"])
def reference_registry() -> dict[str, Any]:
    """Every source the platform names, what it is used for, and how far it has been checked."""

    return benchmarks.references()


@app.get("/validation/report", response_model=ValidationReportOutput, tags=["validation"])
def validation_report(level: int = 0) -> ValidationReportOutput:
    """Run the solver against 26 certified engines and report the disagreement.

    Computed live from the same solver the console calls, so the published
    figures cannot drift from the physics. Reference values come from the ICAO
    Aircraft Engine Emissions Databank; each case keeps its ICAO engine UID.
    """

    if level not in (0, 1):
        raise HTTPException(status_code=400, detail="level must be 0 (constant cp) or 1 (variable properties).")
    library = load_validation_cases()
    results = run_validation(level)
    tit_by_uid = {
        c["icao_uid"]: turbine_inlet_temperature_for(c["overall_pressure_ratio"])
        for c in library["cases"]
    }
    return ValidationReportOutput(
        summary=ValidationSummaryOutput(**summarise_validation(results)),
        fidelity_level=level,
        cases=[
            ValidationCaseOutput(
                icao_uid=r.icao_uid,
                name=r.name,
                manufacturer=r.manufacturer,
                bypass_ratio=r.bypass_ratio,
                overall_pressure_ratio=r.overall_pressure_ratio,
                turbine_inlet_temperature_K=tit_by_uid[r.icao_uid],
                reference_tsfc_kg_per_N_s=r.reference_tsfc,
                predicted_tsfc_kg_per_N_s=r.predicted_tsfc,
                error_percent=r.error_percent,
            )
            for r in results
        ],
        assumptions={k: float(v) for k, v in VALIDATION_ASSUMPTIONS.items()},
        validated_quantity=(
            "Thrust-specific fuel consumption at the certified sea-level-static "
            "takeoff rating."
        ),
        not_validated=(
            "Absolute thrust. It scales with air mass flow, which the databank "
            "does not publish; back-solving mass flow from rated thrust would "
            "make the comparison circular. TSFC is very nearly mass-flow "
            "independent, so it is the honest figure of merit."
        ),
        primary_source=library["primary_source"],
        intermediary_source=library["intermediary_source"],
        source_note=library["source_note"],
    )


@app.get("/inverse/catalogue", response_model=InverseCatalogueOutput, tags=["inverse"])
def inverse_catalogue_endpoint() -> InverseCatalogueOutput:
    """What the inverse solver can measure and what it can solve for."""

    return inverse_catalogue()


@app.post("/inverse/solve", response_model=InverseSolveOutput, tags=["inverse"])
def inverse_solve(payload: InverseSolveInput) -> InverseSolveOutput:
    """Recover hidden engine parameters from observable telemetry.

    Gas-path analysis: given what can be measured on a real engine — thrust,
    fuel flow, gas-path temperatures — solve for what cannot, such as component
    efficiencies and lost pressure ratio. The response carries per-parameter
    uncertainty and an identifiability verdict, because an inverse problem can
    return a perfect-looking fit that means nothing.
    """

    try:
        return run_inverse_solve(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/piston", include_in_schema=False)
@app.get("/piston/", include_in_schema=False)
def piston_lab() -> FileResponse:
    """Serve the PistonLab reciprocating-engine console at a clean /piston/ URL.

    PistonLab is the DAS LABS sibling to PropulsionLab: a crank-angle-resolved
    reciprocating-engine cycle solver. Launched and linked from the portal.
    """

    return FileResponse(STATIC_PATH / "piston" / "index.html")


@app.get("/piston/3d", include_in_schema=False)
@app.get("/piston/3d/", include_in_schema=False)
def piston_3d() -> FileResponse:
    """Serve the PistonLab 3D engine page (built from teardown/pistonlab-3d)."""

    return FileResponse(STATIC_PATH / "piston" / "3d" / "index.html")


@app.get("/jet/3d", include_in_schema=False)
@app.get("/jet/3d/", include_in_schema=False)
def jet_3d() -> FileResponse:
    """Serve the JetLab 3D engine page (built from teardown/jetlab-3d)."""

    return FileResponse(STATIC_PATH / "jet" / "3d" / "index.html")


# ThrustLab (rocket engines). Out of the public API schema until launch, as PistonLab was (THRUSTLAB_PLAN.md).
@app.get("/thrust", include_in_schema=False)
@app.get("/thrust/", include_in_schema=False)
def thrust_lab() -> FileResponse:
    """Serve the ThrustLab console."""

    return FileResponse(STATIC_PATH / "thrust" / "index.html")


@app.get("/thrust/3d", include_in_schema=False)
@app.get("/thrust/3d/", include_in_schema=False)
def thrust_3d() -> FileResponse:
    """Serve the ThrustLab 3D engine page (built from teardown/thrustlab-3d)."""

    return FileResponse(STATIC_PATH / "thrust" / "3d" / "index.html")


@app.get("/thrust/3d/motors", include_in_schema=False)
@app.get("/thrust/3d/motors/", include_in_schema=False)
def thrust_3d_motors() -> FileResponse:
    """Serve the ThrustLab 3D motors page: solid, hybrid and electric (built from teardown/thrustlab-motors-3d)."""

    return FileResponse(STATIC_PATH / "thrust" / "3d" / "motors" / "index.html")


@app.post("/thrust/simulate", response_model=ThrustSimulateOutput, include_in_schema=False)
def thrust_simulate(payload: ThrustSimulateInput) -> ThrustSimulateOutput:
    """Rate one liquid rocket engine: chamber, nozzle, cycle, and performance from sea level to vacuum."""

    try:
        return run_thrust_simulation(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/thrust/sweep", response_model=ThrustSweepOutput, include_in_schema=False)
def thrust_sweep(payload: ThrustSweepInput) -> ThrustSweepOutput:
    """Sweep mixture ratio, chamber pressure or area ratio; points that fail say why."""

    return run_thrust_sweep(payload)


@app.get("/thrust/propellants", include_in_schema=False)
def thrust_propellants() -> dict:
    """The propellant pairs ThrustLab's chemistry tables cover, and their ranges."""

    return propellant_catalogue()


@app.post("/thrust/solid", response_model=ThrustSolidOutput, include_in_schema=False)
def thrust_solid(payload: ThrustSolidInput) -> ThrustSolidOutput:
    """Burn a solid motor: grain burn-back, chamber pressure and thrust from ignition to burnout."""

    try:
        return run_solid(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/thrust/solid/propellants", include_in_schema=False)
def thrust_solid_propellants() -> dict:
    """The solid propellants and their published burn-rate and performance parameters."""

    return solid_catalogue()


@app.get("/thrust/solid/presets", include_in_schema=False)
def thrust_solid_presets() -> list[dict]:
    """Solid motors: the Shuttle SRB (checked against its published figures) and two hobby-scale motors."""

    return solid_gallery()


@app.post("/thrust/hybrid", response_model=ThrustHybridOutput, include_in_schema=False)
def thrust_hybrid(payload: ThrustHybridInput) -> ThrustHybridOutput:
    """Burn a hybrid motor: port growth, O/F shift, chamber pressure and thrust."""

    try:
        return run_hybrid(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/thrust/hybrid/fuels", include_in_schema=False)
def thrust_hybrid_fuels() -> dict:
    """Hybrid fuels and their regression constants."""

    return hybrid_catalogue()


@app.get("/thrust/hybrid/presets", include_in_schema=False)
def thrust_hybrid_presets() -> list[dict]:
    """Representative hybrid motors."""

    return hybrid_gallery()


@app.post("/thrust/electric", response_model=ThrustElectricOutput, include_in_schema=False)
def thrust_electric(payload: ThrustElectricInput) -> ThrustElectricOutput:
    """Rate an ion or Hall thruster, and the delta-v it gives a spacecraft."""

    try:
        return run_electric(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/thrust/electric/presets", include_in_schema=False)
def thrust_electric_presets() -> list[dict]:
    """Ion and Hall thrusters at published operating points."""

    return electric_gallery()


@app.get("/thrust/presets", include_in_schema=False)
def thrust_presets() -> list[dict]:
    """Real engines: the inputs ThrustLab is given and the published figures it is checked against."""

    return thrust_gallery()


@app.post("/piston/simulate", response_model=PistonSimulateOutput, tags=["piston"])
def piston_simulate(payload: PistonSimulateInput) -> PistonSimulateOutput:
    """Run one PistonLab crank-angle cycle. SI in, SI out.

    The physics is the source-of-truth solver in ``app/engine_core/piston``;
    this just wraps it for the browser and for anyone calling the API directly.
    """

    try:
        return run_piston_simulation(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/piston/sweep", response_model=PistonSweepOutput, tags=["piston"])
def piston_sweep(payload: PistonSweepInput) -> PistonSweepOutput:
    """Sweep one PistonLab parameter (e.g. rpm for a dyno curve)."""

    try:
        return run_piston_sweep(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/piston/feasibility", response_model=FeasibilityReport, tags=["piston"])
def piston_feasibility(payload: PistonSimulateInput) -> FeasibilityReport:
    """Judge whether this engine could be built, and what the smallest fix is.

    Checks the solved engine against stated design envelopes (piston speed,
    peak pressure, BMEP, knock, smoke, exhaust temperature, rate of pressure
    rise, breathing, friction, boost), cures each failure with the smallest
    change to one design lever found by bisecting the solver, re-solves after
    each, and returns the proof sweeps and a relative build and fuel cost for
    the engine before and after.
    """

    try:
        return analyse_feasibility(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/piston/convergence", response_model=ConvergenceReportOutput, tags=["piston"])
def piston_convergence(payload: PistonSimulateInput) -> ConvergenceReportOutput:
    """Re-solve this engine down a refinement ladder and report grid independence.

    A printed number is only meaningful if it belongs to the engine rather than
    to the step size used to integrate it. This runs the same operating point at
    successively halved crank-angle steps and reports how far the answer
    actually moves, the observed order of convergence, and the coarsest step
    that still meets tolerance — so the discretisation error is visible instead
    of taken on trust.
    """

    try:
        return run_piston_convergence(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def load_engine_presets() -> dict[str, Any]:
    """Load bundled educational engine presets from JSON."""

    with PRESETS_PATH.open("r", encoding="utf-8") as preset_file:
        return json.load(preset_file)


def find_preset(preset_name: str) -> dict[str, Any]:
    """Find a preset by case-insensitive name."""

    normalized_name = preset_name.casefold()
    for preset in load_engine_presets()["presets"]:
        if preset["name"].casefold() == normalized_name:
            return preset
    raise HTTPException(status_code=404, detail=f"Preset '{preset_name}' was not found.")


def run_turbojet_simulation(inputs: TurbojetInput) -> TurbojetOutput:
    """Run the core solver and translate calculation errors to API errors."""

    try:
        result = simulate_turbojet_cycle(inputs.to_cycle_inputs())
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    # The design-point turbojet is Level 0 (per-component constant gamma). The
    # optional real_gas block is a side calculation; the headline numbers are
    # still Level 0. Level 1 is POST /simulate/turbojet/fidelity-compare.
    result["model_status"] = model_status(
        "PropulsionLab", "turbojet design point: calorically perfect gas, ideal-gas components", 0, validation="uncompared")
    return TurbojetOutput.model_validate(result)


@app.get("/", include_in_schema=False)
def portal() -> FileResponse:
    """DAS LABS portal — choose between PropulsionLab and PistonLab (coming soon)."""

    return FileResponse(STATIC_PATH / "portal.html")


@app.get("/privacy", include_in_schema=False)
@app.get("/privacy/", include_in_schema=False)
def privacy() -> FileResponse:
    """Privacy policy — what is and is not collected, who processes the data."""

    return FileResponse(STATIC_PATH / "privacy.html")


@app.get("/robots.txt", include_in_schema=False)
def robots_txt() -> Response:
    """Crawl rules: everything public is open; API docs, config, CFD jobs and solver endpoints are not."""

    return Response(seo.ROBOTS, media_type="text/plain")


@app.get("/sitemap.xml", include_in_schema=False)
def sitemap_xml() -> Response:
    """The public pages, each at its canonical address (app/seo.py)."""

    return Response(seo.sitemap_xml(), media_type="application/xml")


@app.get("/favicon.ico", include_in_schema=False)
def favicon_ico() -> FileResponse:
    """Browser-default favicon path. The HTML pages already link the
    favicon explicitly under /lab/favicon.ico; this root route covers
    browsers that fall back to /favicon.ico anyway (e.g. when no link
    tag is present on a sub-path or an API response)."""

    return FileResponse(STATIC_PATH / "favicon.ico", media_type="image/x-icon")


@app.get("/config", include_in_schema=False)
def public_config() -> dict[str, Any]:
    """Public runtime configuration read by the frontend on boot.

    Returns only values that are safe to expose in a browser:
      * ``environment``        — "production" | "development" (drives gating)
      * ``sentry_dsn``         — Sentry browser DSN (DSNs are public by Sentry's
                                 own design; gated to prod by env vars)
      * ``plausible_domain``   — Plausible site domain (also public)
      * ``app_version``        — for tagging events

    Anything sensitive (API keys, write tokens) MUST NOT be returned here. The
    backend keeps its own SENTRY_DSN env var separately (initialised at import).
    """

    env = os.environ.get("APP_ENVIRONMENT", "development")
    return {
        "environment": env,
        "app_version": APP_VERSION,
        "sentry_dsn": os.environ.get("SENTRY_DSN_BROWSER", "") if env == "production" else "",
        "sentry_traces_sample_rate": float(
            os.environ.get("SENTRY_BROWSER_TRACES_SAMPLE_RATE", "0.1")
        ),
        "plausible_domain": os.environ.get("PLAUSIBLE_DOMAIN", "") if env == "production" else "",
    }


@app.get("/api")
def root() -> dict[str, Any]:
    """Return API metadata and discoverable endpoints."""

    return {
        "project": "PropulsionLab",
        "version": APP_VERSION,
        "available_endpoints": [
            "GET /",
            "GET /lab",
            "GET /presets",
            "POST /simulate/turbojet",
            "POST /simulate/turbojet/sweep",
            "POST /simulate/turbojet/off-design",
            "POST /simulate/turbojet/map-match",
            "POST /simulate/turbojet/map-match-full",
            "POST /simulate/turbofan/map-match",
            "POST /simulate/turbojet/variable-geometry",
            "POST /simulate/turbojet/from-profile",
            "POST /simulate/turbofan",
            "POST /simulate/turbofan/sweep",
            "POST /simulate/turbofan/off-design",
            "POST /mission/turbojet",
            "POST /mission/turbofan",
            "POST /emissions/combustor",
            "POST /emissions/turbojet/lto",
            "POST /optimize/turbojet",
            "POST /optimize/turbofan",
            "POST /analyze/turbojet/sensitivity",
            "POST /analyze/turbofan/sensitivity",
            "POST /simulate/turbojet/transient",
            "POST /simulate/turbofan/transient",
            "POST /export/python",
            "GET /maps/compressor",
            "POST /simulate/turboprop",
            "POST /simulate/turboprop/sweep",
            "POST /simulate/ramjet",
            "POST /simulate/ramjet/sweep",
            "POST /simulate/scramjet",
            "POST /simulate/scramjet/sweep",
            "POST /compare/engines",
            "POST /reports/turbojet/pdf",
            "POST /reports/{engine_type}/pdf",
            "POST /simulate/turbojet/from-preset/{preset_name}",
            "POST /simulate/{engine_type}/from-preset/{preset_name}",
        ],
    }


# ---------------------------------------------------------------------------
# Turbojet (preserved)
# ---------------------------------------------------------------------------


@app.post("/simulate/turbojet", response_model=TurbojetOutput)
def simulate_turbojet(inputs: TurbojetInput) -> TurbojetOutput:
    """Simulate the v1 educational turbojet cycle."""

    return run_turbojet_simulation(inputs)


@app.post("/simulate/turbojet/fidelity-compare")
def simulate_turbojet_fidelity_compare(inputs: TurbojetInput) -> dict[str, Any]:
    """Level 0 (constant cp) and Level 1 (NASA-polynomial variable properties) for the same inputs.

    Level 1 needs no Cantera, so it runs the same on the hosted site as locally. It refuses features it does not
    model yet (afterburner, inlet-area mass flow, equilibrium combustion) with a 400 rather than ignoring them."""

    from app.engine_core.thermo.cycle_l1 import compare_levels

    try:
        return compare_levels(inputs.to_cycle_inputs())
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/simulate/ramjet/fidelity-compare")
def simulate_ramjet_fidelity_compare(inputs: RamjetInput) -> dict[str, Any]:
    """Ramjet Level 0 (constant cp) and Level 1 (NASA-polynomial variable properties) for the same inputs.

    Level 1 refuses a convergent-divergent nozzle and equilibrium combustion with a 400 rather than ignoring them."""

    from app.engine_core.thermo.ramjet_l1 import compare_ramjet_levels

    try:
        out = compare_ramjet_levels(inputs)
    except (CycleCalculationError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    l1 = out["level1"]
    out["model_status"] = model_status(
        "PropulsionLab", "ramjet design point: variable-property ideal gas, frozen complete-combustion products", 1,
        validation="uncompared", invalid_reason=l1["invalid_reason"])
    return out


@app.post("/simulate/turboprop/fidelity-compare")
def simulate_turboprop_fidelity_compare(inputs: TurbopropInput) -> dict[str, Any]:
    """Turboprop Level 0 (constant cp) and Level 1 (NASA-polynomial variable properties) for the same inputs.

    Level 1 refuses equilibrium combustion with a 400 rather than ignoring it."""

    from app.engine_core.thermo.turboprop_l1 import compare_turboprop_levels

    try:
        out = compare_turboprop_levels(inputs)
    except (CycleCalculationError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    out["model_status"] = model_status(
        "PropulsionLab", "turboprop design point: variable-property ideal gas, frozen complete-combustion products", 1,
        validation="uncompared", invalid_reason=out["level1"]["invalid_reason"])
    return out


@app.post("/simulate/turbofan/fidelity-compare")
def simulate_turbofan_fidelity_compare(inputs: TurbofanInput) -> dict[str, Any]:
    """Separate-flow turbofan Level 0 (constant cp) and Level 1 (NASA-polynomial variable properties).

    Level 1 refuses mixed exhaust, afterburner, third stream and equilibrium combustion with a 400."""

    from app.engine_core.thermo.turbofan_l1 import simulate_turbofan_l1
    from app.engine_core.turbofan import simulate_turbofan_cycle

    try:
        l1 = simulate_turbofan_l1(inputs)
        l0 = simulate_turbofan_cycle(inputs)
    except (CycleCalculationError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    diff = {}
    for k in ["thrust_kN", "TSFC_kg_per_kN_hr", "fuel_air_ratio", "specific_thrust_N_per_kg_s"]:
        v0, v1 = l0.get(k), l1.get(k)
        if isinstance(v0, (int, float)) and isinstance(v1, (int, float)) and v0:
            diff[k] = {"level0": v0, "level1": v1, "delta_percent": 100.0 * (v1 - v0) / abs(v0)}
    return {"level0": l0, "level1": l1, "differences": diff, "model_status": model_status(
        "PropulsionLab", "turbofan design point: variable-property ideal gas, frozen complete-combustion products", 1,
        validation="turbofan", invalid_reason=l1["invalid_reason"])}


@app.post("/simulate/turbojet/sweep", response_model=TurbojetSweepOutput)
def simulate_turbojet_sweep(inputs: TurbojetSweepInput) -> TurbojetSweepOutput:
    """Run a one-parameter sweep for the v1 educational turbojet cycle."""

    cases: list[TurbojetSweepCaseOutput] = []
    for value in inputs.values:
        case_data = inputs.base_input.model_dump()
        case_data[inputs.sweep_parameter] = value
        try:
            case_input = TurbojetInput.model_validate(case_data)
            case_output = run_turbojet_simulation(case_input)
        except (HTTPException, ValidationError) as exc:
            error_detail = exc.detail if isinstance(exc, HTTPException) else str(exc)
            cases.append(
                TurbojetSweepCaseOutput(
                    input_value=value, success=False, error=str(error_detail)
                )
            )
            continue
        cases.append(
            TurbojetSweepCaseOutput(input_value=value, success=True, output=case_output)
        )

    successful = [c.output for c in cases if c.output is not None]
    summary = TurbojetSweepSummary(
        successful_cases=len(successful),
        failed_cases=len(cases) - len(successful),
        max_thrust_N=max((o.thrust_N for o in successful), default=None),
        min_TSFC_kg_per_kN_hr=min((o.TSFC_kg_per_kN_hr for o in successful), default=None),
        choked_cases=sum(1 for o in successful if o.nozzle_choked),
    )
    ms = sweep_status([o.model_status for o in successful if o.model_status is not None], summary.failed_cases,
                      division="PropulsionLab", model="turbojet design point", level=0, validation="uncompared")
    return TurbojetSweepOutput(
        sweep_parameter=inputs.sweep_parameter, cases=cases, summary=summary, model_status=ms
    )


@app.post("/simulate/turbojet/from-profile", response_model=CustomJetProfileSimulationOutput)
def simulate_turbojet_from_profile(
    profile: CustomJetProfileInput,
) -> CustomJetProfileSimulationOutput:
    """Simulate a user-defined jet profile without storing it on the server."""

    profile_inputs = profile.default_inputs.model_copy(
        update={"engine_variant": profile.engine_type}
    )
    return CustomJetProfileSimulationOutput(
        profile_name=profile.name,
        engine_type=profile.engine_type,
        output=run_turbojet_simulation(profile_inputs),
    )


# ---------------------------------------------------------------------------
# Combustor emissions: reactor-network NOx / CO + ICAO LTO (Month-4 feature)
# ---------------------------------------------------------------------------


def _emissions_to_schema(result: Any) -> EmissionsOutput:
    """Map an engine-core EmissionResult onto the API schema."""

    pz = result.primary_zone_temperature_K
    return EmissionsOutput(
        ei_nox_g_per_kg=result.ei_nox_g_per_kg,
        ei_co_g_per_kg=result.ei_co_g_per_kg,
        ei_hc_g_per_kg=result.ei_hc_g_per_kg,
        ei_co2_g_per_kg=result.ei_co2_g_per_kg,
        ei_h2o_g_per_kg=result.ei_h2o_g_per_kg,
        soot_proxy=result.soot_proxy,
        primary_zone_temperature_K=None if (pz != pz) else pz,   # drop NaN
        phi_primary=result.phi_primary,
        phi_overall=result.phi_overall,
        fuel=result.fuel,
        source=result.source,
        axial_profile=[
            AxialEmissionPoint(
                x_fraction=p.x_fraction,
                temperature_K=p.temperature_K,
                no_ppm=p.no_ppm,
                co_ppm=p.co_ppm,
            )
            for p in result.axial_profile
        ],
        notes=result.notes,
    )


@app.post("/emissions/combustor", response_model=EmissionsOutput)
def emissions_combustor(inputs: EmissionsInput) -> EmissionsOutput:
    """Reactor-network emission indices for a combustor at a given inlet state."""

    try:
        result = combustor_emissions(
            inputs.combustor_inlet_temperature_K,
            inputs.combustor_inlet_pressure_Pa,
            inputs.fuel_air_ratio,
            fuel=inputs.fuel,
            phi_primary=inputs.phi_primary,
            tau_primary_s=inputs.tau_primary_s,
            tau_secondary_s=inputs.tau_secondary_s,
            n_dilution=inputs.n_dilution,
        )
    except (ValueError, CycleCalculationError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _emissions_to_schema(result)


def _turbojet_combustor_inlet(result: dict[str, Any]) -> tuple[float, float, float, float, float]:
    """Pull (T3, P3, FAR, fuel_flow, thrust_kN) from a turbojet cycle result."""

    station3 = result["station_table"][3]
    t3 = float(station3["stagnation_temperature_K"])
    p3 = float(station3["stagnation_pressure_Pa"])
    far = float(result.get("core_fuel_air_ratio") or result["fuel_air_ratio"])
    return t3, p3, far, float(result["fuel_flow_kg_s"]), float(result["thrust_kN"])


@app.post("/emissions/turbojet/lto", response_model=TurbojetLTOOutput)
def emissions_turbojet_lto(inputs: TurbojetLTOInput) -> TurbojetLTOOutput:
    """Engine-coupled ICAO landing-takeoff NOx estimate for a turbojet deck.

    Evaluates the four ICAO modes sea-level static by throttling the
    turbine-inlet temperature to each thrust setting, computes the
    reactor-network EINOx and fuel flow at each, then aggregates Dp(NOx) and the
    Dp/Foo certification metric.
    """

    # ICAO LTO is defined sea-level static — pin altitude and Mach there.
    base = inputs.design.model_copy(update={"altitude_m": 0.0, "mach": 0.0})
    design_tit = base.turbine_inlet_temperature_K
    design_pr = base.compressor_pressure_ratio

    # Throttle schedule. A real spool slows at part power, dropping the overall
    # pressure ratio, the turbine-inlet temperature, AND the inducted air mass
    # flow together — that joint lapse both makes the combustor-inlet state (and
    # hence EINOx) fall toward idle and lets thrust reach the low idle setting.
    # The educational cycle holds all three fixed, so we impose a simple combined
    # schedule parametrised by s in [0, 1] (s = 1 is the design point):
    #   OPR(s) = 1 + (OPR_des - 1) * (0.12 + 0.88 s)
    #   Tt4(s) = Tt4_idle + (Tt4_des - Tt4_idle) * s
    #   Wair(s) = Wair_des * sqrt((OPR(s) - 1) / (OPR_des - 1))   [spool-speed proxy]
    # Documented as a schedule, not a matched off-design solution.
    tit_idle = max(800.0, min(design_tit - 50.0, 950.0))
    design_air = base.mass_flow_air_kg_s
    samples: list[dict[str, float]] = []
    n_sweep = 36
    for k in range(n_sweep + 1):
        s = k / n_sweep
        pr = 1.0 + (design_pr - 1.0) * (0.12 + 0.88 * s)
        tit = tit_idle + (design_tit - tit_idle) * s
        air = design_air * ((pr - 1.0) / (design_pr - 1.0)) ** 0.5
        if tit <= 0.0 or pr <= 1.0 or air <= 0.0:
            continue
        case = base.model_copy(update={
            "compressor_pressure_ratio": pr,
            "turbine_inlet_temperature_K": tit,
            "mass_flow_air_kg_s": air,
        })
        try:
            res = simulate_turbojet_cycle(case.to_cycle_inputs())
            t3, p3, far, wf, thr = _turbojet_combustor_inlet(res)
        except CycleCalculationError:
            continue
        samples.append({"tit": tit, "pr": pr, "t3": t3, "p3": p3, "far": far, "wf": wf, "thr": thr})

    if not samples:
        raise HTTPException(status_code=400, detail="Could not evaluate any throttle setting.")

    rated_thrust_kN = max(s["thr"] for s in samples)
    notes: list[str] = []
    mode_points: list[LTOModePoint] = []
    mode_rows: list[LTOModeOutput] = []
    for name, frac, time_s in ICAO_LTO_MODES:
        target = frac * rated_thrust_kN
        pick = min(samples, key=lambda s: abs(s["thr"] - target))
        achieved_frac = pick["thr"] / max(rated_thrust_kN, 1e-9)
        if abs(pick["thr"] - target) / max(rated_thrust_kN, 1e-9) > 0.06:
            notes.append(
                f"{name}: nearest achievable throttle is "
                f"{achieved_frac * 100:.0f}% F00 (target {frac * 100:.0f}%)."
            )
        emis = combustor_emissions(
            pick["t3"], pick["p3"], pick["far"],
            fuel=inputs.fuel, phi_primary=inputs.phi_primary,
        )
        mode_points.append(LTOModePoint(
            name=name, thrust_fraction=frac, time_in_mode_s=time_s,
            ei_nox_g_per_kg=emis.ei_nox_g_per_kg, fuel_flow_kg_s=pick["wf"],
        ))
        mode_rows.append(LTOModeOutput(
            name=name, thrust_fraction=frac, thrust_kN=pick["thr"],
            turbine_inlet_temperature_K=pick["tit"],
            combustor_inlet_temperature_K=pick["t3"],
            combustor_inlet_pressure_Pa=pick["p3"],
            fuel_air_ratio=pick["far"],
            ei_nox_g_per_kg=emis.ei_nox_g_per_kg, fuel_flow_kg_s=pick["wf"],
            time_in_mode_s=time_s,
            nox_g=emis.ei_nox_g_per_kg * pick["wf"] * time_s,
        ))

    agg = icao_lto_nox(mode_points, rated_thrust_kN=rated_thrust_kN)
    notes.insert(0, (
        "Estimate: reactor-network EINOx on a simplified throttle schedule "
        "(no off-design spool match, single primary-zone equivalence ratio, no "
        "fuel staging). The take-off EINOx is calibrated to modern combustors; "
        "part-power NOx is under-predicted, so Dp/Foo is order-of-magnitude, not "
        "a certification value."
    ))
    return TurbojetLTOOutput(
        rated_thrust_kN=rated_thrust_kN,
        dp_nox_g=agg.dp_nox_g,
        fuel_burn_kg=agg.fuel_burn_kg,
        dp_foo_g_per_kN=agg.dp_foo_g_per_kN,
        modes=mode_rows,
        notes=notes,
    )


# ---------------------------------------------------------------------------
# NSGA-II multi-objective design optimisation (Month-5 feature)
# ---------------------------------------------------------------------------


@app.post("/optimize/turbojet", response_model=TurbojetOptimizeOutput)
def optimize_turbojet(inputs: TurbojetOptimizeInput) -> TurbojetOptimizeOutput:
    """Trace the Pareto front of competing turbojet design objectives with NSGA-II.

    Decision variables are the compressor pressure ratio and turbine-inlet
    temperature; the flight condition comes from the base deck. Objectives (all
    framed as minimisation; specific thrust is maximised) trade off against one
    another subject to a compressor-exit temperature cap and a fuel-air band.
    """

    if inputs.pr_min >= inputs.pr_max:
        raise HTTPException(status_code=400, detail="pr_min must be below pr_max.")
    if inputs.tit_min_K >= inputs.tit_max_K:
        raise HTTPException(status_code=400, detail="tit_min_K must be below tit_max_K.")
    if inputs.far_min >= inputs.far_max:
        raise HTTPException(status_code=400, detail="far_min must be below far_max.")

    try:
        base = inputs.design.to_cycle_inputs()
        problem = TurbojetDesignProblem(
            base=base,
            pr_bounds=(inputs.pr_min, inputs.pr_max),
            tit_bounds=(inputs.tit_min_K, inputs.tit_max_K),
            objectives=tuple(inputs.objectives),
            tt3_max_K=inputs.tt3_max_K,
            far_min=inputs.far_min,
            far_max=inputs.far_max,
        )
        result = nsga2(
            problem,
            pop_size=inputs.population_size,
            n_gen=inputs.generations,
            seed=inputs.seed,
        )
    except (CycleCalculationError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Optimization could not run: {exc}") from exc

    # Re-run each Pareto design once to attach full display metrics, and sort the
    # front by the first objective so the curve plots cleanly.
    pts: list[ParetoPoint] = []
    for idx in result.pareto_indices:
        pr, tit = float(result.X[idx, 0]), float(result.X[idx, 1])
        try:
            r = simulate_turbojet_cycle(
                replace(base, compressor_pressure_ratio=pr,
                        turbine_inlet_temperature_K=tit)
            )
        except CycleCalculationError:
            continue
        pts.append(ParetoPoint(
            compressor_pressure_ratio=pr,
            turbine_inlet_temperature_K=tit,
            objective_values=[float(v) for v in result.F[idx]],
            thrust_kN=float(r["thrust_kN"]),
            TSFC_kg_per_kN_hr=float(r["TSFC_kg_per_kN_hr"]),
            specific_thrust_N_per_kg_s=float(r["specific_thrust_N_per_kg_s"]),
            compressor_exit_temperature_K=float(r["station_table"][3]["stagnation_temperature_K"]),
            fuel_air_ratio=float(r.get("core_fuel_air_ratio") or r["fuel_air_ratio"]),
            overall_efficiency_estimate=float(r["overall_efficiency_estimate"]),
        ))
    pts.sort(key=lambda p: p.objective_values[0])

    notes = [
        "Self-contained NSGA-II (non-dominated sort + crowding distance + SBX + "
        "polynomial mutation), constraint-dominated. Decision variables: "
        "compressor pressure ratio and turbine-inlet temperature.",
    ]
    if result.feasible_fraction < 1.0:
        notes.append(
            f"{result.feasible_fraction * 100:.0f}% of the final population is feasible "
            "(within the Tt3 cap and fuel-air band)."
        )

    return TurbojetOptimizeOutput(
        objective_keys=list(inputs.objectives),
        objective_labels=problem.objective_labels,
        pareto_front=pts,
        population_size=inputs.population_size,
        generations=inputs.generations,
        evaluations=result.n_evaluations,
        feasible_fraction=result.feasible_fraction,
        notes=notes,
    )


# ---------------------------------------------------------------------------
# One-at-a-time sensitivity (tornado chart)
# ---------------------------------------------------------------------------


@app.post("/analyze/turbojet/sensitivity", response_model=TurbojetSensitivityOutput)
def analyze_turbojet_sensitivity(
    inputs: TurbojetSensitivityInput,
) -> TurbojetSensitivityOutput:
    """Rank turbojet design inputs by their local effect on a chosen output.

    Perturbs each input by +/- ``delta_fraction`` around the deck from the Cycle
    tab, re-runs the cycle, and returns the metric swings sorted largest-first
    for a tornado chart. Local, one-at-a-time finite differences, so it reports
    slope and sign near the operating point, not input interactions.
    """

    try:
        result = turbojet_sensitivity(
            inputs.design.to_cycle_inputs(),
            metric=inputs.metric,
            delta_fraction=inputs.delta_fraction,
        )
    except (ValueError, CycleCalculationError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return TurbojetSensitivityOutput.model_validate(result)


@app.post("/analyze/turbofan/sensitivity")
def analyze_turbofan_sensitivity(inputs: TurbofanSensitivityInput) -> dict[str, Any]:
    """Rank turbofan design inputs by their local effect on a chosen output.

    Same one-at-a-time tornado as the turbojet, over the turbofan's design
    variables (bypass ratio, fan and core pressure ratios, turbine-inlet
    temperature, flows and efficiencies).
    """

    try:
        design = TurbofanCycleInputs(**inputs.design.model_dump())
        return turbofan_sensitivity(
            design, metric=inputs.metric, delta_fraction=inputs.delta_fraction,
        )
    except (ValueError, CycleCalculationError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/optimize/turbofan")
def optimize_turbofan(inputs: TurbofanOptimizeInput) -> dict[str, Any]:
    """Trace the Pareto front of competing turbofan design objectives with NSGA-II.

    Decision variables are the bypass ratio and the fan pressure ratio, the two
    knobs that set the propulsive/thermal-efficiency split. Objectives trade off
    subject to a compressor-exit temperature cap and a thrust floor.
    """

    if inputs.bpr_min >= inputs.bpr_max:
        raise HTTPException(status_code=400, detail="bpr_min must be below bpr_max.")
    if inputs.fpr_min >= inputs.fpr_max:
        raise HTTPException(status_code=400, detail="fpr_min must be below fpr_max.")

    try:
        base = TurbofanCycleInputs(**inputs.design.model_dump())
        problem = TurbofanDesignProblem(
            base=base,
            bpr_bounds=(inputs.bpr_min, inputs.bpr_max),
            fpr_bounds=(inputs.fpr_min, inputs.fpr_max),
            objectives=tuple(inputs.objectives),
            tt3_max_K=inputs.tt3_max_K,
            thrust_min_kN=inputs.thrust_min_kN,
        )
        result = nsga2(
            problem, pop_size=inputs.population_size,
            n_gen=inputs.generations, seed=inputs.seed,
        )
    except (CycleCalculationError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Optimization could not run: {exc}") from exc

    pts: list[dict[str, Any]] = []
    for idx in result.pareto_indices:
        bpr, fpr = float(result.X[idx, 0]), float(result.X[idx, 1])
        try:
            r = simulate_turbofan_cycle(replace(base, bypass_ratio=bpr, fan_pressure_ratio=fpr))
        except CycleCalculationError:
            continue
        pts.append({
            "bypass_ratio": bpr,
            "fan_pressure_ratio": fpr,
            "objective_values": [float(v) for v in result.F[idx]],
            "thrust_kN": float(r["thrust_kN"]),
            "TSFC_kg_per_kN_hr": float(r["TSFC_kg_per_kN_hr"]),
            "specific_thrust_N_per_kg_s": float(r["specific_thrust_N_per_kg_s"]),
            "compressor_exit_temperature_K": float(r["station_table"][3]["stagnation_temperature_K"]),
            "overall_efficiency_estimate": float(r["overall_efficiency_estimate"]),
        })
    pts.sort(key=lambda p: p["objective_values"][0])

    notes = [
        "Self-contained NSGA-II over the turbofan bypass ratio and fan pressure "
        "ratio, constraint-dominated (compressor-exit temperature cap + thrust floor).",
    ]
    if result.feasible_fraction < 1.0:
        notes.append(
            f"{result.feasible_fraction * 100:.0f}% of the final population is feasible."
        )

    return {
        "engine_type": "turbofan",
        "objective_keys": list(inputs.objectives),
        "objective_labels": problem.objective_labels,
        "pareto_front": pts,
        "population_size": inputs.population_size,
        "generations": inputs.generations,
        "evaluations": result.n_evaluations,
        "feasible_fraction": result.feasible_fraction,
        "notes": notes,
    }


# ---------------------------------------------------------------------------
# Transient spool dynamics (throttle slam / chop)
# ---------------------------------------------------------------------------


@app.post("/simulate/turbojet/transient", response_model=TurbojetTransientOutput)
def simulate_turbojet_transient(inputs: TurbojetTransientInput) -> TurbojetTransientOutput:
    """Integrate the rotor-inertia spool ODE through a throttle step.

    Calibrates the steady operating line from the deck, then marches the spool
    speed (RK4) under a throttle that holds at idle and slams to the commanded
    setting at ``slam_time_s``. The spool, and thrust with it, lags the fuel.
    """

    if inputs.slam_time_s >= inputs.total_time_s:
        raise HTTPException(
            status_code=400, detail="slam_time_s must be before total_time_s."
        )
    try:
        ref = calibrate_spool_reference(
            inputs.design.to_cycle_inputs(),
            polar_moment_of_inertia_kg_m2=inputs.polar_moment_of_inertia_kg_m2,
            design_spool_speed_rpm=inputs.design_spool_speed_rpm,
            idle_throttle_fraction=inputs.idle_throttle_fraction,
        )
        schedule = step_throttle_schedule(
            ref,
            idle_fraction=inputs.idle_throttle_fraction,
            command_fraction=inputs.command_throttle_fraction,
            slam_time_s=inputs.slam_time_s,
        )
        result = simulate_spool_transient(
            ref, schedule, total_time_s=inputs.total_time_s, dt_s=inputs.dt_s,
        )
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    accel = inputs.command_throttle_fraction > inputs.idle_throttle_fraction
    notes = [
        "Reduced-order spool model: the rotor power balance I·Ω·dΩ/dt = P_turbine − P_compressor is closed with speed scalings into dn/dt = (n_ss² − n²)/tau0, and thrust is read quasi-steadily from the steady operating line at the current spool speed. It is illustrative, not a component-level transient: no fuel-control schedule, no gas-path volumes, no turbine temperature overshoot.",
        f"Spool time constant tau0 = {result['tau0_s']:.2f} s "
        f"(from rotor inertia, design speed and design spool power).",
    ]
    if accel:
        notes.append("Throttle slam (idle → command): watch thrust lag the fuel.")
    notes.extend(_operating_line_notes(result))
    return TurbojetTransientOutput(notes=notes, model_status=_transient_status("single-spool", result), **result)


def _transient_status(kind: str, result: dict[str, Any]):
    """Reduced-order spool transient: Level 0. Unmatched throttle settings on the steady operating line are
    interpolated across (said in the notes); the response is invalid only if most of the line is unmatched."""
    failed = int(result.get("operating_line_failed") or 0)
    total = failed + int(result.get("operating_line_points") or 0)
    reason = (f"{failed} of {total} throttle settings on the steady operating line could not be matched, so most of "
              "the response is interpolated rather than solved." if total and failed > total / 2 else None)
    return model_status("PropulsionLab", f"{kind} reduced-order spool transient on the Level 0 operating line", 0,
                        validation="uncompared", invalid_reason=reason)


def _operating_line_notes(result: dict[str, Any]) -> list[str]:
    failed = int(result.get("operating_line_failed") or 0)
    if not failed:
        return []
    return [f"{failed} of {failed + int(result['operating_line_points'])} throttle settings could not be "
            "matched by the steady solver and are left out of the operating line; the response is "
            "interpolated across them."]


@app.post("/simulate/turbofan/transient")
def simulate_turbofan_transient(inputs: TurbofanTransientInput) -> dict[str, Any]:
    """Two-spool transient: integrate the HP (core) and LP (fan) spools.

    The light core spool comes up first; the heavy fan spool lags, and thrust
    follows the fan. Bare rotor-inertia response (no fuel-control schedule).
    """

    if inputs.slam_time_s >= inputs.total_time_s:
        raise HTTPException(status_code=400, detail="slam_time_s must be before total_time_s.")
    try:
        design = TurbofanCycleInputs(**inputs.design.model_dump())
        ref = calibrate_two_spool_reference(
            design,
            hp_inertia_kg_m2=inputs.hp_inertia_kg_m2,
            hp_speed_rpm=inputs.hp_speed_rpm,
            lp_inertia_kg_m2=inputs.lp_inertia_kg_m2,
            lp_speed_rpm=inputs.lp_speed_rpm,
            idle_throttle_fraction=inputs.idle_throttle_fraction,
        )
        schedule = step_two_spool_schedule(
            ref,
            idle_fraction=inputs.idle_throttle_fraction,
            command_fraction=inputs.command_throttle_fraction,
            slam_time_s=inputs.slam_time_s,
        )
        result = simulate_two_spool_transient(
            ref, schedule, total_time_s=inputs.total_time_s, dt_s=inputs.dt_s,
        )
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    result["notes"] = [
        "Two independent spools (HP core + LP fan), each on its own rotor inertia. "
        "The light core spool leads; the heavy fan spool lags, and thrust follows the fan. "
        "Reduced-order spool model: the rotor power balance I·Ω·dΩ/dt = P_turbine − P_compressor is closed with speed scalings into dn/dt = (n_ss² − n²)/tau0, and thrust is read quasi-steadily from the steady operating line at the current spool speed. It is illustrative, not a component-level transient: no fuel-control schedule, no gas-path volumes, no turbine temperature overshoot.",
        f"Spool time constants: HP tau0 = {result['tau0_hp_s']:.2f} s, "
        f"LP tau0 = {result['tau0_lp_s']:.2f} s.",
        *_operating_line_notes(result),
    ]
    result["model_status"] = _transient_status("two-spool", result).model_dump()
    return result


# ---------------------------------------------------------------------------
# Cloud-CFD job control plane (future / Pro — gated behind ENABLE_CFD)
# ---------------------------------------------------------------------------


def _require_cfd() -> None:
    """404 unless the CFD feature is switched on. Keeps it dark at launch."""

    if not cfd_enabled():
        raise HTTPException(status_code=404, detail="CFD feature is not enabled.")


@app.post("/cfd/jobs", response_model=CFDJobOutput)
def cfd_submit(inputs: CFDSubmitInput) -> CFDJobOutput:
    """Queue a nozzle CFD case and return the created job (gated)."""

    _require_cfd()
    job = cfd_service.submit(CFDCase(
        case_name=inputs.case_name,
        throat_area_m2=inputs.throat_area_m2,
        area_ratio=inputs.area_ratio,
        nozzle_pressure_ratio=inputs.nozzle_pressure_ratio,
        gamma=inputs.gamma,
        resolution=inputs.resolution,
    ))
    return CFDJobOutput(**job.to_dict())


@app.get("/cfd/jobs", response_model=list[CFDJobOutput])
def cfd_list() -> list[CFDJobOutput]:
    """List CFD jobs, most recent first (gated)."""

    _require_cfd()
    return [CFDJobOutput(**j.to_dict()) for j in cfd_service.list()]


@app.get("/cfd/jobs/{job_id}", response_model=CFDJobOutput)
def cfd_status(job_id: str) -> CFDJobOutput:
    """Poll a CFD job's status (gated)."""

    _require_cfd()
    job = cfd_service.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    return CFDJobOutput(**job.to_dict())


@app.get("/cfd/jobs/{job_id}/result", response_model=CFDResultOutput)
def cfd_result(job_id: str) -> CFDResultOutput:
    """Fetch a completed CFD job's field result (gated)."""

    _require_cfd()
    job = cfd_service.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job.result is None:
        raise HTTPException(status_code=409, detail=f"Job is {job.status.value}, no result yet.")
    return CFDResultOutput(id=job.id, status=job.status.value, result=job.result)


@app.post("/cfd/jobs/{job_id}/cancel", response_model=CFDJobOutput)
def cfd_cancel(job_id: str) -> CFDJobOutput:
    """Request cancellation of a running CFD job (gated)."""

    _require_cfd()
    job = cfd_service.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found.")
    cfd_service.cancel(job_id)
    return CFDJobOutput(**job.to_dict())


# ---------------------------------------------------------------------------
# Advanced engines — single-point simulation
# ---------------------------------------------------------------------------


def _run_advanced(engine_type: AdvancedEngineType, payload: Any) -> AdvancedEngineOutput:
    """Dispatch an advanced engine input to the right solver."""

    solver = {
        "turbofan": simulate_turbofan_cycle,
        "turboprop": simulate_turboprop_cycle,
        "ramjet": simulate_ramjet_cycle,
        "scramjet": simulate_scramjet_cycle,
    }[engine_type]
    try:
        result = solver(payload)
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    result = {**result, "model_status": model_status(
        "PropulsionLab", f"{engine_type} design point: calorically perfect gas, ideal-gas components", 0,
        validation="turbofan" if engine_type == "turbofan" else "uncompared")}
    return AdvancedEngineOutput.model_validate(result)


@app.post("/simulate/turbofan", response_model=AdvancedEngineOutput)
def simulate_turbofan(inputs: TurbofanInput) -> AdvancedEngineOutput:
    """Simulate a two-spool turbofan cycle (separate or mixed flow, optional AB)."""

    return _run_advanced("turbofan", inputs)


@app.post("/simulate/turboprop", response_model=AdvancedEngineOutput)
def simulate_turboprop(inputs: TurbopropInput) -> AdvancedEngineOutput:
    """Simulate a gas-generator + free-power-turbine turboprop cycle."""

    return _run_advanced("turboprop", inputs)


@app.post("/simulate/ramjet", response_model=AdvancedEngineOutput)
def simulate_ramjet(inputs: RamjetInput) -> AdvancedEngineOutput:
    """Simulate a subsonic-combustion ramjet cycle with MIL-spec inlet recovery."""

    return _run_advanced("ramjet", inputs)


@app.post("/simulate/scramjet", response_model=AdvancedEngineOutput)
def simulate_scramjet(inputs: ScramjetInput) -> AdvancedEngineOutput:
    """Simulate a reduced-order supersonic-combustion scramjet cycle."""

    return _run_advanced("scramjet", inputs)


# ---------------------------------------------------------------------------
# Advanced engines — one-parameter sweeps
# ---------------------------------------------------------------------------


def _run_advanced_sweep(
    engine_type: AdvancedEngineType,
    input_model: type[BaseModel],
    base_input: BaseModel,
    sweep_parameter: str,
    values: list[float],
) -> AdvancedEngineSweepOutput:
    """Generic advanced-engine sweep loop."""

    cases: list[AdvancedSweepCaseOutput] = []
    for value in values:
        case_data = base_input.model_dump()
        if sweep_parameter not in case_data:
            cases.append(
                AdvancedSweepCaseOutput(
                    input_value=value,
                    success=False,
                    error=f"Unknown parameter '{sweep_parameter}' for {engine_type}.",
                )
            )
            continue
        case_data[sweep_parameter] = value
        try:
            case_input = input_model.model_validate(case_data)
            case_output = _run_advanced(engine_type, case_input)
        except (HTTPException, ValidationError) as exc:
            detail = exc.detail if isinstance(exc, HTTPException) else str(exc)
            cases.append(
                AdvancedSweepCaseOutput(
                    input_value=value, success=False, error=str(detail)
                )
            )
            continue
        cases.append(
            AdvancedSweepCaseOutput(input_value=value, success=True, output=case_output)
        )
    successful = [c.output for c in cases if c.output is not None]
    summary = AdvancedSweepSummary(
        successful_cases=len(successful),
        failed_cases=len(cases) - len(successful),
        max_thrust_N=max((o.thrust_N for o in successful), default=None),
        min_TSFC_kg_per_kN_hr=min((o.TSFC_kg_per_kN_hr for o in successful), default=None),
    )
    ms = sweep_status([o.model_status for o in successful if o.model_status is not None], summary.failed_cases,
                      division="PropulsionLab", model=f"{engine_type} design point", level=0,
                      validation="turbofan" if engine_type == "turbofan" else "uncompared")
    return AdvancedEngineSweepOutput(
        engine_type=engine_type, sweep_parameter=sweep_parameter, cases=cases, summary=summary, model_status=ms
    )


@app.post("/simulate/turbofan/sweep", response_model=AdvancedEngineSweepOutput)
def simulate_turbofan_sweep(inputs: TurbofanSweepInput) -> AdvancedEngineSweepOutput:
    """Sweep one parameter of the turbofan model."""

    return _run_advanced_sweep(
        "turbofan", TurbofanInput, inputs.base_input, inputs.sweep_parameter, inputs.values
    )


@app.post("/simulate/turboprop/sweep", response_model=AdvancedEngineSweepOutput)
def simulate_turboprop_sweep(inputs: TurbopropSweepInput) -> AdvancedEngineSweepOutput:
    """Sweep one parameter of the turboprop model."""

    return _run_advanced_sweep(
        "turboprop", TurbopropInput, inputs.base_input, inputs.sweep_parameter, inputs.values
    )


@app.post("/simulate/ramjet/sweep", response_model=AdvancedEngineSweepOutput)
def simulate_ramjet_sweep(inputs: RamjetSweepInput) -> AdvancedEngineSweepOutput:
    """Sweep one parameter of the ramjet model."""

    return _run_advanced_sweep(
        "ramjet", RamjetInput, inputs.base_input, inputs.sweep_parameter, inputs.values
    )


@app.post("/simulate/scramjet/sweep", response_model=AdvancedEngineSweepOutput)
def simulate_scramjet_sweep(inputs: ScramjetSweepInput) -> AdvancedEngineSweepOutput:
    """Sweep one parameter of the scramjet model."""

    return _run_advanced_sweep(
        "scramjet", ScramjetInput, inputs.base_input, inputs.sweep_parameter, inputs.values
    )


# ---------------------------------------------------------------------------
# Off-design matching envelopes
# ---------------------------------------------------------------------------


def _off_design_point_output(
    altitude_m: float,
    mach: float,
    throttle_K: float,
    result: dict[str, Any],
) -> OffDesignPointOutput:
    """Project a solver result dict onto the envelope point schema."""

    off = result.get("off_design", {})
    # Surface a single representative work residual: the turbojet reports one, the
    # two-spool turbofan reports an HP and an LP residual (take the larger).
    work_res = off.get("work_residual_relative")
    if work_res is None:
        spool_res = [off.get("hp_work_residual_relative"), off.get("lp_work_residual_relative")]
        spool_res = [r for r in spool_res if r is not None]
        work_res = max(spool_res) if spool_res else None
    return OffDesignPointOutput(
        altitude_m=altitude_m,
        mach=mach,
        turbine_inlet_temperature_K=throttle_K,
        success=True,
        converged=off.get("converged"),
        iterations=off.get("iterations"),
        work_residual_relative=work_res,
        thrust_kN=result.get("thrust_kN"),
        TSFC_kg_per_kN_hr=result.get("TSFC_kg_per_kN_hr"),
        overall_efficiency_estimate=result.get("overall_efficiency_estimate"),
        effective_mass_flow_air_kg_s=result.get("effective_mass_flow_air_kg_s"),
        compressor_pressure_ratio=result.get("compressor_pressure_ratio"),
        fan_pressure_ratio=result.get("fan_pressure_ratio"),
        overall_pressure_ratio=result.get("overall_pressure_ratio"),
        nozzle_choked=result.get("nozzle_choked"),
    )


def _build_off_design_envelope(
    engine_type: str,
    grid: OffDesignGridInput,
    *,
    design_altitude_m: float,
    design_mach: float,
    design_throttle_K: float,
    solve_point: Any,
) -> OffDesignEnvelopeOutput:
    """Evaluate the cartesian product of the operating-point grid.

    ``solve_point(altitude_m, mach, throttle_K) -> result dict`` runs one matched
    point; calibration is done once by the caller. Each axis falls back to the
    design value when omitted. Per-point solver failures are captured as
    ``success=False`` rows rather than aborting the whole envelope.
    """

    altitudes = grid.altitudes_m or [design_altitude_m]
    machs = grid.machs or [design_mach]
    throttles = grid.throttles_K or [design_throttle_K]
    total = len(altitudes) * len(machs) * len(throttles)
    if total > MAX_ENVELOPE_POINTS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Envelope grid has {total} points, exceeding the "
                f"{MAX_ENVELOPE_POINTS}-point limit. Reduce the axis lengths."
            ),
        )

    points: list[OffDesignPointOutput] = []
    for altitude_m in altitudes:
        for mach in machs:
            for throttle_K in throttles:
                try:
                    result = solve_point(altitude_m, mach, throttle_K)
                except CycleCalculationError as exc:
                    points.append(
                        OffDesignPointOutput(
                            altitude_m=altitude_m,
                            mach=mach,
                            turbine_inlet_temperature_K=throttle_K,
                            success=False,
                            error=str(exc),
                        )
                    )
                    continue
                points.append(
                    _off_design_point_output(altitude_m, mach, throttle_K, result)
                )

    successful = [p for p in points if p.success]
    summary = OffDesignSummary(
        points=len(points),
        successful=len(successful),
        failed=len(points) - len(successful),
        max_thrust_kN=max((p.thrust_kN for p in successful if p.thrust_kN is not None), default=None),
        min_TSFC_kg_per_kN_hr=min(
            (p.TSFC_kg_per_kN_hr for p in successful if p.TSFC_kg_per_kN_hr is not None),
            default=None,
        ),
    )
    return OffDesignEnvelopeOutput(engine_type=engine_type, points=points, summary=summary)


@app.post("/simulate/turbojet/off-design", response_model=OffDesignEnvelopeOutput)
def simulate_turbojet_off_design(inputs: TurbojetOffDesignInput) -> OffDesignEnvelopeOutput:
    """Matched off-design envelope for the fixed-geometry turbojet.

    Calibrates the choked-turbine matching constants from the ``design`` spec
    once, then solves the matched operating point at every node of the
    ``grid`` (altitude x Mach x throttle Tt4).
    """

    try:
        reference = calibrate_turbojet_reference(inputs.design.to_cycle_inputs())
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    def solve_point(altitude_m: float, mach: float, throttle_K: float) -> dict[str, Any]:
        return solve_turbojet_off_design(
            reference,
            altitude_m=altitude_m,
            mach=mach,
            turbine_inlet_temperature_K=throttle_K,
        )

    envelope = _build_off_design_envelope(
        "turbojet",
        inputs.grid,
        design_altitude_m=inputs.design.altitude_m,
        design_mach=inputs.design.mach,
        design_throttle_K=inputs.design.turbine_inlet_temperature_K,
        solve_point=solve_point,
    )
    envelope.design_thrust_kN = next(
        (p.thrust_kN for p in envelope.points if p.success), None
    )
    return envelope


@app.post("/simulate/turbojet/map-match")
def map_match_turbojet(inputs: MapMatchInput) -> dict[str, Any]:
    """Match a turbojet running line on synthetic compressor/turbine maps.

    Calibrates the off-design reference from the ``design`` deck, sizes the
    synthetic maps to it, then matches the operating point on the compressor map
    at each throttle of a sweep (failed/unchoked points are dropped). Returns the
    compressor map plus the matched running line with map coordinates, so the
    frontend can draw the operating line and marker directly on the map.
    """

    # Full component matching where it applies (P2-3); decks it does not model (bleed, cooling) keep the
    # constant-ratio matcher, and the response says which method produced the line.
    try:
        full_design = prepare_matching_design(inputs.design.to_cycle_inputs())
    except CycleCalculationError:
        full_design = None
    if full_design is not None:
        return _map_match_turbojet_full_line(inputs, full_design)

    try:
        reference = calibrate_turbojet_reference(inputs.design.to_cycle_inputs())
        compressor_map, turbine_map = default_maps_for_reference(reference)
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    altitude_m = inputs.altitude_m if inputs.altitude_m is not None else inputs.design.altitude_m
    mach = inputs.mach if inputs.mach is not None else inputs.design.mach
    design_tt4 = reference.design_tt4_K

    if inputs.throttles_K:
        throttles = list(inputs.throttles_K)
    else:
        fractions = [0.90 + 0.01 * k for k in range(0, 17)]  # 0.90 .. 1.06
        throttles = sorted({round(design_tt4 * f, 4) for f in fractions} | {design_tt4})

    points: list[dict[str, Any]] = []
    failed_points: list[dict[str, Any]] = []
    for throttle_K in throttles:
        try:
            result = match_turbojet_on_maps(
                reference,
                altitude_m=altitude_m,
                mach=mach,
                turbine_inlet_temperature_K=throttle_K,
                compressor_map=compressor_map,
                turbine_map=turbine_map,
            )
        except CycleCalculationError as exc:
            # reported, not dropped: the running line has a gap here and the reason is given
            failed_points.append({"throttle_K": throttle_K, "reason": str(exc)})
            continue
        comp = result["maps"]["compressor"]
        points.append(
            {
                "throttle_K": throttle_K,
                "corrected_speed": comp["corrected_speed"],
                "beta": comp["beta"],
                "corrected_mass_flow": comp["corrected_mass_flow"],
                "pressure_ratio": comp["pressure_ratio"],
                "efficiency": comp["efficiency"],
                "surge_margin": comp["surge_margin"],
                "in_range": comp["in_range"],
                "thrust_kN": result.get("thrust_kN"),
                "TSFC_kg_per_kN_hr": result.get("TSFC_kg_per_kN_hr"),
                "converged": result["maps"]["converged"],
            }
        )

    points.sort(key=lambda p: p["corrected_mass_flow"])
    # Index of the point closest to the design throttle (the default marker).
    design_index = (
        min(
            range(len(points)),
            key=lambda i: abs(points[i]["throttle_K"] - design_tt4),
        )
        if points
        else None
    )

    return {
        "engine_type": "turbojet",
        "altitude_m": altitude_m,
        "mach": mach,
        "design_throttle_K": design_tt4,
        "design_index": design_index,
        "synthetic": bool(compressor_map.is_synthetic),
        "compressor_map": compressor_map.to_dict(),
        "points": points,
        "failed_points": failed_points,
        "model_status": _map_status(),
        "method": "constant turbine and nozzle ratios; compressor efficiency read off the map",
    }


def _map_status() -> dict[str, Any]:
    """Map matching runs the Level 0 component definitions on synthetic, illustrative maps; unmatched throttle
    points are listed with their reasons, not counted as invalid."""
    return model_status("PropulsionLab", "off-design matching on synthetic (illustrative) component maps, Level 0 "
                        "components", 0, validation="uncompared").model_dump()


def _map_match_turbojet_full_line(inputs: MapMatchInput, design: Any) -> dict[str, Any]:
    """The console's running line from full component matching, in the /map-match response shape."""
    altitude_m = inputs.altitude_m if inputs.altitude_m is not None else design.altitude_m
    mach = inputs.mach if inputs.mach is not None else design.mach
    if inputs.throttles_K:
        throttles = list(inputs.throttles_K)
    else:
        throttles = sorted({round(design.Tt4 * (0.70 + 0.02 * k), 4) for k in range(19)} | {design.Tt4})
    points: list[dict[str, Any]] = []
    failed_points: list[dict[str, Any]] = []
    for t in throttles:
        r = match_turbojet(design, altitude_m=altitude_m, mach=mach, turbine_inlet_temperature_K=t)
        if not r["converged"]:
            failed_points.append({"throttle_K": t, "reason": r["failure_reason"]})
            continue
        c = r["maps"]["compressor"]
        points.append({"throttle_K": t, "corrected_speed": c["corrected_speed"], "beta": c["beta"],
                       "corrected_mass_flow": c["corrected_mass_flow"], "pressure_ratio": c["pressure_ratio"],
                       "efficiency": c["efficiency"], "surge_margin": c["surge_margin"], "in_range": True,
                       "shaft_speed_fraction": r["shaft_speed_fraction"],
                       "thrust_kN": r["thrust_kN"], "TSFC_kg_per_kN_hr": r["TSFC_kg_per_kN_hr"], "converged": True})
    points.sort(key=lambda p: p["corrected_mass_flow"])
    design_index = (min(range(len(points)), key=lambda i: abs(points[i]["throttle_K"] - design.Tt4))
                    if points else None)
    return {"engine_type": "turbojet", "altitude_m": altitude_m, "mach": mach, "design_throttle_K": design.Tt4,
            "design_index": design_index, "synthetic": bool(design.compressor_map.is_synthetic),
            "compressor_map": design.compressor_map.to_dict(), "points": points, "failed_points": failed_points,
            "model_status": _map_status(),
            "method": "full component matching: shaft speed and both map positions solved together"}


@app.post("/simulate/turbojet/map-match-full")
def map_match_turbojet_full(inputs: MapMatchInput) -> dict[str, Any]:
    """Full component matching on the maps (roadmap P2-3): shaft speed and both map positions solved together.

    Every requested throttle is returned, matched or not; an unmatched point carries `converged: false` and a
    `failure_reason` and no performance figures. `/map-match` draws the console's running line from the same
    solver; this route returns each point's full result.
    """
    try:
        design = prepare_matching_design(inputs.design.to_cycle_inputs())
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    altitude_m = inputs.altitude_m if inputs.altitude_m is not None else design.altitude_m
    mach = inputs.mach if inputs.mach is not None else design.mach
    throttles = list(inputs.throttles_K) if inputs.throttles_K else [
        round(design.Tt4 * (0.94 + 0.01 * k), 4) for k in range(13)]
    results = [match_turbojet(design, altitude_m=altitude_m, mach=mach, turbine_inlet_temperature_K=t)
               for t in throttles]
    return {"engine_type": "turbojet", "altitude_m": altitude_m, "mach": mach, "design_throttle_K": design.Tt4,
            "synthetic_maps": bool(design.compressor_map.is_synthetic and design.turbine_map.is_synthetic),
            "matched": sum(r["converged"] for r in results), "requested": len(results), "points": results,
            "model_status": _map_status()}


@app.post("/simulate/turbofan/map-match")
def map_match_turbofan(inputs: TurbofanMapMatchInput) -> dict[str, Any]:
    """Match a two-spool turbofan running line on synthetic fan + HPC maps.

    Calibrates the off-design reference, sizes a fan map and a core-compressor
    map to the design point, then projects the matched operating point onto both
    at each throttle of a sweep. Returns both maps and the running line with fan
    and HPC coordinates + surge margins, so the console can draw both operating
    lines.
    """

    try:
        design = TurbofanCycleInputs(**inputs.design.model_dump())
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    # Full component matching where it applies (P2-3); decks it does not model keep the projection matcher.
    try:
        full_design = prepare_turbofan_design(design)
    except CycleCalculationError:
        full_design = None
    if full_design is not None:
        return _map_match_turbofan_full_line(inputs, full_design)
    try:
        reference = calibrate_turbofan_reference(design)
        fan_map, hpc_map = default_maps_for_turbofan(reference)
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    altitude_m = inputs.altitude_m if inputs.altitude_m is not None else inputs.design.altitude_m
    mach = inputs.mach if inputs.mach is not None else inputs.design.mach
    design_tt4 = reference.design_tt4_K

    if inputs.throttles_K:
        throttles = list(inputs.throttles_K)
    else:
        fractions = [0.90 + 0.01 * k for k in range(0, 17)]
        throttles = sorted({round(design_tt4 * f, 4) for f in fractions} | {design_tt4})

    points: list[dict[str, Any]] = []
    failed_points: list[dict[str, Any]] = []
    for throttle_K in throttles:
        try:
            result = match_turbofan_on_maps(
                reference,
                altitude_m=altitude_m,
                mach=mach,
                turbine_inlet_temperature_K=throttle_K,
                fan_map=fan_map,
                hpc_map=hpc_map,
            )
        except CycleCalculationError as exc:
            failed_points.append({"throttle_K": throttle_K, "reason": str(exc)})
            continue
        fan = result["maps"]["fan"]
        hpc = result["maps"]["compressor"]
        points.append({
            "throttle_K": throttle_K,
            "fan": {k: fan[k] for k in ("corrected_speed", "beta", "corrected_mass_flow",
                                        "pressure_ratio", "efficiency", "surge_margin", "in_range")},
            "compressor": {k: hpc[k] for k in ("corrected_speed", "beta", "corrected_mass_flow",
                                               "pressure_ratio", "efficiency", "surge_margin", "in_range")},
            "thrust_kN": result.get("thrust_kN"),
            "TSFC_kg_per_kN_hr": result.get("TSFC_kg_per_kN_hr"),
            "bypass_ratio": result.get("bypass_ratio"),
            "converged": result["maps"]["converged"],
        })

    points.sort(key=lambda p: p["fan"]["corrected_mass_flow"])
    design_index = (
        min(range(len(points)), key=lambda i: abs(points[i]["throttle_K"] - design_tt4))
        if points else None
    )

    return {
        "engine_type": "turbofan",
        "altitude_m": altitude_m,
        "mach": mach,
        "design_throttle_K": design_tt4,
        "design_index": design_index,
        "synthetic": bool(fan_map.is_synthetic and hpc_map.is_synthetic),
        "fan_map": fan_map.to_dict(),
        "compressor_map": hpc_map.to_dict(),
        "points": points,
        "failed_points": failed_points,
        "model_status": _map_status(),
        "method": "constant turbine ratios projected onto the maps (bypass ratio held at design)",
        "notes": [
            "Two-spool running line projected onto synthetic fan + HPC maps. Bypass "
            "ratio held at the design value; map efficiencies read at the matched "
            "point (not iterated back into the flow).",
        ],
    }


def _map_match_turbofan_full_line(inputs: TurbofanMapMatchInput, design: Any) -> dict[str, Any]:
    """The console's turbofan running lines from full two-spool matching, in the /map-match response shape."""
    altitude_m = inputs.altitude_m if inputs.altitude_m is not None else design.altitude_m
    mach = inputs.mach if inputs.mach is not None else design.mach
    tt4 = design.T["4"]
    throttles = (list(inputs.throttles_K) if inputs.throttles_K
                 else sorted({round(tt4 * (0.78 + 0.02 * k), 4) for k in range(14)} | {tt4}))
    keys = ("corrected_speed", "beta", "corrected_mass_flow", "pressure_ratio", "efficiency", "surge_margin", "in_range")
    points: list[dict[str, Any]] = []
    failed_points: list[dict[str, Any]] = []
    for t in throttles:
        r = match_turbofan(design, altitude_m=altitude_m, mach=mach, turbine_inlet_temperature_K=t)
        if not r["converged"]:
            failed_points.append({"throttle_K": t, "reason": r["failure_reason"], "stop_kind": r.get("stop_kind")})
            continue
        points.append({"throttle_K": t,
                       "fan": {k: r["maps"]["fan"][k] for k in keys},
                       "compressor": {k: r["maps"]["compressor"][k] for k in keys},
                       "thrust_kN": r["thrust_kN"], "TSFC_kg_per_kN_hr": r["TSFC_kg_per_kN_hr"],
                       "bypass_ratio": r["bypass_ratio"], "lp_shaft_speed_fraction": r["lp_shaft_speed_fraction"],
                       "hp_shaft_speed_fraction": r["hp_shaft_speed_fraction"], "converged": True})
    points.sort(key=lambda p: p["fan"]["corrected_mass_flow"])
    design_index = min(range(len(points)), key=lambda i: abs(points[i]["throttle_K"] - tt4)) if points else None
    return {"engine_type": "turbofan", "altitude_m": altitude_m, "mach": mach, "design_throttle_K": tt4,
            "design_index": design_index,
            "synthetic": all(getattr(m, "is_synthetic", False) for m in design.maps.values()),
            "fan_map": design.maps["fan"].to_dict(), "compressor_map": design.maps["hpc"].to_dict(),
            "points": points, "failed_points": failed_points,
            "model_status": _map_status(),
            "method": "full component matching: two shaft speeds, four map positions and the bypass ratio solved together",
            "notes": ["Two-spool running line from full component matching on synthetic (illustrative) fan, core "
                      "compressor and turbine maps; the bypass ratio follows the match."]}


@app.post("/simulate/turbojet/variable-geometry")
def variable_geometry_turbojet(inputs: VariableGeometryInput) -> dict[str, Any]:
    """Variable-area nozzle schedule + afterburner flame-stability for a turbojet.

    Computes the choked throat area dry and with reheat (how far the nozzle must
    open when the afterburner lights), and assesses the reheat operating point
    against a reduced-order flame-stability loop, including how the lean-blowout
    limit climbs with altitude.
    """

    try:
        result = variable_geometry_analysis(
            inputs.design.to_cycle_inputs(),
            inputs.afterburner_exit_temperature_K,
            afterburner_efficiency=inputs.afterburner_efficiency,
        )
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return result


@app.post("/simulate/turbofan/off-design", response_model=OffDesignEnvelopeOutput)
def simulate_turbofan_off_design(inputs: TurbofanOffDesignInput) -> OffDesignEnvelopeOutput:
    """Matched off-design envelope for the two-spool turbofan (separate flow).

    Calibrates both spools' choked-turbine matching constants from the
    ``design`` spec once, then solves the matched point at every grid node.
    """

    try:
        design = TurbofanCycleInputs(**inputs.design.model_dump())
        reference = calibrate_turbofan_reference(design)
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    def solve_point(altitude_m: float, mach: float, throttle_K: float) -> dict[str, Any]:
        return solve_turbofan_off_design(
            reference,
            altitude_m=altitude_m,
            mach=mach,
            turbine_inlet_temperature_K=throttle_K,
        )

    envelope = _build_off_design_envelope(
        "turbofan",
        inputs.grid,
        design_altitude_m=inputs.design.altitude_m,
        design_mach=inputs.design.mach,
        design_throttle_K=inputs.design.turbine_inlet_temperature_K,
        solve_point=solve_point,
    )
    envelope.design_thrust_kN = next(
        (p.thrust_kN for p in envelope.points if p.success), None
    )
    return envelope


# ---------------------------------------------------------------------------
# Mission profiles
# ---------------------------------------------------------------------------


def _mission_legs(profile: Any) -> list[MissionLeg]:
    """Convert validated mission segments into engine-core mission legs."""

    return [
        MissionLeg(
            altitude_m=seg.altitude_m,
            mach=seg.mach,
            throttle_K=seg.throttle_K,
            duration_s=seg.duration_s,
            name=seg.name,
        )
        for seg in profile.segments
    ]


@app.post("/mission/turbojet", response_model=MissionOutput)
def mission_turbojet(inputs: TurbojetMissionInput) -> MissionOutput:
    """Fly a mission profile on a turbojet, accumulating fuel burn and time.

    Calibrates the engine once, then matches each leg off-design at its
    altitude / Mach / throttle and integrates ``fuel_flow * duration``.
    """

    try:
        result = fly_turbojet_mission(
            inputs.design.to_cycle_inputs(),
            _mission_legs(inputs.profile),
            name=inputs.profile.name,
        )
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return MissionOutput.model_validate(result)


@app.post("/mission/turbofan", response_model=MissionOutput)
def mission_turbofan(inputs: TurbofanMissionInput) -> MissionOutput:
    """Fly a mission profile on a two-spool turbofan (separate flow)."""

    try:
        design = TurbofanCycleInputs(**inputs.design.model_dump())
        result = fly_turbofan_mission(
            design,
            _mission_legs(inputs.profile),
            name=inputs.profile.name,
        )
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return MissionOutput.model_validate(result)


# ---------------------------------------------------------------------------
# Side-by-side comparison
# ---------------------------------------------------------------------------


@app.post("/compare/engines", response_model=EngineComparisonOutput)
def compare_engines(inputs: EngineComparisonInput) -> EngineComparisonOutput:
    """Compare 2-5 engine specs side by side at their own design points."""

    cases: list[EngineComparisonCase] = []
    warnings: list[str] = []
    for spec in inputs.specs:
        try:
            if spec.engine_type == "turbojet":
                tj_input = spec.turbojet_input or TurbojetInput()
                output = run_turbojet_simulation(tj_input)
                cases.append(
                    EngineComparisonCase(
                        label=spec.label,
                        engine_type=spec.engine_type,
                        success=True,
                        thrust_kN=output.thrust_kN,
                        TSFC_kg_per_kN_hr=output.TSFC_kg_per_kN_hr,
                        thermal_efficiency_estimate=output.thermal_efficiency_estimate,
                        propulsive_efficiency_estimate=output.propulsive_efficiency_estimate,
                        overall_efficiency_estimate=output.overall_efficiency_estimate,
                        fuel_air_ratio=output.fuel_air_ratio,
                        nozzle_choked=output.nozzle_choked,
                    )
                )
            else:
                payload = {
                    "turbofan": spec.turbofan_input or TurbofanInput(),
                    "turboprop": spec.turboprop_input or TurbopropInput(),
                    "ramjet": spec.ramjet_input or RamjetInput(),
                    "scramjet": spec.scramjet_input or ScramjetInput(),
                }[spec.engine_type]
                output = _run_advanced(spec.engine_type, payload)
                cases.append(
                    EngineComparisonCase(
                        label=spec.label,
                        engine_type=spec.engine_type,
                        success=True,
                        thrust_kN=output.thrust_kN,
                        TSFC_kg_per_kN_hr=output.TSFC_kg_per_kN_hr,
                        thermal_efficiency_estimate=output.thermal_efficiency_estimate,
                        propulsive_efficiency_estimate=output.propulsive_efficiency_estimate,
                        overall_efficiency_estimate=output.overall_efficiency_estimate,
                        fuel_air_ratio=output.fuel_air_ratio,
                        nozzle_choked=output.nozzle_choked,
                    )
                )
        except HTTPException as exc:
            cases.append(
                EngineComparisonCase(
                    label=spec.label,
                    engine_type=spec.engine_type,
                    success=False,
                    error=str(exc.detail),
                )
            )
    if len({c.engine_type for c in cases}) > 1:
        warnings.append(
            "Comparison spans different engine families; thrust definitions and "
            "design Mach envelopes differ."
        )
    return EngineComparisonOutput(cases=cases, warnings=warnings)


# ---------------------------------------------------------------------------
# Reporting
# ---------------------------------------------------------------------------


@app.post("/reports/turbojet/pdf")
def turbojet_pdf_report(inputs: TurbojetInput) -> Response:
    """Generate a compact PDF performance report for a turbojet simulation."""

    try:
        result = simulate_turbojet_cycle(inputs.to_cycle_inputs())
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(
        content=build_turbojet_pdf_report(result, inputs=inputs.model_dump()),
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="propulsionlab-report.pdf"'},
    )


@app.post("/reports/{engine_type}/pdf")
def advanced_engine_pdf_report(
    engine_type: AdvancedEngineType,
    payload: Annotated[dict[str, Any], Body()] | None = None,
) -> Response:
    """Generate a compact PDF performance report for non-turbojet engines."""

    schema_by_engine = {
        "turbofan": TurbofanInput,
        "turboprop": TurbopropInput,
        "ramjet": RamjetInput,
        "scramjet": ScramjetInput,
    }
    solver_by_engine = {
        "turbofan": simulate_turbofan_cycle,
        "turboprop": simulate_turboprop_cycle,
        "ramjet": simulate_ramjet_cycle,
        "scramjet": simulate_scramjet_cycle,
    }
    try:
        inputs = schema_by_engine[engine_type].model_validate(payload or {})
        result = solver_by_engine[engine_type](inputs)
    except (CycleCalculationError, ValidationError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    title = f"PropulsionLab {engine_type.title()} Report"
    filename = f"propulsionlab-{engine_type}-report.pdf"
    return Response(
        content=build_turbojet_pdf_report(result, title, inputs.model_dump()),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/report/{lab}", tags=["reports"])
def study_report(lab: Literal["propulsion", "piston", "thrust"], body: ReportInput) -> Response:
    """Solve an engine and return an A4 engineering report of it, with the recorded study if one is sent. Nothing is stored."""

    routes: dict[str, dict[str, tuple[Any, type[BaseModel], str]]] = {
        "propulsion": {
            "/simulate/turbojet": (simulate_turbojet, TurbojetInput, "propulsion"),
            "/simulate/turbofan": (simulate_turbofan, TurbofanInput, "propulsion"),
            "/simulate/turboprop": (simulate_turboprop, TurbopropInput, "propulsion"),
            "/simulate/ramjet": (simulate_ramjet, RamjetInput, "propulsion"),
            "/simulate/scramjet": (simulate_scramjet, ScramjetInput, "propulsion"),
        },
        "piston": {"/piston/simulate": (piston_simulate, PistonSimulateInput, "piston")},
        "thrust": {
            "/thrust/simulate": (thrust_simulate, ThrustSimulateInput, "liquid"),
            "/thrust/solid": (thrust_solid, ThrustSolidInput, "solid"),
            "/thrust/hybrid": (thrust_hybrid, ThrustHybridInput, "hybrid"),
            "/thrust/electric": (thrust_electric, ThrustElectricInput, "electric"),
        },
    }
    if body.route not in routes[lab]:
        raise HTTPException(status_code=400, detail=f"{body.route} is not a solver of this laboratory.")
    solve, schema, family = routes[lab][body.route]
    try:
        inputs = schema.model_validate({**body.input, **({"include_trace": True} if lab == "piston" else {})})
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=[{"loc": e["loc"], "msg": e["msg"]} for e in exc.errors()]) from exc
    out = solve(inputs)  # a solver that fails raises its own error, and no report is written
    defaults = {k: f.default for k, f in schema.model_fields.items() if not f.is_required()}
    pdf = study_report_builder(lab, family, body.engine, inputs.model_dump(mode="json"), defaults, body.route, out if isinstance(out, dict) else out.model_dump(), body.study.model_dump(), APP_VERSION)
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="daslabs-{lab}-report.pdf"'})


# ---------------------------------------------------------------------------
# Python-API export
# ---------------------------------------------------------------------------


_EXPORT_MAP: dict[str, tuple[type[BaseModel], str, str]] = {
    "turbojet": (TurbojetInput, "/simulate/turbojet", "Turbojet"),
    "afterburning_turbojet": (TurbojetInput, "/simulate/turbojet", "Afterburning turbojet"),
    "turbofan": (TurbofanInput, "/simulate/turbofan", "Turbofan"),
    "turboprop": (TurbopropInput, "/simulate/turboprop", "Turboprop"),
    "ramjet": (RamjetInput, "/simulate/ramjet", "Ramjet"),
    "scramjet": (ScramjetInput, "/simulate/scramjet", "Scramjet"),
}


@app.post("/export/python")
def export_python(payload: PythonExportInput) -> Response:
    """Render a runnable, stdlib-only Python API-client script from UI state.

    Inputs are validated against the matching engine schema (normalising
    defaults), so the script POSTs exactly what the UI would and reproduces the
    same numbers.
    """

    schema, endpoint, label = _EXPORT_MAP[payload.engine_type]
    try:
        validated = schema.model_validate(payload.inputs)
    except ValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    script = generate_python_script(label, endpoint, validated.model_dump())
    filename = f"propulsionlab_{payload.engine_type}.py"
    return Response(
        content=script,
        media_type="text/x-python",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Presets
# ---------------------------------------------------------------------------


@app.get("/presets")
def presets() -> dict[str, Any]:
    """Return all bundled educational engine presets."""

    return load_engine_presets()


@app.get("/maps/compressor")
def compressor_map(
    design_pressure_ratio: float = 12.0,
    design_corrected_mass_flow: float = 50.0,
    design_efficiency: float = 0.86,
) -> dict[str, Any]:
    """Return a compressor map for the map viewer.

    The map is a clearly-labelled *synthetic, parametric* characteristic, not
    manufacturer data (see ``app/engine_core/compressor_maps.py``). Optional
    query parameters size it around a design point so the operating-point marker
    lands sensibly; the returned payload carries ``is_synthetic`` and ``source``.
    """

    try:
        cmap = synthetic_compressor_map(
            design_pressure_ratio=design_pressure_ratio,
            design_corrected_mass_flow=design_corrected_mass_flow,
            design_efficiency=design_efficiency,
        )
    except CycleCalculationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return cmap.to_dict()


@app.post("/simulate/turbojet/from-preset/{preset_name}", response_model=TurbojetOutput)
def simulate_turbojet_from_preset(
    preset_name: str,
    overrides: Annotated[TurbojetOverrideInput | None, Body()] = None,
) -> TurbojetOutput:
    """Simulate a turbojet preset with optional user overrides."""

    preset = find_preset(preset_name)
    if preset.get("engine_family", "turbojet") != "turbojet":
        raise HTTPException(
            status_code=400,
            detail=(
                f"Preset '{preset_name}' is a {preset.get('engine_family')} preset; "
                "use /simulate/{engine_type}/from-preset/{preset_name} instead."
            ),
        )
    default_inputs = dict(preset["default_inputs"])
    if overrides is not None:
        default_inputs.update(overrides.model_dump(exclude_none=True))
    inputs = TurbojetInput.model_validate(default_inputs)
    return run_turbojet_simulation(inputs)


@app.post(
    "/simulate/{engine_type}/from-preset/{preset_name}",
    response_model=AdvancedEngineOutput,
)
def simulate_advanced_from_preset(
    engine_type: AdvancedEngineType,
    preset_name: str,
    overrides: Annotated[dict[str, Any] | None, Body()] = None,
) -> AdvancedEngineOutput:
    """Simulate an advanced-engine preset with optional user overrides."""

    preset = find_preset(preset_name)
    if preset.get("engine_family") != engine_type:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Preset '{preset_name}' is not a {engine_type} preset "
                f"(it is {preset.get('engine_family', preset.get('engine_type', 'unknown'))})."
            ),
        )
    default_inputs = dict(preset["default_inputs"])
    if overrides:
        default_inputs.update(
            {k: v for k, v in overrides.items() if v is not None}
        )
    schema_by_engine = {
        "turbofan": TurbofanInput,
        "turboprop": TurbopropInput,
        "ramjet": RamjetInput,
        "scramjet": ScramjetInput,
    }
    try:
        inputs = schema_by_engine[engine_type].model_validate(default_inputs)
    except ValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _run_advanced(engine_type, inputs)
