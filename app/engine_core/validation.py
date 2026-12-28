"""Run PropulsionLab against certified engine data and report the disagreement.

The library in ``app/data/validation_cases.json`` carries, for 26 real engines,
the two quantities the ICAO Aircraft Engine Emissions Databank publishes that a
cycle solver can be judged on: bypass ratio and overall pressure ratio as
*inputs*, and rated sea-level-static thrust and takeoff fuel flow as *outputs*.
Their ratio is a certified TSFC that PropulsionLab had no hand in producing.

What is and is not validated
----------------------------
**TSFC is validated. Thrust is not.** Thrust scales with air mass flow, which
the databank does not publish; back-solving mass flow from rated thrust would
make the thrust comparison circular and meaningless. TSFC is very nearly
independent of mass flow, so it is the honest figure of merit here.

The one rule that makes this validation rather than curve-fitting
----------------------------------------------------------------
The databank does not publish turbine inlet temperature, component
efficiencies, or the split of overall pressure ratio between fan and core.
Those come from ``ASSUMPTIONS`` below — **a single fixed set applied
identically to all 26 engines**. Nothing is fitted per engine. A model that
only matches after per-engine tuning has demonstrated nothing, so the numbers
this module reports include whatever systematic error that costs.

Turbine inlet temperature is not published either. It is set by one fixed
rule tied to published pressure ratio (``turbine_inlet_temperature_for``),
which cannot capture how far individual engines depart from the trend over
1968 to 2016, so a systematic offset is expected. The point of the
exercise is the *trend*: whether the solver tracks certified TSFC across a
sixteen-fold range of bypass ratio and a fourfold range of pressure ratio.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.engine_core.accuracy import agreement
from app.engine_core.accuracy import spearman as _spearman  # noqa: F401  (tests read it here)
from app.engine_core.turbofan import simulate_turbofan_cycle
from app.schemas import TurbofanInput

_DATA = Path(__file__).resolve().parent.parent / "data" / "validation_cases.json"

# One fixed assumption set, applied to every engine without exception. These are
# ordinary preliminary-design values, chosen once and left alone; they are not
# swept or fitted to reduce the errors reported below.
ASSUMPTIONS: dict[str, Any] = {
    "fan_efficiency": 0.89,
    "compressor_efficiency": 0.88,
    "hp_turbine_efficiency": 0.90,
    "lp_turbine_efficiency": 0.90,
    "combustor_efficiency": 0.99,
    "combustor_pressure_loss_fraction": 0.05,
    "mechanical_efficiency": 0.99,
    "core_nozzle_efficiency": 0.95,
    "bypass_nozzle_efficiency": 0.94,
    "inlet_pressure_recovery": 0.98,
    "fuel_heating_value_J_kg": 43.0e6,
    # Thrust is not validated (see module docstring), so mass flow only has to
    # be a sane number — TSFC is insensitive to it.
    "total_mass_flow_air_kg_s": 200.0,
}

# Sea-level static takeoff, the condition the databank certifies. Until 28 December 2026 this said Mach 0.05, which
# charged every engine about 17 m/s of ram drag its certification test never had. That one condition was worth about
# 6 points of the reported bias. Both sets of figures are kept: see `condition_study` and CONDITION_HISTORY.
SEA_LEVEL_STATIC = {"altitude_m": 0.0, "mach": 0.0}
CONDITION_HISTORY = {"mach_before": 0.05, "mach_now": 0.0, "changed": "2026-12-28",
                     "reason": "The databank certifies at zero airspeed. The solver runs there and its result is continuous down to Mach 0, so the small Mach number had no purpose."}


def fan_pressure_ratio_for(bypass_ratio: float) -> float:
    """Split the published overall pressure ratio between fan and core.

    The databank publishes only the *overall* ratio, so the fan's share has to
    be assumed. Real fan pressure ratio falls as bypass ratio rises, because the
    two jet velocities have to stay matched; this is the standard monotonic
    relation used in preliminary design, and it lands where you would expect —
    about 2.6 at a bypass ratio of 0.6, 1.6 at 5, and 1.4 at 11.

    It is a fixed function of published bypass ratio and nothing else. It is not
    fitted per engine and was not adjusted after seeing the errors.
    """

    return 1.2 + 2.6 / (bypass_ratio + 1.2)


def turbine_inlet_temperature_for(overall_pressure_ratio: float) -> float:
    """Assume turbine inlet temperature from the published pressure ratio.

    The databank does not publish it, and a single value for all engines is
    knowingly unphysical: this library spans 1968 to 2016, over which real
    turbine inlet temperatures rose by roughly 500 K. Holding it at 1500 K
    left three engines with no solution at all — a bypass-11 fan cannot be
    driven by a turbine that cold, which is correct physics, not a solver bug.

    Pressure ratio and turbine temperature rose together for real
    thermodynamic reasons, so this ties one to the other. The coefficients are
    anchored to published practice — about 1200 K at a pressure ratio of 13
    (JT3D era), about 1760 K at 47 (GEnx era) — and were fixed *before* any
    error was computed. They have not been adjusted since.

    It is an assumption, not data. It is the largest single source of the
    disagreement this module reports.
    """

    return 1000.0 + 16.0 * overall_pressure_ratio


@dataclass(frozen=True)
class CaseResult:
    """One engine, compared against its certified figure."""

    icao_uid: str
    name: str
    manufacturer: str
    bypass_ratio: float
    overall_pressure_ratio: float
    reference_tsfc: float
    predicted_tsfc: float

    @property
    def error_fraction(self) -> float:
        return (self.predicted_tsfc - self.reference_tsfc) / self.reference_tsfc

    @property
    def error_percent(self) -> float:
        return 100.0 * self.error_fraction


def load_cases() -> dict[str, Any]:
    return json.loads(_DATA.read_text(encoding="utf-8"))


def run_case(case: dict[str, Any], level: int = 0, change: dict[str, Any] | None = None) -> CaseResult:
    """Solve one engine at its certified condition with the fixed assumptions.

    ``level`` picks the property model (docs/platform/PHYSICS_GAPS.md): 0 is the constant-cp solver, 1 the
    variable-property solver. The assumption set is identical for both, so the difference between the two
    summaries is the property model alone. ``change`` moves assumptions for the sensitivity study only.
    """

    bpr = float(case["bypass_ratio"])
    opr = float(case["overall_pressure_ratio"])
    fpr = fan_pressure_ratio_for(bpr)

    payload = dict(ASSUMPTIONS)
    payload.update(SEA_LEVEL_STATIC)
    payload["bypass_ratio"] = bpr
    payload["fan_pressure_ratio"] = fpr
    payload["turbine_inlet_temperature_K"] = turbine_inlet_temperature_for(opr)
    # Overall ratio is fan x core, so the core carries whatever the fan does not.
    payload["core_compressor_pressure_ratio"] = opr / fpr

    change = dict(change or {})
    payload["turbine_inlet_temperature_K"] += change.pop("tit", 0.0)
    payload.update(change)

    if level == 1:
        from app.engine_core.thermo.turbofan_l1 import simulate_turbofan_l1
        result = simulate_turbofan_l1(TurbofanInput(**payload))
        if not result["valid"]:
            raise RuntimeError(f"{case['name']}: Level 1 result invalid: {result['invalid_reason']}")
    else:
        result = simulate_turbofan_cycle(TurbofanInput(**payload))
    predicted = float(result["TSFC_kg_per_N_s"])
    return CaseResult(
        icao_uid=case["icao_uid"],
        name=case["name"],
        manufacturer=case["manufacturer"],
        bypass_ratio=bpr,
        overall_pressure_ratio=opr,
        reference_tsfc=float(case["reference_tsfc_kg_per_N_s"]),
        predicted_tsfc=predicted,
    )


def run_all(level: int = 0) -> list[CaseResult]:
    return [run_case(c, level) for c in load_cases()["cases"]]


def attempt(case: dict[str, Any], level: int = 0, change: dict[str, Any] | None = None) -> dict[str, Any]:
    """One engine as an agreement case. A solver refusal is recorded with its reason, never dropped."""

    base = {"id": case["icao_uid"], "name": case["name"], "reference": float(case["reference_tsfc_kg_per_N_s"])}
    try:
        return {**base, "predicted": run_case(case, level, change).predicted_tsfc}
    except (ValueError, RuntimeError, ArithmeticError) as exc:
        return {**base, "failed": str(exc)}


def as_cases(results: list[CaseResult]) -> list[dict[str, Any]]:
    return [{"id": r.icao_uid, "name": r.name, "reference": r.reference_tsfc, "predicted": r.predicted_tsfc} for r in results]


# What each older field name of the report means in the shared vocabulary (engine_core/accuracy.py).
_OLD_NAMES = {"mean_signed_error_percent": "mspe", "mean_absolute_error_percent": "mape", "median_absolute_error_percent": "mdape",
              "worst_absolute_error_percent": "maxape", "rank_correlation": "rank_correlation"}
_INTERVAL_KEYS = ("mean_signed_error_percent", "mean_absolute_error_percent", "rank_correlation")


def summarise(results: list[CaseResult]) -> dict[str, Any]:
    """Headline agreement under the report's original field names. The numbers come from accuracy.agreement."""

    a = agreement(as_cases(results))
    return {
        "count": a["evaluated"], "over_count": a["over"],
        **{old: a[new] for old, new in _OLD_NAMES.items()},
        "confidence_level": a["confidence_level"], "bootstrap_iterations": a["bootstrap_iterations"],
        **{f"{old}_interval": list(a["intervals"][_OLD_NAMES[old]]) for old in _INTERVAL_KEYS},
    }


@lru_cache(maxsize=2)
def _library(level: int) -> tuple[dict[str, Any], ...]:
    return tuple(attempt(c, level) for c in load_cases()["cases"])


def library(level: int = 0) -> list[dict[str, Any]]:
    """Every engine of the library as an agreement case. Solved once: the data and the assumptions are both fixed."""

    return [dict(c) for c in _library(level)]


# One assumption at a time. The steps are ordinary preliminary-design uncertainties, chosen for being round numbers.
_STEPS: tuple[tuple[str, str, dict[str, Any]], ...] = (
    ("mach", "Flight Mach 0.05 instead of 0 (used until 28 Dec 2026)", {"mach": 0.05}),
    ("tit_up", "Turbine inlet temperature + 50 K", {"tit": 50.0}),
    ("tit_down", "Turbine inlet temperature - 50 K", {"tit": -50.0}),
    ("recovery", "Inlet recovery 1.00 instead of 0.98", {"inlet_pressure_recovery": 1.0}),
    ("nozzles", "Both nozzle efficiencies 0.98", {"core_nozzle_efficiency": 0.98, "bypass_nozzle_efficiency": 0.98}),
    ("hpt", "High-pressure turbine efficiency + 0.01", {"hp_turbine_efficiency": 0.91}),
    ("lpt", "Low-pressure turbine efficiency + 0.01", {"lp_turbine_efficiency": 0.91}),
    ("fan", "Fan efficiency + 0.01", {"fan_efficiency": 0.90}),
    ("compressor", "Compressor efficiency + 0.01", {"compressor_efficiency": 0.89}),
    ("lhv", "Fuel heating value 43.2 MJ/kg instead of 43.0", {"fuel_heating_value_J_kg": 43.2e6}),
    ("massflow", "Air mass flow doubled", {"total_mass_flow_air_kg_s": 400.0}),
)


@lru_cache(maxsize=2)
def condition_study(level: int = 0) -> tuple[dict[str, Any], ...]:
    """How far the bias moves when one assumption moves. A sensitivity: none of these is adopted because it agrees better."""

    out = []
    for key, label, change in _STEPS:
        done = [attempt(c, level, change) for c in load_cases()["cases"]]
        a = agreement(done, with_intervals=False)
        solved = {c["id"] for c in done if "predicted" in c}  # compare like with like if a change stops an engine solving
        base = agreement([c for c in library(level) if c["id"] in solved], with_intervals=False)
        out.append({"id": key, "change": label, "mspe": a["mspe"], "mape": a["mape"], "rank_correlation": a["rank_correlation"],
                    "shift_mspe_points": a["mspe"] - base["mspe"], "evaluated": a["evaluated"], "attempted": a["attempted"]})
    return tuple(out)
