"""Full component matching of a single-spool turbojet on its compressor and turbine maps (roadmap P2-3).

The earlier matcher (`map_matching.match_turbojet_on_maps`) keeps the design turbine temperature and pressure
ratios (choked turbine and nozzle) and reads only the compressor efficiency off the map. This solver drops those
assumptions and solves the engine as a set of nonlinear equations:

Unknowns (all three are map coordinates, so nothing is assumed about where the point sits):

* N, the mechanical shaft speed relative to design. The compressor sees corrected speed N sqrt(Tt2d/Tt2) and the
  turbine N sqrt(Tt4d/Tt4), each map normalised to 1 at design;
* beta_c, the compressor's position along its speed line;
* beta_t, the turbine's.

Equations, each a residual normalised by its design value:

1. turbine flow: the corrected flow the turbine map passes at (Nt, beta_t) equals the compressor's air flow plus
   fuel, corrected at the turbine inlet;
2. shaft power: eta_m times the turbine work equals the compressor work;
3. nozzle flow: the fixed convergent nozzle, sized at design, passes the turbine exit flow at the turbine exit
   pressure and temperature (choked or not, from the pressure ratio).

Turbine inlet temperature and flight condition are the inputs. The design point is the starting solution; the
solver walks from it to the requested point in steps (natural-parameter continuation), with a damped Newton
solve and a finite-difference Jacobian at each step. Components use the Level 0 constant-cp definitions, the
same as the design solver, so the matched design point reproduces the design deck.

Failure is explicit. No map coordinate is clamped: an iterate that would leave a map is rejected, and if the
solution itself lies off a map, or Newton stalls, or continuation cannot get there, the result has
`converged: False`, a `failure_reason`, the last residuals, and no performance figures.

Map interpolation is a bicubic spline through the map's grid nodes (`_SmoothMap`), not the bilinear lookup the
map classes use for display. Bilinear interpolation turns a smooth efficiency island into a tent with a corner at
every node; the design point sits on a node, so efficiency would fall off at first order in every direction from
it and, just below design throttle, no cell holds a matched point (Newton cycles across the corner). The spline
passes through the same node values, so the design point and the data are unchanged; only the reading between
nodes differs, and the result says which interpolation was used.

The maps are the synthetic, design-sized characteristics from `compressor_maps.py` and `turbine_maps.py`,
labelled as such; a measured map loads into the same structures.

Finding (2026-12-18), on the synthetic maps as they then were (since redesigned, see below): the operating line
folded. Tracing the matched solution with shaft speed fixed, turbine inlet temperature falls to a minimum of about
1371 K (98 % of the 1400 K design) at 96 % speed and then rises again while the compressor point runs to the surge
side, so a throttle much below design has no matched point and the solver says so. The fold persists with a flat
efficiency island (minimum near 90 % of design Tt4), so it comes from the synthetic speed-line shape (corrected
flow proportional to N, pressure ratio minus one to N squared), not from the efficiency island. The constant-
turbine-ratio matcher hid it by holding the turbine and nozzle ratios at design. A cited measured map, or a
redesigned synthetic generator stated as such, is needed before this solver drives the console's running line.

Correction to that diagnosis, same day: with every efficiency flat (compressor and turbine) the operating line is
smooth to the bottom of the map, so the speed-line shape is not the cause; the narrow efficiency islands are, the
compressor's beta falloff most of all. The generators were redesigned with wider islands (stated in their
docstrings). On the new defaults the default turbojet matches from about 72 % to about 103 % of design Tt4; below,
the compressor reaches the surge line, above, the shaft passes the top speed line, and both are reported as such.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np
from scipy.interpolate import RectBivariateSpline

from app.engine_core.atmosphere import isa_atmosphere
from app.engine_core.compressor_maps import CompressorMap, synthetic_compressor_map
from app.engine_core.constants import R_air, cp_air, cp_gas, gamma_air, gamma_gas
from app.engine_core.inlet import calculate_freestream_state, calculate_inlet_exit
from app.engine_core.nozzle import calculate_nozzle_exit
from app.engine_core.off_design import _fuel_air_ratio
from app.engine_core.performance import compute_turbojet_performance
from app.engine_core.turbine_maps import TurbineMap, synthetic_turbine_map
from app.engine_core.turbojet import simulate_turbojet_cycle
from app.engine_core.types import CycleCalculationError, StationState, TurbojetCycleInputs

SOLVER_VERSION = "match-turbojet-1.0.0"
TOL = 1e-10                 # max |normalised residual| for convergence
MAX_NEWTON = 40
MIN_STEP = 1.0 / 64.0       # smallest continuation step before giving up
_T_REF, _P_REF = 288.15, 101325.0
_KA = (gamma_air - 1.0) / gamma_air
_KG = (gamma_gas - 1.0) / gamma_gas


def _corrected(m: float, Tt: float, pt: float) -> float:
    return m * math.sqrt(Tt / _T_REF) / (pt / _P_REF)


def _flow_function(Tt: float, pt: float, p_back: float, g: float = gamma_gas) -> float:
    """Mass flow per unit throat area of a convergent nozzle, kg/(s m^2), gas properties as Level 0's nozzles
    (gamma_gas for hot streams, gamma_air for the bypass, R_air for both)."""
    R = R_air
    p_crit = pt * (2.0 / (g + 1.0)) ** (g / (g - 1.0))
    if p_crit > p_back:
        M = 1.0
    else:
        M = math.sqrt(2.0 / (g - 1.0) * ((pt / p_back) ** ((g - 1.0) / g) - 1.0))
    return pt * math.sqrt(g / (R * Tt)) * M * (1.0 + 0.5 * (g - 1.0) * M * M) ** (-(g + 1.0) / (2.0 * (g - 1.0)))


@dataclass(frozen=True)
class MatchingDesign:
    """Everything the matcher needs from the design point."""

    inputs: TurbojetCycleInputs
    compressor_map: CompressorMap
    turbine_map: TurbineMap
    Tt2: float
    Tt4: float
    m_air: float
    w_c: float
    nozzle_area_m2: float
    altitude_m: float
    mach: float
    smooth_compressor: "_SmoothMap"
    smooth_turbine: "_SmoothMap"
    turbine_design_flow: float


def _unsupported(inputs: TurbojetCycleInputs) -> list[str]:
    out = []
    if inputs.engine_variant != "turbojet":
        out.append("afterburning")
    if inputs.bleed_fraction_hpc_exit or inputs.cooling_fraction_hpt_inlet:
        out.append("bleed or cooling air")
    if inputs.use_equilibrium_combustion:
        out.append("equilibrium combustion")
    return out


def prepare_design(inputs: TurbojetCycleInputs, compressor_map: CompressorMap | None = None,
                   turbine_map: TurbineMap | None = None) -> MatchingDesign:
    bad = _unsupported(inputs)
    if bad:
        raise CycleCalculationError("Full map matching does not model " + ", ".join(bad) + " yet.")
    d = simulate_turbojet_cycle(inputs)
    st = d["station_table"]
    Tt2, pt2 = float(st[2]["stagnation_temperature_K"]), float(st[2]["stagnation_pressure_Pa"])
    Tt3 = float(st[3]["stagnation_temperature_K"])
    Tt4, pt4 = float(st[4]["stagnation_temperature_K"]), float(st[4]["stagnation_pressure_Pa"])
    Tt5, pt5 = float(st[5]["stagnation_temperature_K"]), float(st[5]["stagnation_pressure_Pa"])
    m_air = float(d["effective_mass_flow_air_kg_s"])
    f = float(d["core_fuel_air_ratio"])
    p0 = float(d["ambient_pressure_Pa"]) if "ambient_pressure_Pa" in d else isa_atmosphere(inputs.altitude_m).pressure_Pa
    if compressor_map is None:
        compressor_map = synthetic_compressor_map(
            name="synthetic compressor (design-sized)", design_pressure_ratio=inputs.compressor_pressure_ratio,
            design_corrected_mass_flow=_corrected(m_air, Tt2, pt2), design_efficiency=inputs.compressor_efficiency)
    if turbine_map is None:
        turbine_map = synthetic_turbine_map(
            name="synthetic turbine (design-sized)", design_expansion_ratio=pt4 / pt5,
            design_corrected_mass_flow=_corrected(m_air * (1 + f), Tt4, pt4),
            design_efficiency=inputs.turbine_efficiency)
    area = m_air * (1 + f) / _flow_function(Tt5, pt5, p0)
    return MatchingDesign(inputs, compressor_map, turbine_map, Tt2, Tt4, m_air, cp_air * (Tt3 - Tt2), area,
                          inputs.altitude_m, inputs.mach, _SmoothMap(compressor_map), _SmoothMap(turbine_map),
                          turbine_map.lookup(turbine_map.design_speed, turbine_map.design_beta).corrected_mass_flow)


class _OffMap(Exception):
    pass


@dataclass(frozen=True)
class _Point:
    beta: float
    corrected_mass_flow: float
    pressure_ratio: float
    efficiency: float

    @property
    def expansion_ratio(self) -> float:
        return self.pressure_ratio


class _SmoothMap:
    """Bicubic spline through a map's grid nodes; queries outside the grid are refused by the caller."""

    def __init__(self, m: CompressorMap | TurbineMap):
        k = 3 if len(m.speeds) >= 4 else 1
        self._f = {name: RectBivariateSpline(m.speeds, m.beta, getattr(m, name), kx=k, ky=3, s=0)
                   for name in ("mass_flow", "pressure_ratio", "efficiency")}

    def lookup(self, N: float, beta: float) -> _Point:
        v = {k: float(f(N, beta)[0, 0]) for k, f in self._f.items()}
        return _Point(beta, v["mass_flow"], v["pressure_ratio"], v["efficiency"])


def _flight(altitude_m: float, mach: float, inputs: TurbojetCycleInputs):
    atm = isa_atmosphere(altitude_m)
    fs = calculate_freestream_state(atm, mach)
    inlet = calculate_inlet_exit(fs.state, inputs.inlet_pressure_recovery)
    return atm, fs, inlet.state.stagnation_temperature_K, inlet.state.stagnation_pressure_Pa


def _evaluate(x: np.ndarray, D: MatchingDesign, Tt2: float, pt2: float, Tt4: float, p0: float) -> dict[str, Any]:
    """Residuals and the engine state for unknowns x = (N, beta_c, beta_t). Raises _OffMap off either map."""
    N, bc, bt = (float(v) for v in x)
    inp = D.inputs
    cm, tm = D.compressor_map, D.turbine_map
    Nc = N * math.sqrt(D.Tt2 / Tt2)
    Nt = N * math.sqrt(D.Tt4 / Tt4)
    for name, v, lo, hi, low_msg, high_msg in (
            ("compressor corrected speed", Nc, cm.speeds[0], cm.speeds[-1],
             "below the map's lowest speed line", "above the map's top speed line (overspeed)"),
            ("compressor beta", bc, 0.0, 1.0, "past the choke edge", "at the surge line"),
            ("turbine corrected speed", Nt, tm.speeds[0], tm.speeds[-1],
             "below the turbine map's lowest speed line", "above the turbine map's top speed line"),
            ("turbine beta", bt, 0.0, 1.0, "off the turbine map (low expansion)", "off the turbine map (high expansion)")):
        if not lo <= v <= hi:
            raise _OffMap(f"{name} {v:.4f} is {low_msg if v < lo else high_msg} ({lo:g} to {hi:g})")
    c = D.smooth_compressor.lookup(Nc, bc)
    t = D.smooth_turbine.lookup(Nt, bt)
    m_air = c.corrected_mass_flow * (pt2 / _P_REF) / math.sqrt(Tt2 / _T_REF)
    pt3 = pt2 * c.pressure_ratio
    Tt3 = Tt2 * (1.0 + (c.pressure_ratio ** _KA - 1.0) / c.efficiency)
    w_c = cp_air * (Tt3 - Tt2)
    if Tt4 <= Tt3:
        raise CycleCalculationError(f"Turbine inlet temperature {Tt4:.0f} K is below compressor exit {Tt3:.0f} K.")
    f = _fuel_air_ratio(Tt3, Tt4, inp)
    pt4 = pt3 * (1.0 - inp.combustor_pressure_loss_fraction)
    m_gas = m_air * (1.0 + f)
    Tt5 = Tt4 * (1.0 - t.efficiency * (1.0 - t.expansion_ratio ** -_KG))
    pt5 = pt4 / t.expansion_ratio
    w_t = cp_gas * (Tt4 - Tt5)
    r = np.array([
        (_corrected(m_gas, Tt4, pt4) - t.corrected_mass_flow) / D.turbine_design_flow,
        (inp.mechanical_efficiency * (1.0 + f) * w_t - w_c) / D.w_c,
        (D.nozzle_area_m2 * _flow_function(Tt5, pt5, p0) - m_gas) / D.m_air,
    ])
    return {"r": r, "N": N, "Nc": Nc, "Nt": Nt, "c": c, "t": t, "m_air": m_air, "f": f, "Tt3": Tt3, "pt3": pt3,
            "pt4": pt4, "Tt5": Tt5, "pt5": pt5, "w_c": w_c, "w_t": w_t}


EDGE_FRACTION = 0.05        # a coordinate this close to its range limit (fraction of the range) is "at the edge"
FOLD_CONDITIONING = 0.15    # Jacobian conditioning below this share of the design value marks a turning point


def _conditioning(fn, x: np.ndarray) -> float:
    """Smallest over largest singular value of the finite-difference Jacobian of fn at x."""
    r0 = fn(x)["r"]
    J = np.empty((len(x), len(x)))
    for k in range(len(x)):
        h = 1e-7 * max(1.0, abs(x[k]))
        xp = x.copy()
        xp[k] += h
        J[:, k] = (fn(xp)["r"] - r0) / h
    sv = np.linalg.svd(J, compute_uv=False)
    return float(sv[-1] / sv[0])


def diagnose_stop(limits: list[tuple[str, float, float, float, str, str]], conditioning_last: float,
                  conditioning_design: float) -> tuple[str, str]:
    """Why the operating line stopped, judged at the last matched point (the Newton failure at the smallest
    continuation step can wander, so its own message is not reliable).

    * "map_edge": some map coordinate is within EDGE_FRACTION of its range limit;
    * "turning_point": otherwise, if the matching Jacobian has become near-singular (its conditioning below
      FOLD_CONDITIONING of the design value): the requested input lies past a fold, where the operating line turns
      back and these maps hold no matched point;
    * "unexplained": neither; the closest limit is given and the cause is not asserted."""
    frac = lambda t: min(t[1] - t[2], t[3] - t[1]) / (t[3] - t[2])  # noqa: E731
    name, v, lo, hi, low_msg, high_msg = min(limits, key=frac)
    side = low_msg if v - lo < hi - v else high_msg
    nearest = f"{name} {v:.3f}, near {side} ({lo:g} to {hi:g})"
    if frac((name, v, lo, hi, low_msg, high_msg)) < EDGE_FRACTION:
        return "map_edge", f"the operating line reached the map edge: {nearest}"
    if conditioning_last < FOLD_CONDITIONING * conditioning_design:
        return "turning_point", ("the operating line turns back here (a fold: the matching equations become "
                                 "singular), so requested values beyond it have no matched point on these "
                                 f"maps; the closest map limit was {nearest}")
    return "unexplained", f"the solver could not continue; no map edge or fold was identified (closest limit: {nearest})"


def _newton(x0: np.ndarray, fn) -> tuple[np.ndarray, dict | None, int, str | None]:
    """Damped Newton with a finite-difference Jacobian, any number of unknowns (shared with the turbofan
    matcher). Returns (x, state, iterations, failure)."""
    n = len(x0)
    x = x0.copy()
    try:
        s = fn(x)
    except _OffMap as exc:
        return x, None, 0, f"starting point is off the map: {exc}"
    for it in range(1, MAX_NEWTON + 1):
        if np.max(np.abs(s["r"])) < TOL:
            return x, s, it - 1, None
        J = np.empty((n, n))
        for k in range(n):
            h = 1e-7 * max(1.0, abs(x[k]))
            xp = x.copy()
            xp[k] += h
            try:
                J[:, k] = (fn(xp)["r"] - s["r"]) / h
            except _OffMap:
                xp[k] -= 2 * h
                J[:, k] = (s["r"] - fn(xp)["r"]) / h
        try:
            dx = np.linalg.solve(J, -s["r"])
        except np.linalg.LinAlgError:
            return x, s, it, "the matching Jacobian is singular"
        lam, norm0, why = 1.0, np.linalg.norm(s["r"]), None
        while lam >= 1.0 / 1024:
            try:
                s_new = fn(x + lam * dx)
                if np.linalg.norm(s_new["r"]) < norm0:
                    break
            except _OffMap as exc:
                why = str(exc)
            lam *= 0.5
        else:
            return x, s, it, ("the Newton step leaves the map: " + why) if why else "Newton stalled (no descent)"
        x, s = x + lam * dx, s_new
    if np.max(np.abs(s["r"])) < TOL:
        return x, s, MAX_NEWTON, None
    return x, s, MAX_NEWTON, f"no convergence in {MAX_NEWTON} Newton iterations"


def match_turbojet(D: MatchingDesign, *, altitude_m: float, mach: float,
                   turbine_inlet_temperature_K: float) -> dict[str, Any]:
    """Match one operating point. Always returns; check `converged` before using any figure."""
    inp = D.inputs
    x = np.array([1.0, D.compressor_map.design_beta, D.turbine_map.design_beta])
    lam, step, steps, newton_total = 0.0, 1.0, 0, 0
    state, failure, last_good = None, None, None
    while lam < 1.0:
        trial = min(1.0, lam + step)
        alt = D.altitude_m + trial * (altitude_m - D.altitude_m)
        mach_t = D.mach + trial * (mach - D.mach)
        Tt4 = D.Tt4 + trial * (turbine_inlet_temperature_K - D.Tt4)
        atm, _, Tt2, pt2 = _flight(alt, mach_t, inp)
        try:
            x_new, s, its, why = _newton(x, lambda v: _evaluate(v, D, Tt2, pt2, Tt4, atm.pressure_Pa))
        except CycleCalculationError as exc:
            x_new, s, its, why = x, None, 0, str(exc)
        newton_total += its
        if why is None:
            x, state, lam, last_good = x_new, s, trial, (s, Tt4, x_new.copy(), Tt2, pt2, atm.pressure_Pa)
            steps += 1
            step = min(1.0, step * 2.0)
        else:
            failure, state = why, s
            step *= 0.5
            if step < MIN_STEP:
                break
    converged = lam >= 1.0
    out: dict[str, Any] = {
        "converged": converged,
        "method": "full component matching (N, compressor beta, turbine beta), Level 0 properties",
        "altitude_m": altitude_m, "mach": mach, "turbine_inlet_temperature_K": turbine_inlet_temperature_K,
        "diagnostics": {"solver_version": SOLVER_VERSION, "tolerance": TOL, "continuation_steps": steps,
                        "continuation_reached": lam, "newton_iterations": newton_total,
                        "synthetic_maps": bool(D.compressor_map.is_synthetic and D.turbine_map.is_synthetic),
                        "map_interpolation": "bicubic spline through the map grid nodes"},
    }
    if not converged:
        out["failure_reason"] = (f"Could not match the engine at this point (reached {100 * lam:.0f}% of the way "
                                 f"from the design point): {failure}.")
        if last_good is not None:
            g, T4, xg, T2g, p2g, p0g = last_good
            cm, tm = D.compressor_map, D.turbine_map
            atm_d, _, T2d, p2d = _flight(D.altitude_m, D.mach, inp)
            x_d = np.array([1.0, cm.design_beta, tm.design_beta])
            kind, text = diagnose_stop([
                ("compressor corrected speed", g["Nc"], cm.speeds[0], cm.speeds[-1], "the lowest speed line",
                 "the top speed line (overspeed)"),
                ("compressor beta", float(g["c"].beta), 0.0, 1.0, "the choke edge", "the surge line"),
                ("turbine corrected speed", g["Nt"], tm.speeds[0], tm.speeds[-1], "the lowest speed line",
                 "the top speed line"),
                ("turbine beta", float(g["t"].beta), 0.0, 1.0, "low expansion edge", "high expansion edge")],
                _conditioning(lambda v: _evaluate(v, D, T2g, p2g, T4, p0g), xg),
                _conditioning(lambda v: _evaluate(v, D, T2d, p2d, D.Tt4, atm_d.pressure_Pa), x_d))
            out.update(stop_kind=kind, limiting_factor=text, last_matched_turbine_inlet_temperature_K=T4)
            out["failure_reason"] = (f"No matched point at this condition. The last matched point (reached "
                                     f"{100 * lam:.0f}% of the way from design, Tt4 = {T4:.0f} K): {text}.")
        if state is not None:
            out["residuals"] = dict(zip(("turbine_flow", "shaft_power", "nozzle_flow"), map(float, state["r"])))
        return out

    atm, fs, Tt2, pt2 = _flight(altitude_m, mach, inp)
    s = state
    st5 = StationState(station=5, name="Turbine exit (matched)", stagnation_temperature_K=s["Tt5"],
                       stagnation_pressure_Pa=s["pt5"], notes=["Full component matching on maps."])
    if s["pt5"] <= atm.pressure_Pa:
        out.update(converged=False, failure_reason="Matched turbine exit pressure is at or below ambient.")
        return out
    noz = calculate_nozzle_exit(st5, atm.pressure_Pa, s["m_air"], s["f"], inp.nozzle_efficiency, None,
                                inp.include_pressure_thrust, None)
    perf, warns = compute_turbojet_performance(
        mass_flow_air_kg_s=s["m_air"], fuel_air_ratio=s["f"], fuel_heating_value_J_kg=inp.fuel_heating_value_J_kg,
        freestream_velocity_m_s=fs.state.velocity_m_s or 0.0,
        exit_velocity_m_s=float(noz.metadata["exit_velocity_m_s"]),
        pressure_thrust_N=float(noz.metadata["pressure_thrust_N"]))
    c, t = s["c"], s["t"]
    out.update({
        **perf,
        "residuals": dict(zip(("turbine_flow", "shaft_power", "nozzle_flow"), map(float, s["r"]))),
        "shaft_speed_fraction": s["N"],
        "effective_mass_flow_air_kg_s": s["m_air"],
        "fuel_air_ratio": s["f"],
        "compressor_pressure_ratio": c.pressure_ratio,
        "turbine_expansion_ratio": t.expansion_ratio,
        "nozzle_choked": bool(noz.metadata["nozzle_choked"]),
        "exit_velocity_m_s": float(noz.metadata["exit_velocity_m_s"]),
        "stations": {"Tt2": Tt2, "pt2": pt2, "Tt3": s["Tt3"], "pt3": s["pt3"], "Tt4": turbine_inlet_temperature_K,
                     "pt4": s["pt4"], "Tt5": s["Tt5"], "pt5": s["pt5"]},
        "maps": {
            "compressor": {"corrected_speed": s["Nc"], "beta": float(c.beta),
                           "corrected_mass_flow": c.corrected_mass_flow, "pressure_ratio": c.pressure_ratio,
                           "efficiency": c.efficiency,
                           "surge_margin": D.compressor_map.surge_margin(s["Nc"], float(c.beta)),
                           "in_range": True},
            "turbine": {"corrected_speed": s["Nt"], "beta": float(t.beta),
                        "corrected_mass_flow": t.corrected_mass_flow, "expansion_ratio": t.expansion_ratio,
                        "efficiency": t.efficiency, "in_range": True},
        },
        "warnings": warns,
    })
    return out


__all__ = ["MatchingDesign", "prepare_design", "match_turbojet", "SOLVER_VERSION"]
