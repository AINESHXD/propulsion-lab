"""Pydantic schemas for the ThrustLab HTTP API.

The physics lives in ``app/engine_core/rocket`` (liquid.py, cycles.py); these wrap it for the browser, SI in and SI
out, the way schemas_piston.py wraps PistonLab. Kept apart from the main schemas so the ThrustLab surface stays out of
the public API schema until launch.

A cycle that cannot reach the requested chamber pressure does not fail the request: the chamber and nozzle are still
rated, and ``cycle_error`` says why the cycle has no solution, so the console can show both.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.engine_core.rocket.cycles import CYCLES, engine_cycle
from app.engine_core.rocket.gallery import ENGINES, ambient_pressure_Pa
from app.engine_core.rocket.liquid import G0, liquid_performance
from app.engine_core.rocket.thermo import pairs, reactant, tables
from app.engine_core.types import CycleCalculationError

Cycle = Literal["pressure_fed", "gas_generator", "staged_fuel_rich", "staged_ox_rich", "full_flow", "expander"]
ALTITUDES_KM = [0, 2, 5, 8, 11, 15, 20, 25, 30, 40, 50, 60, 80, 100]


class ThrustSimulateInput(BaseModel):
    """One liquid rocket engine: propellants, operating point, nozzle, size and cycle."""

    model_config = ConfigDict(extra="forbid")

    propellants: str = Field("LOX/RP1", description="Propellant pair, e.g. LOX/LH2; see GET /thrust/propellants")
    mixture_ratio: float = Field(2.36, gt=0, description="Oxidiser to fuel mass ratio, O/F")
    chamber_pressure_Pa: float = Field(9.7e6, ge=0.5e6, le=35e6)
    area_ratio: float = Field(16.0, ge=1.5, le=400.0, description="Nozzle exit to throat area")
    cycle: Cycle = "gas_generator"
    thrust_N: float | None = Field(845e3, gt=0, description="Size the engine to this thrust ...")
    thrust_at: Literal["vacuum", "sea_level"] = "sea_level"
    throat_diameter_m: float | None = Field(None, gt=0, description="... or to this throat diameter")
    eta_cstar: float | None = Field(None, ge=0.8, le=1.0, description="c* efficiency; default by propellant")
    nozzle: Literal["bell", "conical"] = "bell"
    half_angle_deg: float = Field(15.0, ge=5.0, le=30.0, description="Conical nozzle half-angle")
    altitude_m: float = Field(0.0, ge=0.0, le=200_000.0, description="Altitude for the 'here' figures")
    pump_efficiency: float = Field(0.70, ge=0.3, le=0.95)
    turbine_efficiency: float | None = Field(None, ge=0.3, le=0.95)
    turbine_inlet_K: float | None = Field(None, ge=400.0, le=1400.0)

    @model_validator(mode="after")
    def _check(self) -> "ThrustSimulateInput":
        if self.propellants not in pairs():
            raise ValueError(f"Unknown propellant pair {self.propellants!r}; choose one of {', '.join(pairs())}.")
        if self.throat_diameter_m is not None:
            self.thrust_N = None
        if self.thrust_N is None and self.throat_diameter_m is None:
            raise ValueError("Give a thrust or a throat diameter.")
        return self


class AltitudePoint(BaseModel):
    altitude_m: float
    ambient_pressure_Pa: float
    isp_s: float
    thrust_N: float
    separated: bool


class ThrustSimulateOutput(BaseModel):
    """Engine-level figures (the chamber plus any dumped turbine exhaust), the chamber detail, and the cycle."""

    isp_vacuum_s: float
    isp_sea_level_s: float
    isp_here_s: float
    thrust_vacuum_N: float
    thrust_sea_level_N: float
    thrust_here_N: float
    mass_flow_kg_s: float
    ambient_pressure_Pa: float
    separated_here: bool
    chamber: dict[str, Any]
    cycle: dict[str, Any] | None
    cycle_error: str | None
    altitude_curve: list[AltitudePoint]


def run_thrust_simulation(p: ThrustSimulateInput) -> ThrustSimulateOutput:
    pa = ambient_pressure_Pa(p.altitude_m)
    ch = liquid_performance(
        p.propellants, p.mixture_ratio, p.chamber_pressure_Pa, p.area_ratio,
        throat_diameter_m=p.throat_diameter_m, thrust_N=p.thrust_N, thrust_at=p.thrust_at, ambient_Pa=pa,
        eta_cstar=p.eta_cstar, nozzle=p.nozzle, half_angle_deg=p.half_angle_deg)
    cyc, err = None, None
    try:
        cyc = engine_cycle(ch, p.cycle, eta_pump=p.pump_efficiency, eta_turbine=p.turbine_efficiency,
                           turbine_inlet_K=p.turbine_inlet_K)
    except CycleCalculationError as exc:
        err = str(exc)
    # engine-level: any dumped turbine exhaust adds its own (roughly constant) thrust and flow to the chamber's
    extra_F = (cyc["engine_thrust_vacuum_N"] - ch["thrust_vacuum_N"]) if cyc else 0.0
    mdot = cyc["engine_mass_flow_kg_s"] if cyc else ch["mass_flow_kg_s"]
    Ae = ch["exit_diameter_m"] ** 2 * 3.141592653589793 / 4.0
    F = lambda pa_: ch["thrust_vacuum_N"] + extra_F - pa_ * Ae  # noqa: E731
    curve = []
    for km in ALTITUDES_KM:
        pk = ambient_pressure_Pa(km * 1000.0)
        curve.append(AltitudePoint(altitude_m=km * 1000.0, ambient_pressure_Pa=pk, isp_s=F(pk) / mdot / G0, thrust_N=F(pk),
                                   separated=ch["exit_pressure_Pa"] < 0.4 * pk))
    return ThrustSimulateOutput(
        isp_vacuum_s=F(0.0) / mdot / G0, isp_sea_level_s=F(101_325.0) / mdot / G0, isp_here_s=F(pa) / mdot / G0,
        thrust_vacuum_N=F(0.0), thrust_sea_level_N=F(101_325.0), thrust_here_N=F(pa), mass_flow_kg_s=mdot,
        ambient_pressure_Pa=pa, separated_here=ch["exit_pressure_Pa"] < 0.4 * pa,
        chamber=ch, cycle=cyc, cycle_error=err, altitude_curve=curve)


class ThrustSweepInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base: ThrustSimulateInput = Field(default_factory=ThrustSimulateInput)
    parameter: Literal["mixture_ratio", "chamber_pressure_Pa", "area_ratio"] = "mixture_ratio"
    values: list[float] = Field(..., min_length=2, max_length=40)


class ThrustSweepPoint(BaseModel):
    value: float
    ok: bool
    isp_vacuum_s: float | None = None
    isp_sea_level_s: float | None = None
    chamber_temperature_K: float | None = None
    cstar_m_s: float | None = None
    error: str | None = None


class ThrustSweepOutput(BaseModel):
    parameter: str
    points: list[ThrustSweepPoint]


def run_thrust_sweep(s: ThrustSweepInput) -> ThrustSweepOutput:
    pts = []
    for v in s.values:
        try:
            r = run_thrust_simulation(s.base.model_copy(update={s.parameter: v}))
            pts.append(ThrustSweepPoint(value=v, ok=True, isp_vacuum_s=r.isp_vacuum_s, isp_sea_level_s=r.isp_sea_level_s,
                                        chamber_temperature_K=r.chamber["chamber_temperature_K"], cstar_m_s=r.chamber["cstar_m_s"]))
        except (CycleCalculationError, ValueError) as exc:
            pts.append(ThrustSweepPoint(value=v, ok=False, error=str(exc)))
    return ThrustSweepOutput(parameter=s.parameter, points=pts)


def propellant_catalogue() -> dict:
    """The propellant pairs the tables cover, with their mixture-ratio and chamber-pressure ranges."""

    t = tables()
    return {
        "chamber_pressure_MPa": [t["pc_MPa"][0], t["pc_MPa"][-1]],
        "cycles": list(CYCLES),
        "pairs": [{"id": k, "oxidiser": reactant(v["ox"])["name"], "fuel": reactant(v["fuel"])["name"],
                   "mixture_ratio": [v["of"][0], v["of"][-1]]} for k, v in t["pairs"].items()],
    }


def gallery() -> list[dict]:
    return ENGINES
