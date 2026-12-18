"""Level 1 turbofan design point: separate-flow, two-spool, variable-property ideal gas (roadmap P2-1).

Same component definitions as the Level 0 turbofan (`turbofan.py`), so the two compare like for like:

* one fan face; the fan exit (station 13) feeds both the bypass nozzle and the core compressor;
* the HP turbine drives the core compressor, the LP turbine drives the fan for the whole air flow, both
  through the mechanical efficiency;
* convergent nozzles with the nozzle efficiency applied to the ideal kinetic energy; ram drag on all air.

Only the property model differs: NASA 7-coefficient air and frozen complete-combustion products
(`properties.py`), entropy-based isentropic steps, a sensible-enthalpy combustor balance. Each result carries
element, mass, whole-engine energy and both shaft balances, computed by routes that can fail; a residual above
`RESIDUAL_TOL` marks the result invalid with the reason. Bleed and cooling air are modelled (P2-2, shared
components in `components_l1.py`). Features Level 1 does not yet model (mixed exhaust, afterburner, third
stream, equilibrium combustion) raise `CycleCalculationError` rather than being dropped.
"""

from __future__ import annotations

import time
from typing import Any

from app.engine_core.atmosphere import isa_atmosphere
from app.engine_core.streams import compute_stream_efficiencies
from app.engine_core.thermo import properties as tp
from app.engine_core.thermo import components_l1 as C
from app.engine_core.thermo.components_l1 import RESIDUAL_TOL
from app.engine_core.types import CycleCalculationError

SOLVER_VERSION = "L1-turbofan-1.1.0"


def _unsupported(c: Any) -> list[str]:
    out = []
    if getattr(c, "nozzle_configuration", "separate") != "separate":
        out.append("mixed exhaust")
    if getattr(c, "use_afterburner", False):
        out.append("afterburner")
    if getattr(c, "third_stream", False) and getattr(c, "variable_cycle_mode", "") == "high_efficiency":
        out.append("third stream")
    if getattr(c, "use_equilibrium_combustion", False):
        out.append("equilibrium combustion")
    return out


def simulate_turbofan_l1(c: Any) -> dict[str, Any]:
    t_start = time.perf_counter()
    bad = _unsupported(c)
    if bad:
        raise CycleCalculationError("Level 1 does not model " + ", ".join(bad) + " yet; use Level 0 for these.")
    for name in ("fan_efficiency", "compressor_efficiency", "hp_turbine_efficiency", "lp_turbine_efficiency",
                 "combustor_efficiency", "mechanical_efficiency", "core_nozzle_efficiency",
                 "bypass_nozzle_efficiency", "inlet_pressure_recovery"):
        if not 0.0 < getattr(c, name) <= 1.0:
            raise CycleCalculationError(f"{name} must be between 0 and 1.")
    if c.fan_pressure_ratio <= 1.0 or c.core_compressor_pressure_ratio <= 1.0:
        raise CycleCalculationError("Fan and core pressure ratios must exceed 1.")

    a = tp.air()
    atm = isa_atmosphere(c.altitude_m)
    T0, p0 = atm.temperature_K, atm.pressure_Pa
    V0 = c.mach * a.sound_speed(T0)
    Tt0 = a.T_from_h(a.h(T0) + 0.5 * V0 * V0, guess=T0)
    pt0 = a.isentropic_p(T0, p0, Tt0)
    Tt2, pt2 = Tt0, pt0 * c.inlet_pressure_recovery

    bpr = c.bypass_ratio
    m_tot = c.total_mass_flow_air_kg_s
    m_c = m_tot / (1.0 + bpr)
    m_b = m_tot - m_c

    # fan (whole air flow), then the core compressor
    Tt13, pt13, w_f = C.compress(a, Tt2, pt2, c.fan_pressure_ratio, c.fan_efficiency)     # per kg of any air
    Tt3, pt3, w_hpc = C.compress(a, Tt13, pt13, c.core_compressor_pressure_ratio, c.compressor_efficiency)

    # combustor, then bleed and cooling per kg of core air (the turbofan's reference flow, as in Level 0)
    Tt4 = c.turbine_inlet_temperature_K
    lhv, eta_b = c.fuel_heating_value_J_kg, c.combustor_efficiency
    f, far_iters = C.solve_far(a, Tt3, Tt4, eta_b, lhv)
    pt4 = pt3 * (1.0 - c.combustor_pressure_loss_fraction)
    sa = C.secondary_air(a, f, Tt3, Tt4, getattr(c, "bleed_fraction_hpc_exit", 0.0),
                         getattr(c, "cooling_fraction_hpt_inlet", 0.0))
    g = sa.gas
    tf = sa.turbine_flow
    eta_m = c.mechanical_efficiency

    h45, Tt45, pt45 = C.turbine(g, sa.h41, sa.Tt41, pt4, w_hpc / (tf * eta_m), c.hp_turbine_efficiency, "HP turbine")
    h5, Tt5, pt5 = C.turbine(g, h45, Tt45, pt45, w_f * (1.0 + bpr) / (tf * eta_m), c.lp_turbine_efficiency,
                             "LP turbine")

    core = C.nozzle(g, Tt5, pt5, p0, c.core_nozzle_efficiency, m_c * tf, "Core nozzle")
    byp = C.nozzle(a, Tt13, pt13, p0, c.bypass_nozzle_efficiency, m_b, "Bypass nozzle")

    core_thrust = m_c * tf * core["Ve"] - m_c * V0 + core["pressure_thrust_N"]
    bypass_thrust = m_b * byp["Ve"] - m_b * V0 + byp["pressure_thrust_N"]
    thrust = core_thrust + bypass_thrust
    if thrust <= 0.0:
        raise CycleCalculationError("Net thrust is not positive at this operating point.")
    fuel = m_c * sa.fuel
    eff = compute_stream_efficiencies(
        thrust_N=thrust, freestream_velocity_m_s=V0, fuel_flow_kg_s=fuel, fuel_heating_value_J_kg=lhv,
        jet_kinetic_power_change_W=0.5 * (m_c * tf * core["Ve"] ** 2 + m_b * byp["Ve"] ** 2 - m_tot * V0 ** 2),
        pressure_thrust_power_W=(core["pressure_thrust_N"] + byp["pressure_thrust_N"]) * V0)

    # --- conservation residuals, each by a route that can fail -------------------------------------
    elem_res = C.element_residual(a, sa.fuel, [(a, sa.bleed), (g, tf)])   # per kg core air
    mass_res = abs(sum(g.Y.values()) - 1.0) + abs((m_c * tf + m_c * sa.bleed + m_b) - (m_tot + fuel)) / m_tot

    q = m_c * eta_b * sa.fuel * lhv
    shaft_loss = (m_c * w_hpc + m_tot * w_f) * (1.0 / eta_m - 1.0)
    e_in_W = m_tot * (a.h(Tt0) - a.h(tp.T_REF)) + q
    e_out_W = (m_c * tf * (g.h(core["Te"]) - g.h(tp.T_REF) + 0.5 * core["Ve"] ** 2)
               + m_c * sa.bleed * (a.h(Tt3) - a.h(tp.T_REF))
               + m_b * (a.h(byp["Te"]) - a.h(tp.T_REF) + 0.5 * byp["Ve"] ** 2) + shaft_loss)
    energy_res = abs(e_in_W - e_out_W) / q
    hp_res = abs(eta_m * tf * (sa.h41 - g.h(Tt45)) - w_hpc) / w_hpc
    lp_res = abs(eta_m * tf * (g.h(Tt45) - g.h(Tt5)) - w_f * (1 + bpr)) / (w_f * (1 + bpr))

    residuals = {"element_balance": elem_res, "mass_balance": mass_res, "energy_balance": energy_res,
                 "hp_shaft_balance": hp_res, "lp_shaft_balance": lp_res}
    failed = [k for k, v in residuals.items() if not v <= RESIDUAL_TOL]
    warnings = list(eff.get("unavailable_quantities", {}).values())
    if failed:
        warnings.append("Conservation check failed: " + ", ".join(failed) + f" above {RESIDUAL_TOL:g}.")

    stations = [
        C.station(0, "Freestream", a, Tt0, pt0, static_temperature_K=T0, static_pressure_Pa=p0, velocity_m_s=V0,
                 mach=c.mach),
        C.station(2, "Fan face", a, Tt2, pt2),
        C.station(13, "Fan exit", a, Tt13, pt13),
        C.station(3, "Core compressor exit", a, Tt3, pt3),
        C.station(4, "Combustor exit", tp.products(f), Tt4, pt4),
        *([C.station(41, "HP turbine inlet (after cooling mix)", g, sa.Tt41, pt4)] if sa.cooling else []),
        C.station(45, "HP turbine exit", g, Tt45, pt45),
        C.station(5, "LP turbine exit", g, Tt5, pt5),
        C.station(9, "Core nozzle exit", g, Tt5, pt5, static_temperature_K=core["Te"], static_pressure_Pa=core["pe"],
                 velocity_m_s=core["Ve"], mach=core["Me"]),
        C.station(19, "Bypass nozzle exit", a, Tt13, pt13, static_temperature_K=byp["Te"],
                 static_pressure_Pa=byp["pe"], velocity_m_s=byp["Ve"], mach=byp["Me"]),
    ]
    return {
        "engine_type": "turbofan",
        "thrust_N": thrust, "thrust_kN": thrust / 1000.0,
        "core_thrust_N": core_thrust, "bypass_thrust_N": bypass_thrust,
        "specific_thrust_N_per_kg_s": thrust / m_tot,
        "fuel_air_ratio": f, "fuel_flow_kg_s": fuel,
        "TSFC_kg_per_N_s": fuel / thrust, "TSFC_kg_per_kN_hr": fuel / thrust * 3.6e6,
        "exit_velocity_m_s": core["Ve"], "bypass_exit_velocity_m_s": byp["Ve"],
        "freestream_velocity_m_s": V0, "ambient_pressure_Pa": p0,
        "bleed_fraction_hpc_exit": sa.bleed, "cooling_fraction_hpt_inlet": sa.cooling,
        "turbine_inlet_temperature_after_cooling_K": sa.Tt41,
        "nozzle_choked": core["choked"], "bypass_nozzle_choked": byp["choked"],
        **eff,
        "fidelity_level": 1,
        "fidelity": "Level 1: variable-property ideal gas, frozen complete-combustion products",
        "valid": not failed,
        "invalid_reason": None if not failed else warnings[-1],
        "stations": stations,
        "residuals": residuals,
        "warnings": warnings,
        "diagnostics": {
            "solver_version": SOLVER_VERSION,
            "residual_tolerance": RESIDUAL_TOL,
            "combustor_bisection_iterations": far_iters,
            "property_source": "NASA 7-coefficient polynomials, McBride, Gordon and Reno (1993), NASA TM-4513",
            "fuel_surrogate": "Jet-A(g), C12H23",
            "wall_time_s": time.perf_counter() - t_start,
            "assumptions": [
                "Ideal gas; frozen complete-combustion products, lean only; no dissociation.",
                "Fuel enters at 298.15 K; combustion inefficiency is lost heat.",
                "Adiabatic components; mechanical loss leaves the gas path as heat.",
                "Separate convergent nozzles; nozzle efficiency on the ideal kinetic energy, as in Level 0.",
                "Bleed (fraction of core air) leaves at HPC exit; cooling air mixes at the HP turbine inlet at "
                "constant pressure, before either turbine does work (the Level 0 convention).",
            ],
        },
    }
