"""Pydantic schemas for the ThrustLab HTTP API.

The physics lives in ``app/engine_core/rocket`` (liquid.py, cycles.py); these wrap it for the browser, SI in and SI
out, the way schemas_piston.py wraps PistonLab. Kept apart from the main schemas so the ThrustLab surface stays out of
the public API schema until launch.

A cycle that cannot reach the requested chamber pressure does not fail the request: the chamber and nozzle are still
rated, and ``cycle_error`` says why the cycle has no solution, so the console can show both.
"""

from __future__ import annotations

import math

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.engine_core.rocket.cycles import CYCLES, engine_cycle
from app.engine_core.rocket.gallery import ENGINES, ambient_pressure_Pa
from app.engine_core.rocket.liquid import G0, liquid_performance
from app.model_status import ModelStatus, status, sweep_status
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
    model_status: ModelStatus | None = None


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
        chamber=ch, cycle=cyc, cycle_error=err, altitude_curve=curve,
        model_status=status(
            "ThrustLab", "liquid: equilibrium chamber, frozen and shifting expansion", 1, validation="liquid",
            invalid_reason=("The nozzle exit pressure is under 40% of ambient here (Summerfield): the flow separates, "
                            "so the attached-flow thrust is not reliable."
                            if ch["exit_pressure_Pa"] < 0.4 * pa else
                            f"The engine cycle could not be closed: {err} Engine-level figures are the chamber's alone."
                            if err else None)))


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
    model_status: ModelStatus | None = None


def run_thrust_sweep(s: ThrustSweepInput) -> ThrustSweepOutput:
    pts, sts = [], []
    for v in s.values:
        try:
            r = run_thrust_simulation(s.base.model_copy(update={s.parameter: v}))
            if r.model_status is not None:
                sts.append(r.model_status)
            pts.append(ThrustSweepPoint(value=v, ok=True, isp_vacuum_s=r.isp_vacuum_s, isp_sea_level_s=r.isp_sea_level_s,
                                        chamber_temperature_K=r.chamber["chamber_temperature_K"], cstar_m_s=r.chamber["cstar_m_s"]))
        except (CycleCalculationError, ValueError) as exc:
            pts.append(ThrustSweepPoint(value=v, ok=False, error=str(exc)))
    ms = sweep_status(sts, sum(1 for q in pts if not q.ok), division="ThrustLab", model="liquid engine", level=1,
                      validation="liquid")
    return ThrustSweepOutput(parameter=s.parameter, points=pts, model_status=ms)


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


# ------------------------------------------------------------------ solid rocket motors

from app.engine_core.rocket.gallery import SOLID_MOTORS  # noqa: E402
from app.engine_core.rocket.solid import PROPELLANTS as SOLID_PROPELLANTS, Segment, erosive_burning_check, solid_motor  # noqa: E402
from app.engine_core.rocket.solid_transient import chamber_filling  # noqa: E402


class SolidSegmentInput(BaseModel):
    """One grain segment. BATES: a cylinder with a round core (ends burn unless inhibited); tube: core only;
    end-burner: burns from one face; star: an n-pointed port."""

    model_config = ConfigDict(extra="forbid")

    kind: Literal["bates", "tube", "endburner", "star"] = "bates"
    outer_diameter: float = Field(..., gt=0.005, le=6.0, description="Propellant outer diameter, m")
    length: float = Field(..., gt=0.005, le=60.0, description="m")
    core_diameter: float = Field(0.0, ge=0.0, description="m (bates, tube)")
    inhibit_ends: bool = False
    points: int = Field(6, ge=3, le=16)
    star_outer: float = Field(0.0, ge=0.0, description="m, radius to the star tips")
    star_inner: float = Field(0.0, ge=0.0, description="m, radius to the valleys")

    @model_validator(mode="after")
    def _check(self) -> "SolidSegmentInput":
        R = self.outer_diameter / 2
        if self.kind in ("bates", "tube") and not 0 < self.core_diameter < self.outer_diameter:
            raise ValueError("A core grain needs a core diameter between zero and the outer diameter.")
        if self.kind == "star" and not 0 < self.star_inner < self.star_outer < R:
            raise ValueError("A star needs 0 < valley radius < tip radius < outer radius.")
        return self


class ThrustSolidInput(BaseModel):
    """A solid motor: propellant, grain, nozzle, and the altitude it fires at."""

    model_config = ConfigDict(extra="forbid")

    propellant: Literal["PBAN", "APCP", "KNSU"] = "APCP"
    segments: list[SolidSegmentInput] = Field(..., min_length=1, max_length=8)
    throat_diameter_m: float = Field(..., gt=0.001, le=3.0)
    area_ratio: float = Field(6.0, ge=1.0, le=100.0)
    divergence: float | None = Field(None, ge=0.9, le=1.0, description="Contoured nozzle's divergence factor")
    half_angle_deg: float = Field(15.0, ge=5.0, le=30.0, description="Conical nozzle half-angle")
    altitude_m: float = Field(0.0, ge=0.0, le=200_000.0)
    chamber_free_volume_m3: float = Field(0.0, ge=0.0, le=50.0,
                                          description="Free volume beyond the grain ports (heads, convergent), for the "
                                                      "chamber-filling solution")

    @model_validator(mode="after")
    def _check(self) -> "ThrustSolidInput":
        if self.throat_diameter_m >= min(s.outer_diameter for s in self.segments):
            raise ValueError("The throat must be smaller than the grain.")
        return self


class SolidCurvePoint(BaseModel):
    time_s: float
    web_m: float
    burn_rate_m_s: float
    exit_pressure_Pa: float
    chamber_pressure_Pa: float
    thrust_N: float
    kn: float
    burning_area_m2: float
    mass_flow_kg_s: float


class ThrustSolidOutput(BaseModel):
    propellant: str
    propellant_name: str
    burn_time_s: float
    total_impulse_Ns: float
    total_impulse_vacuum_Ns: float
    average_thrust_N: float
    peak_thrust_N: float
    peak_pressure_Pa: float
    average_pressure_Pa: float
    propellant_mass_kg: float
    isp_s: float
    isp_vacuum_s: float
    kn_initial: float
    kn_max: float
    exit_diameter_m: float
    cstar_m_s: float
    chamber_temperature_K: float
    gamma: float
    web_m: float
    exit_mach: float | None = None
    impulse_class: str
    ambient_pressure_Pa: float
    warnings: list[str]
    curve: list[SolidCurvePoint]
    transient: dict | None = None
    erosive_burning: dict | None = None
    model_status: ModelStatus | None = None


SOLID_SEPARATION_LIMIT = 0.05   # share of vacuum impulse delivered with separated flow


def run_solid(p: ThrustSolidInput) -> ThrustSolidOutput:
    pa = ambient_pressure_Pa(p.altitude_m)
    segs = [Segment(**s.model_dump()) for s in p.segments]
    m = solid_motor(p.propellant, segs, p.throat_diameter_m, p.area_ratio, ambient_Pa=pa, half_angle_deg=p.half_angle_deg,
                    divergence=p.divergence)
    warn = []
    if m.get("separated_steps"):
        warn.append("Exit pressure falls under 40% of ambient during the burn (Summerfield): the flow may separate from the "
                    "nozzle wall, and the attached-flow thrust shown for those instants is not reliable. Where it came out "
                    "negative it is shown as zero.")
    if m["peak_pressure_Pa"] > 15e6:
        warn.append(f"Peak chamber pressure {m['peak_pressure_Pa'] / 1e6:.1f} MPa: beyond most cases. Open the throat or cut the burning area.")
    if m["peak_pressure_Pa"] < 1e6:
        warn.append("Chamber pressure under 1 MPa: many propellants burn erratically or chuff this low. Close the throat.")
    if m["kn_max"] > 1.3 * m["kn_initial"]:
        warn.append("Strongly progressive: the burning area grows a lot as the grain burns, so pressure and thrust climb.")
    P = SOLID_PROPELLANTS[p.propellant]
    lam = p.divergence if p.divergence is not None else 0.5 * (1 + math.cos(math.radians(p.half_angle_deg)))
    tr = chamber_filling(p.propellant, segs, p.throat_diameter_m, p.area_ratio, ambient_Pa=pa,
                         nozzle_factor=lam * P.eta_cf, extra_free_volume_m3=p.chamber_free_volume_m3)
    if not tr["solved"]:
        warn.append("Ignition and tail-off not computed: " + tr["failure_reason"])
    ero = erosive_burning_check(m["curve"], segs)
    if ero["applicable"] and ero["verdict"] != "non-erosive":
        w0 = ero["worst"]
        warn.append(f"Core mass flux at the aft end of the port reaches {w0['core_mass_flux_lb_s_in2']:.2f} lb/s-in^2 at "
                    f"{w0['chamber_pressure_psia']:.0f} psia ({ero['verdict']}; Rogers' non-erosive limit there is "
                    f"{w0['non_erosive_limit_lb_s_in2']:g}, maximum recommended {w0['max_recommended_lb_s_in2']:g}). "
                    "Rogers' figures come from a composite propellant's data. Erosive burning is not modelled, so the early "
                    "pressure and thrust shown are likely low. Open the port or the throat.")
    keep = {k: m[k] for k in ThrustSolidOutput.model_fields if k in m}
    curve = [SolidCurvePoint(**{k: q[k] for k in SolidCurvePoint.model_fields}) for q in m["curve"]]
    # Invalid only when separation carries a material part of the impulse; tail-off separation,
    # which every motor goes through, stays a warning.
    sep = m.get("separated_impulse_fraction", 0.0)
    ms = status("ThrustLab", "solid: quasi-steady ballistics, constant gamma", 0, validation="solid",
                invalid_reason=(f"The nozzle flow is separated (Summerfield) while {sep * 100:.0f}% of the impulse is "
                                "delivered; the attached-flow thrust is not reliable there." if sep > SOLID_SEPARATION_LIMIT
                                else None))
    return ThrustSolidOutput(**{**keep, "ambient_pressure_Pa": pa, "warnings": warn, "curve": curve, "transient": tr,
                                "erosive_burning": ero, "model_status": ms})


def solid_catalogue() -> dict:
    return {"propellants": [{"id": k, "name": v.name, "density_kg_m3": v.density, "burn_rate_ref_m_s": v.r_ref, "p_ref_Pa": v.p_ref,
                             "n": v.n, "cstar_m_s": v.cstar, "chamber_temperature_K": v.T_c, "source": v.source}
                            for k, v in SOLID_PROPELLANTS.items()]}


def solid_gallery() -> list[dict]:
    return SOLID_MOTORS


# ------------------------------------------------------------------ hybrid motors

from app.engine_core.rocket.gallery import HYBRID_MOTORS  # noqa: E402
from app.engine_core.rocket.hybrid import FUELS as HYBRID_FUELS, hybrid_motor  # noqa: E402


class ThrustHybridInput(BaseModel):
    """A hybrid motor: oxidiser flow and load, fuel grain, nozzle, altitude."""

    model_config = ConfigDict(extra="forbid")

    propellants: Literal["N2O/HTPB", "N2O/PARAFFIN"] = "N2O/PARAFFIN"
    ox_mass_flow_kg_s: float = Field(..., gt=0.01, le=500.0)
    ox_mass_kg: float = Field(..., gt=0.05, le=200_000.0)
    port_diameter_m: float = Field(..., gt=0.003, le=5.0)
    grain_outer_diameter_m: float = Field(..., gt=0.01, le=6.0)
    grain_length_m: float = Field(..., gt=0.02, le=30.0)
    ports: int = Field(1, ge=1, le=7)
    throat_diameter_m: float = Field(..., gt=0.002, le=3.0)
    area_ratio: float = Field(5.0, ge=1.5, le=150.0)
    eta_cstar: float = Field(0.92, ge=0.8, le=1.0)
    altitude_m: float = Field(0.0, ge=0.0, le=200_000.0)

    @model_validator(mode="after")
    def _check(self) -> "ThrustHybridInput":
        if self.port_diameter_m >= self.grain_outer_diameter_m:
            raise ValueError("The port must be narrower than the grain.")
        return self


class HybridCurvePoint(BaseModel):
    time_s: float
    chamber_pressure_Pa: float
    thrust_N: float
    mixture_ratio: float
    port_diameter_m: float
    ox_flux_kg_m2_s: float
    regression_rate_m_s: float
    fuel_mass_flow_kg_s: float
    isp_s: float
    exit_pressure_Pa: float
    cstar_m_s: float
    chamber_temperature_K: float
    exit_mach: float | None = None
    exit_velocity_m_s: float | None = None
    chamber_gamma: float | None = None


class ThrustHybridOutput(BaseModel):
    pair: str
    fuel_name: str
    burn_time_s: float
    total_impulse_Ns: float
    total_impulse_vacuum_Ns: float
    average_thrust_N: float
    peak_thrust_N: float
    peak_pressure_Pa: float
    isp_s: float
    isp_vacuum_s: float
    oxidiser_used_kg: float
    fuel_burned_kg: float
    average_mixture_ratio: float
    initial_mixture_ratio: float
    final_mixture_ratio: float
    initial_flux_kg_m2_s: float
    final_port_diameter_m: float
    burned_through: bool
    fuel_left_kg: float
    exit_diameter_m: float
    ambient_pressure_Pa: float
    warnings: list[str]
    valid: bool = True
    invalid_reason: str | None = None
    curve: list[HybridCurvePoint]
    model_status: ModelStatus | None = None


def run_hybrid(p: ThrustHybridInput) -> ThrustHybridOutput:
    pa = ambient_pressure_Pa(p.altitude_m)
    m = hybrid_motor(p.propellants, p.ox_mass_flow_kg_s, p.ox_mass_kg, p.port_diameter_m, p.grain_outer_diameter_m, p.grain_length_m,
                     p.throat_diameter_m, p.area_ratio, ports=p.ports, ambient_Pa=pa, eta_cstar=p.eta_cstar)
    keep = {k: m[k] for k in ThrustHybridOutput.model_fields if k in m}
    curve = [HybridCurvePoint(**{k: q[k] for k in HybridCurvePoint.model_fields}) for q in m["curve"]]
    ms = status("ThrustLab", "hybrid: regression-rate ballistics, equilibrium tables", 1, validation="hybrid",
                invalid_reason=None if m.get("valid", True) else m.get("invalid_reason") or "Outside the model range.")
    return ThrustHybridOutput(**{**keep, "ambient_pressure_Pa": pa, "curve": curve, "model_status": ms})


def hybrid_catalogue() -> dict:
    return {"fuels": [{"id": k, "name": v.name, "density_kg_m3": v.density, "a": v.a, "n": v.n, "source": v.source} for k, v in HYBRID_FUELS.items()]}


def hybrid_gallery() -> list[dict]:
    return HYBRID_MOTORS


# ------------------------------------------------------------------ electric thrusters

from app.engine_core.rocket.electric import PROPELLANTS as ELECTRIC_PROPELLANTS, mission, thruster  # noqa: E402
from app.engine_core.rocket.gallery import ELECTRIC_THRUSTERS  # noqa: E402


class ThrustElectricInput(BaseModel):
    """An ion or Hall thruster at a voltage and current, and the spacecraft it pushes."""

    model_config = ConfigDict(extra="forbid")

    kind: Literal["ion", "hall"] = "ion"
    propellant: Literal["Xe", "Kr", "Ar"] = "Xe"
    voltage_V: float = Field(..., ge=100.0, le=5000.0, description="Beam voltage (ion) or discharge voltage (Hall)")
    current_A: float = Field(..., gt=0.05, le=200.0, description="Beam current (ion) or discharge current (Hall)")
    dry_mass_kg: float = Field(1000.0, gt=1.0, le=1e6)
    propellant_mass_kg: float = Field(400.0, gt=0.01, le=1e6)


class ElectricSweepPoint(BaseModel):
    voltage_V: float
    thrust_N: float
    isp_s: float
    power_W: float
    efficiency: float


class ThrustElectricOutput(BaseModel):
    kind: str
    propellant: str
    propellant_name: str
    thrust_N: float
    isp_s: float
    mass_flow_kg_s: float
    power_W: float
    efficiency: float
    ion_velocity_m_s: float
    thrust_per_power_mN_kW: float
    delta_v_m_s: float
    firing_time_s: float
    initial_acceleration_m_s2: float
    beam_current_A: float
    ion_mass_flow_kg_s: float
    thrust_factor: float
    ion_mass_amu: float
    sweep: list[ElectricSweepPoint]
    model_status: ModelStatus | None = None


def run_electric(p: ThrustElectricInput) -> ThrustElectricOutput:
    r = thruster(p.kind, p.propellant, p.voltage_V, p.current_A)
    mi = mission(r["thrust_N"], r["mass_flow_kg_s"], r["isp_s"], p.dry_mass_kg, p.propellant_mass_kg)
    lo, hi = (300.0, 3000.0) if p.kind == "ion" else (150.0, 800.0)
    sweep = []
    for i in range(25):
        v = lo + (hi - lo) * i / 24
        q = thruster(p.kind, p.propellant, v, p.current_A)
        sweep.append(ElectricSweepPoint(voltage_V=v, thrust_N=q["thrust_N"], isp_s=q["isp_s"], power_W=q["power_W"], efficiency=q["efficiency"]))
    keep = {k: r[k] for k in ThrustElectricOutput.model_fields if k in r}
    return ThrustElectricOutput(**keep, **mi, propellant_name=ELECTRIC_PROPELLANTS[p.propellant][0], sweep=sweep,
                                model_status=status("ThrustLab", f"electric ({p.kind}): typical-efficiency performance model", 0, validation="electric"))


def electric_gallery() -> list[dict]:
    return ELECTRIC_THRUSTERS
