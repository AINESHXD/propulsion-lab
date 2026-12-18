"""Full component matching of a two-spool, separate-flow turbofan on its maps (roadmap P2-3).

The earlier turbofan matcher (`turbofan_map_matching.py`) solves with the design turbine ratios and the design
bypass ratio, then projects the result onto the fan and core-compressor maps without feeding the map efficiencies
back. This solver drops those assumptions, the two-spool counterpart of `turbojet_matching.py`.

Seven unknowns: low- and high-pressure shaft speeds (relative to design), the positions (beta) on the fan, core
compressor, HP turbine and LP turbine maps, and the bypass ratio.

Seven equations, each normalised by a design value:

1. flow split: the fan map's flow equals core flow (core-compressor map, at fan-exit conditions) times 1 + BPR;
2. HP turbine flow capacity: core air plus fuel, corrected at station 4, equals the HP turbine map's flow;
3. HP shaft: eta_m times HP turbine work equals core-compressor work;
4. LP turbine flow capacity, corrected at station 45;
5. LP shaft: eta_m times LP turbine power equals fan power on the whole air flow;
6. core nozzle: the fixed convergent nozzle, sized at design, passes the core flow at station 5;
7. bypass nozzle: likewise for the bypass air at fan-exit conditions (no duct loss, as in Level 0).

Component definitions are Level 0's (constant cp, `turbofan.py`), so the matched design point reproduces the design
deck. Corrected speeds: fan N_L sqrt(Tt2d/Tt2), core compressor N_H sqrt(Tt13d/Tt13), HP turbine N_H sqrt(Tt4d/Tt4),
LP turbine N_L sqrt(Tt45d/Tt45). Maps are the synthetic design-sized characteristics (illustrative, labelled), read
with the bicubic spline of `turbojet_matching._SmoothMap`.

Same solver and the same failure rule as the turbojet: continuation from the design point, damped Newton, no map
coordinate clamped, and an unmatched point returns `converged: False`, the reason and no performance figures.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np

from app.engine_core.atmosphere import isa_atmosphere
from app.engine_core.compressor_maps import CompressorMap, synthetic_compressor_map
from app.engine_core.constants import cp_air, cp_gas, gamma_air, gamma_gas
from app.engine_core.inlet import calculate_freestream_state, calculate_inlet_exit
from app.engine_core.off_design import _fuel_air_ratio
from app.engine_core.streams import compute_stream_efficiencies, expand_nozzle_stream
from app.engine_core.turbine_maps import TurbineMap, synthetic_turbine_map
from app.engine_core.turbofan import simulate_turbofan_cycle
from app.engine_core.turbojet_matching import (
    MIN_STEP,
    TOL,
    _corrected,
    _flow_function,
    _newton,
    _OffMap,
    _SmoothMap,
    _conditioning,
    diagnose_stop,
)
from app.engine_core.types import CycleCalculationError, StationState

SOLVER_VERSION = "match-turbofan-1.0.0"
_T_REF, _P_REF = 288.15, 101325.0
_KA = (gamma_air - 1.0) / gamma_air
_KG = (gamma_gas - 1.0) / gamma_gas
NAMES = ("flow_split", "hpt_flow", "hp_shaft", "lpt_flow", "lp_shaft", "core_nozzle", "bypass_nozzle")


@dataclass(frozen=True)
class TurbofanMatchingDesign:
    inputs: Any
    maps: dict[str, CompressorMap | TurbineMap]
    smooth: dict[str, _SmoothMap]
    design_flow: dict[str, float]      # map design corrected flows, for normalising
    T: dict[str, float]                # design Tt2, Tt13, Tt4, Tt45
    m_tot: float
    m_core: float
    w_hpc: float
    w_fan: float
    bpr: float
    A9: float
    A19: float
    altitude_m: float
    mach: float


def _unsupported(c: Any) -> list[str]:
    out = []
    if getattr(c, "nozzle_configuration", "separate") != "separate":
        out.append("mixed exhaust")
    if getattr(c, "use_afterburner", False):
        out.append("afterburner")
    if getattr(c, "bleed_fraction_hpc_exit", 0.0) or getattr(c, "cooling_fraction_hpt_inlet", 0.0):
        out.append("bleed or cooling air")
    if getattr(c, "third_stream", False) and getattr(c, "variable_cycle_mode", "") == "high_efficiency":
        out.append("third stream")
    if getattr(c, "use_equilibrium_combustion", False):
        out.append("equilibrium combustion")
    return out


def prepare_turbofan_design(c: Any, maps: dict[str, CompressorMap | TurbineMap] | None = None) -> TurbofanMatchingDesign:
    bad = _unsupported(c)
    if bad:
        raise CycleCalculationError("Full map matching does not model " + ", ".join(bad) + " yet.")
    d = simulate_turbofan_cycle(c)
    st = d["station_table"]
    T = {k: float(st[n]["stagnation_temperature_K"]) for k, n in (("2", 2), ("13", 13), ("3", 3), ("4", 4),
                                                                   ("45", 45), ("5", 5))}
    P = {k: float(st[n]["stagnation_pressure_Pa"]) for k, n in (("2", 2), ("13", 13), ("3", 3), ("4", 4),
                                                                 ("45", 45), ("5", 5))}
    m_core = float(d["extra"]["core_mass_flow_kg_s"])
    bpr = float(c.bypass_ratio)
    m_tot = m_core * (1.0 + bpr)
    f = _fuel_air_ratio(T["3"], T["4"], c)
    m_g = m_core * (1.0 + f)
    p0 = isa_atmosphere(c.altitude_m).pressure_Pa
    if maps is None:
        maps = {
            "fan": synthetic_compressor_map(name="synthetic fan (design-sized)", design_pressure_ratio=c.fan_pressure_ratio,
                                            design_corrected_mass_flow=_corrected(m_tot, T["2"], P["2"]),
                                            design_efficiency=c.fan_efficiency),
            "hpc": synthetic_compressor_map(name="synthetic core compressor (design-sized)",
                                            design_pressure_ratio=c.core_compressor_pressure_ratio,
                                            design_corrected_mass_flow=_corrected(m_core, T["13"], P["13"]),
                                            design_efficiency=c.compressor_efficiency),
            "hpt": synthetic_turbine_map(name="synthetic HP turbine (design-sized)", design_expansion_ratio=P["4"] / P["45"],
                                         design_corrected_mass_flow=_corrected(m_g, T["4"], P["4"]),
                                         design_efficiency=c.hp_turbine_efficiency),
            "lpt": synthetic_turbine_map(name="synthetic LP turbine (design-sized)", design_expansion_ratio=P["45"] / P["5"],
                                         design_corrected_mass_flow=_corrected(m_g, T["45"], P["45"]),
                                         design_efficiency=c.lp_turbine_efficiency),
        }
    flows = {k: m.lookup(m.design_speed, m.design_beta).corrected_mass_flow for k, m in maps.items()}
    return TurbofanMatchingDesign(
        inputs=c, maps=maps, smooth={k: _SmoothMap(m) for k, m in maps.items()}, design_flow=flows,
        T=T, m_tot=m_tot, m_core=m_core, w_hpc=cp_air * (T["3"] - T["13"]), w_fan=cp_air * (T["13"] - T["2"]),
        bpr=bpr, A9=m_g / _flow_function(T["5"], P["5"], p0, gamma_gas),
        A19=m_core * bpr / _flow_function(T["13"], P["13"], p0, gamma_air),
        altitude_m=c.altitude_m, mach=c.mach)


def _check(name: str, v: float, lo: float, hi: float, low_msg: str, high_msg: str) -> None:
    if not lo <= v <= hi:
        raise _OffMap(f"{name} {v:.4f} is {low_msg if v < lo else high_msg} ({lo:g} to {hi:g})")


def _compress(sm: _SmoothMap, N: float, beta: float, Tt: float, pt: float):
    p = sm.lookup(N, beta)
    m = p.corrected_mass_flow * (pt / _P_REF) / math.sqrt(Tt / _T_REF)
    return p, m, Tt * (1.0 + (p.pressure_ratio ** _KA - 1.0) / p.efficiency), pt * p.pressure_ratio


def _evaluate(x: np.ndarray, D: TurbofanMatchingDesign, Tt2: float, pt2: float, Tt4: float, p0: float) -> dict[str, Any]:
    NL, bf, NH, bc, bh, bl, bpr = (float(v) for v in x)
    c, M = D.inputs, D.maps
    Nf = NL * math.sqrt(D.T["2"] / Tt2)
    _check("fan corrected speed", Nf, M["fan"].speeds[0], M["fan"].speeds[-1], "below the fan map's lowest speed line",
           "above the fan map's top speed line (LP overspeed)")
    _check("fan beta", bf, 0.0, 1.0, "past the fan choke edge", "at the fan surge line")
    _check("core compressor beta", bc, 0.0, 1.0, "past the core compressor choke edge", "at the core compressor surge line")
    _check("HP turbine beta", bh, 0.0, 1.0, "off the HP turbine map (low expansion)", "off the HP turbine map (high expansion)")
    _check("LP turbine beta", bl, 0.0, 1.0, "off the LP turbine map (low expansion)", "off the LP turbine map (high expansion)")
    if bpr <= 0.0:
        raise _OffMap(f"bypass ratio {bpr:.4f} is not positive")
    fan, m_tot, Tt13, pt13 = _compress(D.smooth["fan"], Nf, bf, Tt2, pt2)
    Nc = NH * math.sqrt(D.T["13"] / Tt13)
    _check("core compressor corrected speed", Nc, M["hpc"].speeds[0], M["hpc"].speeds[-1],
           "below the core compressor map's lowest speed line", "above the core compressor map's top speed line (HP overspeed)")
    hpc, m_core, Tt3, pt3 = _compress(D.smooth["hpc"], Nc, bc, Tt13, pt13)
    if Tt4 <= Tt3:
        raise CycleCalculationError(f"Turbine inlet temperature {Tt4:.0f} K is below compressor exit {Tt3:.0f} K.")
    f = _fuel_air_ratio(Tt3, Tt4, c)
    pt4 = pt3 * (1.0 - c.combustor_pressure_loss_fraction)
    m_g = m_core * (1.0 + f)
    Nh = NH * math.sqrt(D.T["4"] / Tt4)
    _check("HP turbine corrected speed", Nh, M["hpt"].speeds[0], M["hpt"].speeds[-1],
           "below the HP turbine map's lowest speed line", "above the HP turbine map's top speed line")
    hpt = D.smooth["hpt"].lookup(Nh, bh)
    Tt45 = Tt4 * (1.0 - hpt.efficiency * (1.0 - hpt.expansion_ratio ** -_KG))
    pt45 = pt4 / hpt.expansion_ratio
    Nl = NL * math.sqrt(D.T["45"] / Tt45)
    _check("LP turbine corrected speed", Nl, M["lpt"].speeds[0], M["lpt"].speeds[-1],
           "below the LP turbine map's lowest speed line", "above the LP turbine map's top speed line")
    lpt = D.smooth["lpt"].lookup(Nl, bl)
    Tt5 = Tt45 * (1.0 - lpt.efficiency * (1.0 - lpt.expansion_ratio ** -_KG))
    pt5 = pt45 / lpt.expansion_ratio
    w_hpc = cp_air * (Tt3 - Tt13)
    w_fan = cp_air * (Tt13 - Tt2)
    eta_m = c.mechanical_efficiency
    r = np.array([
        (m_tot - m_core * (1.0 + bpr)) / D.m_tot,
        (_corrected(m_g, Tt4, pt4) - hpt.corrected_mass_flow) / D.design_flow["hpt"],
        (eta_m * (1.0 + f) * cp_gas * (Tt4 - Tt45) - w_hpc) / D.w_hpc,
        (_corrected(m_g, Tt45, pt45) - lpt.corrected_mass_flow) / D.design_flow["lpt"],
        (eta_m * m_g * cp_gas * (Tt45 - Tt5) - m_tot * w_fan) / (D.m_tot * D.w_fan),
        (D.A9 * _flow_function(Tt5, pt5, p0, gamma_gas) - m_g) / D.m_core,
        (D.A19 * _flow_function(Tt13, pt13, p0, gamma_air) - m_core * bpr) / D.m_tot,
    ])
    return {"r": r, "NL": NL, "NH": NH, "Nf": Nf, "Nc": Nc, "Nh": Nh, "Nl": Nl, "bpr": bpr,
            "fan": fan, "hpc": hpc, "hpt": hpt, "lpt": lpt, "m_tot": m_tot, "m_core": m_core, "f": f,
            "T": {"2": Tt2, "13": Tt13, "3": Tt3, "4": Tt4, "45": Tt45, "5": Tt5},
            "P": {"2": pt2, "13": pt13, "3": pt3, "4": pt4, "45": pt45, "5": pt5}}


def _flight(altitude_m: float, mach: float, c: Any):
    atm = isa_atmosphere(altitude_m)
    fs = calculate_freestream_state(atm, mach)
    inlet = calculate_inlet_exit(fs.state, c.inlet_pressure_recovery)
    return atm, fs, inlet.state.stagnation_temperature_K, inlet.state.stagnation_pressure_Pa


def match_turbofan(D: TurbofanMatchingDesign, *, altitude_m: float, mach: float,
                   turbine_inlet_temperature_K: float) -> dict[str, Any]:
    """Match one operating point. Always returns; check `converged` before using any figure."""
    c = D.inputs
    M = D.maps
    x = np.array([1.0, M["fan"].design_beta, 1.0, M["hpc"].design_beta, M["hpt"].design_beta,
                  M["lpt"].design_beta, D.bpr])
    lam, step, steps, newton_total = 0.0, 1.0, 0, 0
    state, failure, last_good = None, None, None
    while lam < 1.0:
        trial = min(1.0, lam + step)
        alt = D.altitude_m + trial * (altitude_m - D.altitude_m)
        mach_t = D.mach + trial * (mach - D.mach)
        Tt4 = D.T["4"] + trial * (turbine_inlet_temperature_K - D.T["4"])
        atm, _, Tt2, pt2 = _flight(alt, mach_t, c)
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
    out: dict[str, Any] = {
        "converged": lam >= 1.0,
        "method": "full component matching (two shafts, four map positions, bypass ratio), Level 0 properties",
        "altitude_m": altitude_m, "mach": mach, "turbine_inlet_temperature_K": turbine_inlet_temperature_K,
        "diagnostics": {"solver_version": SOLVER_VERSION, "tolerance": TOL, "continuation_steps": steps,
                        "continuation_reached": lam, "newton_iterations": newton_total,
                        "synthetic_maps": all(getattr(m, "is_synthetic", False) for m in M.values()),
                        "map_interpolation": "bicubic spline through the map grid nodes"},
    }
    if lam < 1.0:
        out["failure_reason"] = (f"Could not match the engine at this point (reached {100 * lam:.0f}% of the way "
                                 f"from the design point): {failure}.")
        if state is not None:
            out["residuals"] = dict(zip(NAMES, map(float, state["r"])))
        if last_good is not None:
            g, T4, xg, T2g, p2g, p0g = last_good
            lim = []
            for label, key, N, b in (("fan", "fan", g["Nf"], g["fan"].beta), ("core compressor", "hpc", g["Nc"], g["hpc"].beta),
                                     ("HP turbine", "hpt", g["Nh"], g["hpt"].beta), ("LP turbine", "lpt", g["Nl"], g["lpt"].beta)):
                comp = key in ("fan", "hpc")
                lim.append((f"{label} corrected speed", N, M[key].speeds[0], M[key].speeds[-1], "the lowest speed line",
                            "the top speed line (overspeed)" if comp else "the top speed line"))
                lim.append((f"{label} beta", float(b), 0.0, 1.0, "the choke edge" if comp else "low expansion edge",
                            "the surge line" if comp else "high expansion edge"))
            atm_d, _, T2d, p2d = _flight(D.altitude_m, D.mach, c)
            x_d = np.array([1.0, M["fan"].design_beta, 1.0, M["hpc"].design_beta, M["hpt"].design_beta,
                            M["lpt"].design_beta, D.bpr])
            kind, text = diagnose_stop(lim, _conditioning(lambda v: _evaluate(v, D, T2g, p2g, T4, p0g), xg),
                                       _conditioning(lambda v: _evaluate(v, D, T2d, p2d, D.T["4"], atm_d.pressure_Pa), x_d))
            out.update(stop_kind=kind, limiting_factor=text, last_matched_turbine_inlet_temperature_K=T4)
            out["failure_reason"] = (f"No matched point at this condition. The last matched point (reached "
                                     f"{100 * lam:.0f}% of the way from design, Tt4 = {T4:.0f} K): {text}.")
        return out

    atm, fs, _, _ = _flight(altitude_m, mach, c)
    s = state
    T, P = s["T"], s["P"]
    V0 = fs.state.velocity_m_s or 0.0
    m_core, m_byp = s["m_core"], s["m_core"] * s["bpr"]
    try:
        core = expand_nozzle_stream(StationState(station=5, name="LP turbine exit (matched)", stagnation_temperature_K=T["5"],
                                                 stagnation_pressure_Pa=P["5"]),
                                    atm.pressure_Pa, m_core, s["f"], V0, c.core_nozzle_efficiency, 9, "Core nozzle exit",
                                    gamma_gas, cp_gas)
        byp = expand_nozzle_stream(StationState(station=13, name="Fan exit (matched)", stagnation_temperature_K=T["13"],
                                                stagnation_pressure_Pa=P["13"]),
                                   atm.pressure_Pa, m_byp, 0.0, V0, c.bypass_nozzle_efficiency, 19, "Bypass nozzle exit",
                                   gamma_air, cp_air)
    except CycleCalculationError as exc:
        out.update(converged=False, failure_reason=f"Matched point has an unusable nozzle: {exc}")
        return out
    thrust = core.momentum_thrust_N + core.pressure_thrust_N + byp.momentum_thrust_N + byp.pressure_thrust_N
    if thrust <= 0.0:
        out.update(converged=False, failure_reason="Matched point gives non-positive net thrust.")
        return out
    fuel = m_core * s["f"]
    eff = compute_stream_efficiencies(
        thrust_N=thrust, freestream_velocity_m_s=V0, fuel_flow_kg_s=fuel,
        fuel_heating_value_J_kg=c.fuel_heating_value_J_kg,
        jet_kinetic_power_change_W=0.5 * (m_core * (1 + s["f"]) * core.exit_velocity_m_s ** 2
                                          + m_byp * byp.exit_velocity_m_s ** 2 - s["m_tot"] * V0 ** 2),
        pressure_thrust_power_W=(core.pressure_thrust_N + byp.pressure_thrust_N) * V0)

    def comp(key: str, p, N: float) -> dict[str, Any]:
        return {"corrected_speed": N, "beta": float(p.beta), "corrected_mass_flow": p.corrected_mass_flow,
                "pressure_ratio": p.pressure_ratio, "efficiency": p.efficiency,
                "surge_margin": M[key].surge_margin(N, float(p.beta)), "in_range": True}

    def turb(p, N: float) -> dict[str, Any]:
        return {"corrected_speed": N, "beta": float(p.beta), "corrected_mass_flow": p.corrected_mass_flow,
                "expansion_ratio": p.expansion_ratio, "efficiency": p.efficiency, "in_range": True}

    out.update({
        **eff,
        "thrust_N": thrust, "thrust_kN": thrust / 1000.0,
        "TSFC_kg_per_N_s": fuel / thrust, "TSFC_kg_per_kN_hr": fuel / thrust * 3.6e6,
        "fuel_flow_kg_s": fuel, "fuel_air_ratio": s["f"],
        "residuals": dict(zip(NAMES, map(float, s["r"]))),
        "lp_shaft_speed_fraction": s["NL"], "hp_shaft_speed_fraction": s["NH"],
        "bypass_ratio": s["bpr"], "total_mass_flow_air_kg_s": s["m_tot"], "core_mass_flow_kg_s": m_core,
        "fan_pressure_ratio": s["fan"].pressure_ratio, "core_compressor_pressure_ratio": s["hpc"].pressure_ratio,
        "core_nozzle_choked": bool(core.choked), "bypass_nozzle_choked": bool(byp.choked),
        "stations": {f"Tt{k}": v for k, v in T.items()} | {f"pt{k}": v for k, v in P.items()},
        "maps": {"fan": comp("fan", s["fan"], s["Nf"]), "compressor": comp("hpc", s["hpc"], s["Nc"]),
                 "hp_turbine": turb(s["hpt"], s["Nh"]), "lp_turbine": turb(s["lpt"], s["Nl"])},
    })
    return out


__all__ = ["TurbofanMatchingDesign", "prepare_turbofan_design", "match_turbofan", "SOLVER_VERSION"]
