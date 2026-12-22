"""Hybrid rocket motor: oxidiser flux regression, port growth, O/F shift, thrust curve.

A liquid (here nitrous oxide) flows down the port of a solid fuel grain and burns in a diffusion flame above its
surface. The fuel regresses at Marxman's flux law, r = a G_ox^n, where G_ox is the oxidiser mass flux through the
port. As the port opens the flux falls and the fuel regresses more slowly, but over a growing surface: the fuel flow
goes as the port diameter to the power 1 - 2n, so the mixture ratio drifts richer for n < 0.5 (HTPB), leaner for
n > 0.5, and holds for n = 0.5 (paraffin). That shift over the burn is the defining behaviour of a hybrid.

Each time step: fuel flow = rho_f * r * (port perimeter x length); the chamber pressure is the one at which the
throat passes the total flow at this mixture ratio's c*, Pc = mdot * eta * c*(O/F, Pc) / A_t (iterated, since c*
varies a little with pressure); thrust and Isp from the same shifting-equilibrium tables and nozzle model as the
liquid engines (liquid.py). The burn ends when the oxidiser runs out or the web burns through.

The regression constants are representative published values for each fuel with nitrous oxide; paraffin regresses
three to four times faster than HTPB because its melt layer entrains droplets (Karabeyoglu).
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from app.engine_core.rocket.liquid import G0, _throat, liquid_performance
from app.engine_core.rocket.thermo import expansion, tables
from app.engine_core.types import CycleCalculationError


@dataclass(frozen=True)
class HybridFuel:
    pair: str
    name: str
    density: float
    a: float      # m/s per (kg/m^2/s)^n
    n: float
    source: str


FUELS = {
    "N2O/HTPB": HybridFuel("N2O/HTPB", "HTPB with nitrous oxide", 930.0, 0.198e-3, 0.325,
                           "Representative of published N2O/HTPB data: r = 0.198 mm/s x G^0.325 (G in kg/m^2 s)."),
    "N2O/PARAFFIN": HybridFuel("N2O/PARAFFIN", "Paraffin wax with nitrous oxide", 900.0, 0.155e-3, 0.5,
                               "Representative of published N2O/paraffin data (Karabeyoglu): r = 0.155 mm/s x G^0.5."),
}


def cstar_ideal(pair: str, of: float, pc: float) -> float:
    e = expansion(pair, of, pc)
    _, Gt = _throat(e)
    return pc / Gt


def hybrid_motor(
    pair: str,
    ox_mass_flow_kg_s: float,
    ox_mass_kg: float,
    port_diameter_m: float,
    grain_outer_diameter_m: float,
    grain_length_m: float,
    throat_diameter_m: float,
    area_ratio: float,
    *,
    ports: int = 1,
    ambient_Pa: float = 101_325.0,
    eta_cstar: float = 0.92,
    steps: int = 240,
) -> dict:
    """March a hybrid burn; return the curves and the summary figures."""

    F = FUELS[pair]
    t_tab = tables()["pairs"][pair]
    of_lo, of_hi = t_tab["of"][0], t_tab["of"][-1]
    At = math.pi * throat_diameter_m ** 2 / 4
    t_burn_ox = ox_mass_kg / ox_mass_flow_kg_s
    dt = t_burn_ox / steps
    mox_port = ox_mass_flow_kg_s / ports
    # each port's radius; the web is what lies between it and its share of the grain
    rp = port_diameter_m / 2
    R = grain_outer_diameter_m / 2
    r_max = R if ports == 1 else R / (1 + 1 / math.sin(math.pi / ports))   # ports packed round the axis
    if rp >= r_max:
        raise ValueError("The port is already as wide as the grain allows.")
    t, I, I_vac, m_fuel = 0.0, 0.0, 0.0, 0.0
    curve, warnings = [], set()
    pc = 3e6
    clamped_time = 0.0
    while t <= t_burn_ox + 1e-9 and rp < r_max:
        G = mox_port / (math.pi * rp * rp)
        r = F.a * G ** F.n
        mf = F.density * r * 2 * math.pi * rp * grain_length_m * ports
        of = ox_mass_flow_kg_s / mf
        if of < of_lo or of > of_hi:
            warnings.add(f"O/F reaches {of:.1f}, outside the chemistry tables' {of_lo:g} to {of_hi:g}. Performance there was "
                         "evaluated at the table edge, so this result is outside the model's range and marked invalid.")
            clamped_time += dt
        of_c = min(of_hi, max(of_lo, of))
        mdot = ox_mass_flow_kg_s + mf
        # fixed point Pc = mdot c*(O/F, Pc) / At; c* depends weakly on Pc, so this contracts quickly
        for _ in range(60):
            pc_new = mdot * eta_cstar * cstar_ideal(pair, of_c, min(35e6, max(0.5e6, pc))) / At
            done = abs(pc_new - pc) <= 1e-7 * pc_new
            pc = pc_new
            if done:
                break
        else:
            raise ValueError(f"Chamber pressure did not converge at t = {t:.2f} s.")
        if not 0.5e6 <= pc <= 35e6:
            raise ValueError(f"Chamber pressure {pc / 1e6:.2f} MPa is outside the 0.5 to 35 MPa the chemistry covers; change the throat or the flow.")
        try:
            perf = liquid_performance(pair, of_c, pc, area_ratio, throat_diameter_m=throat_diameter_m, ambient_Pa=ambient_Pa, eta_cstar=eta_cstar)
        except CycleCalculationError as exc:
            raise ValueError(str(exc)) from exc
        # the table's throat flow at this pressure equals ours by construction; scale thrust to the actual flow
        k = mdot / perf["mass_flow_kg_s"]
        Fa, Fv = perf["thrust_ambient_N"] * k, perf["thrust_vacuum_N"] * k
        curve.append({"time_s": t, "chamber_pressure_Pa": pc, "thrust_N": max(0.0, Fa), "thrust_vacuum_N": Fv, "mixture_ratio": of,
                      "port_diameter_m": 2 * rp, "ox_flux_kg_m2_s": G, "regression_rate_m_s": r, "fuel_mass_flow_kg_s": mf,
                      "isp_s": max(0.0, Fa) / (mdot * G0), "separated": perf["separated_at_ambient"],
                      "exit_pressure_Pa": perf["exit_pressure_Pa"], "cstar_m_s": perf["cstar_m_s"], "chamber_temperature_K": perf["chamber_temperature_K"],
                      "exit_mach": perf["exit_mach"], "exit_velocity_m_s": perf["exit_velocity_m_s"], "chamber_gamma": perf["chamber_gamma"]})
        if perf["separated_at_ambient"]:
            warnings.add("The nozzle is overexpanded enough at this altitude for the flow to separate (Summerfield).")
        if t + dt > t_burn_ox + 1e-9 or rp + r * dt >= r_max:
            break
        I += max(0.0, Fa) * dt
        I_vac += Fv * dt
        m_fuel += mf * dt
        rp += r * dt
        t += dt
    burn = t if t > 0 else dt
    G0_flux = curve[0]["ox_flux_kg_m2_s"]
    if G0_flux > 700:
        warnings.add(f"Initial oxidiser flux {G0_flux:.0f} kg/m^2 s is very high; real motors keep it under about 500 to avoid flooding the flame. Widen the port.")
    burned_through = rp >= r_max * 0.999
    m_total = ox_mass_flow_kg_s * burn + m_fuel
    return {
        "pair": pair, "fuel_name": F.name, "burn_time_s": burn, "total_impulse_Ns": I, "total_impulse_vacuum_Ns": I_vac,
        "average_thrust_N": I / burn, "peak_thrust_N": max(p["thrust_N"] for p in curve),
        "peak_pressure_Pa": max(p["chamber_pressure_Pa"] for p in curve), "isp_s": I / (m_total * G0) if m_total > 0 else 0.0,
        "isp_vacuum_s": I_vac / (m_total * G0) if m_total > 0 else 0.0, "oxidiser_used_kg": ox_mass_flow_kg_s * burn,
        "fuel_burned_kg": m_fuel, "average_mixture_ratio": ox_mass_flow_kg_s * burn / m_fuel if m_fuel > 0 else float("inf"),
        "initial_mixture_ratio": curve[0]["mixture_ratio"], "final_mixture_ratio": curve[-1]["mixture_ratio"],
        "initial_flux_kg_m2_s": G0_flux, "final_port_diameter_m": 2 * rp, "burned_through": burned_through,
        "fuel_left_kg": F.density * grain_length_m * math.pi * (R * R - ports * rp * rp) if not burned_through else 0.0,
        "exit_diameter_m": throat_diameter_m * math.sqrt(area_ratio), "warnings": sorted(warnings), "curve": curve,
        "valid": clamped_time == 0.0,
        "invalid_reason": None if clamped_time == 0.0 else
            f"O/F left the chemistry tables for {min(clamped_time, burn):.1f} s of the {burn:.1f} s burn.",
    }
