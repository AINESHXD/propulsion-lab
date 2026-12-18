"""Level 1 turbojet design point: variable-property ideal gas, frozen complete-combustion products.

Same component definitions as the Level 0 (constant-cp) solver in `turbojet.py`, so the two can be compared
like for like. Only the property model differs:

* air and products have temperature-dependent cp, h and s from NASA 7-coefficient polynomials
  (`properties.py`);
* the products' composition follows the fuel-air ratio (complete combustion, lean, frozen downstream);
* every isentropic step is done on entropy (s0(T2) - s0(T1) = R ln(p2/p1)), not with a fixed gamma;
* the combustor balance is on sensible enthalpies about 298.15 K with the user's LHV:
      (1 + f) [h_p(Tt4) - h_p(298.15)] - [h_a(Tt3) - h_a(298.15)] = eta_b f LHV
  (fuel enters at 298.15 K; combustion inefficiency is lost heat, the products' composition is that of
  complete combustion of f).

Each result carries three conservation residuals, each computed by a route that can actually fail:

* **element balance** (C, H, O, N, Ar atoms in = out through the combustor), relative;
* **whole-engine energy balance**, inflow stagnation enthalpy plus heat released against outflow static
  enthalpy plus kinetic energy at the nozzle exit plus shaft mechanical loss, normalised by the heat release.
  It uses the nozzle exit state reached through the isentropic and enthalpy inversions, so an error in any
  of them shows up here;
* **shaft balance** |eta_m W_t - W_c| / W_c, from the station enthalpies after inversion.

If any residual exceeds `RESIDUAL_TOL`, the result is marked `valid: false` with the reason. Nothing is
clamped. Bleed and cooling air are modelled (`components_l1.secondary_air`). Features Level 1 does not yet
model (afterburner, inlet-area mass flow, equilibrium combustion) raise
`CycleCalculationError` rather than being silently ignored.
"""

from __future__ import annotations

import time
from typing import Any

from app.engine_core.atmosphere import isa_atmosphere
from app.engine_core.performance import compute_turbojet_performance
from app.engine_core.thermo import components_l1 as C
from app.engine_core.thermo import properties as tp
from app.engine_core.thermo.components_l1 import RESIDUAL_TOL
from app.engine_core.types import CycleCalculationError, TurbojetCycleInputs

SOLVER_VERSION = "L1-turbojet-1.1.0"

# The helpers now live in components_l1 (shared with the turbofan); the old private names are kept.
_station, _elements, _solve_far, _critical_T = C.station, C.elements, C.solve_far, C.critical_T


def _unsupported(inputs: TurbojetCycleInputs) -> list[str]:
    out = []
    if inputs.afterburner_exit_temperature_K is not None:
        out.append("afterburner")
    if inputs.use_inlet_area_mass_flow:
        out.append("mass flow from inlet capture area")
    if inputs.use_equilibrium_combustion:
        out.append("equilibrium combustion")
    return out


def simulate_turbojet_l1(inputs: TurbojetCycleInputs) -> dict[str, Any]:
    t_start = time.perf_counter()
    bad = _unsupported(inputs)
    if bad:
        raise CycleCalculationError("Level 1 does not model " + ", ".join(bad) + " yet; use Level 0 for these.")
    for name, v in [("compressor_efficiency", inputs.compressor_efficiency),
                    ("turbine_efficiency", inputs.turbine_efficiency),
                    ("combustor_efficiency", inputs.combustor_efficiency),
                    ("mechanical_efficiency", inputs.mechanical_efficiency),
                    ("nozzle_efficiency", inputs.nozzle_efficiency),
                    ("inlet_pressure_recovery", inputs.inlet_pressure_recovery)]:
        if not 0.0 < v <= 1.0:
            raise CycleCalculationError(f"{name} must be between 0 and 1.")

    a = tp.air()
    atm = isa_atmosphere(inputs.altitude_m)
    T0, p0 = atm.temperature_K, atm.pressure_Pa
    V0 = inputs.mach * a.sound_speed(T0)
    Tt0 = a.T_from_h(a.h(T0) + 0.5 * V0 * V0, guess=T0)
    pt0 = a.isentropic_p(T0, p0, Tt0)

    Tt2, pt2 = Tt0, pt0 * inputs.inlet_pressure_recovery

    Tt3, pt3, w_c = C.compress(a, Tt2, pt2, inputs.compressor_pressure_ratio, inputs.compressor_efficiency)

    Tt4 = inputs.turbine_inlet_temperature_K
    lhv = inputs.fuel_heating_value_J_kg
    eta_b = inputs.combustor_efficiency
    f, far_iters = C.solve_far(a, Tt3, Tt4, eta_b, lhv)
    pt4 = pt3 * (1.0 - inputs.combustor_pressure_loss_fraction)
    # bleed and cooling, per kg of compressor air (the turbojet's reference flow is all of its air)
    sa = C.secondary_air(a, f, Tt3, Tt4, inputs.bleed_fraction_hpc_exit, inputs.cooling_fraction_hpt_inlet)
    g = sa.gas

    eta_m = inputs.mechanical_efficiency
    dh_t = w_c / (sa.turbine_flow * eta_m)
    h5, Tt5, pt5 = C.turbine(g, sa.h41, sa.Tt41, pt4, dh_t, inputs.turbine_efficiency, "Turbine")

    if pt5 <= p0:
        raise CycleCalculationError("Nozzle inlet stagnation pressure must exceed ambient pressure.")

    m_a = inputs.mass_flow_air_kg_s
    m_e = m_a * sa.turbine_flow
    noz = C.nozzle(g, Tt5, pt5, p0, inputs.nozzle_efficiency, m_e, "Nozzle")
    choked, pe, Ve, Te, Me = noz["choked"], noz["pe"], noz["Ve"], noz["Te"], noz["Me"]
    A_e = inputs.nozzle_exit_area_m2 or noz["Ae"]
    p_thrust = (pe - p0) * A_e if inputs.include_pressure_thrust else 0.0

    perf, perf_warnings = compute_turbojet_performance(
        mass_flow_air_kg_s=m_a, fuel_air_ratio=f, fuel_heating_value_J_kg=lhv,
        freestream_velocity_m_s=V0, exit_velocity_m_s=Ve, pressure_thrust_N=p_thrust,
        fuel_flow_kg_s_override=m_a * sa.fuel, exit_mass_flow_kg_s_override=m_e)

    # --- conservation residuals (per kg of inlet air) -----------------------------------------------
    elem_res = C.element_residual(a, sa.fuel, [(a, sa.bleed), (g, sa.turbine_flow)])
    mass_res = abs(sum(g.Y.values()) - 1.0) + abs(sa.bleed + sa.turbine_flow - (1.0 + sa.fuel))

    q = eta_b * sa.fuel * lhv
    shaft_loss = w_c * (1.0 / eta_m - 1.0)
    e_inflow = (a.h(Tt0) - a.h(tp.T_REF)) + q
    e_outflow = (sa.turbine_flow * (g.h(Te) - g.h(tp.T_REF) + 0.5 * Ve * Ve)
                 + sa.bleed * (a.h(Tt3) - a.h(tp.T_REF)) + shaft_loss)
    energy_res = abs(e_inflow - e_outflow) / q
    w_t = sa.turbine_flow * (sa.h41 - g.h(Tt5))
    shaft_res = abs(eta_m * w_t - w_c) / w_c

    residuals = {"element_balance": elem_res, "mass_balance": mass_res,
                 "energy_balance": energy_res, "shaft_power_balance": shaft_res}
    failed = [k for k, v in residuals.items() if not v <= RESIDUAL_TOL]
    warnings = list(perf_warnings)
    if failed:
        warnings.append("Conservation check failed: " + ", ".join(failed) + f" above {RESIDUAL_TOL:g}.")

    stations = [
        _station(0, "Freestream", a, Tt0, pt0, static_temperature_K=T0, static_pressure_Pa=p0,
                 velocity_m_s=V0, mach=inputs.mach),
        _station(2, "Inlet exit", a, Tt2, pt2),
        _station(3, "Compressor exit", a, Tt3, pt3),
        _station(4, "Combustor exit", tp.products(f), Tt4, pt4),
        *([_station(41, "Turbine inlet (after cooling mix)", g, sa.Tt41, pt4)] if sa.cooling else []),
        _station(5, "Turbine exit", g, Tt5, pt5),
        _station(9, "Nozzle exit", g, Tt5, pt5 * 1.0, static_temperature_K=Te, static_pressure_Pa=pe,
                 velocity_m_s=Ve, mach=Me),
    ]

    return {
        **perf,
        "fidelity_level": 1,
        "fidelity": "Level 1: variable-property ideal gas, frozen complete-combustion products",
        "valid": not failed,
        "invalid_reason": None if not failed else warnings[-1],
        "stations": stations,
        "compressor_specific_work_J_per_kg": w_c,
        "turbine_specific_work_J_per_kg_air": w_t,
        "nozzle_choked": choked,
        "bleed_fraction_hpc_exit": sa.bleed,
        "cooling_fraction_hpt_inlet": sa.cooling,
        "turbine_inlet_temperature_after_cooling_K": sa.Tt41,
        "nozzle_exit_pressure_Pa": pe,
        "nozzle_exit_area_m2": A_e,
        "exit_velocity_m_s": Ve,
        "freestream_velocity_m_s": V0,
        "ambient_pressure_Pa": p0,
        "residuals": residuals,
        "warnings": warnings,
        "diagnostics": {
            "solver_version": SOLVER_VERSION,
            "residual_tolerance": RESIDUAL_TOL,
            "combustor_bisection_iterations": far_iters,
            "property_source": "NASA 7-coefficient polynomials, McBride, Gordon and Reno (1993), NASA TM-4513",
            "fuel_surrogate": "Jet-A(g), C12H23",
            "fuel_surrogate_lhv_J_per_kg": tp.lower_heating_value(),
            "wall_time_s": time.perf_counter() - t_start,
            "assumptions": [
                "Ideal gas (no compressibility or departure functions).",
                "Frozen complete-combustion products, lean mixtures only; no dissociation.",
                "Fuel enters at 298.15 K; combustion inefficiency is lost heat.",
                "Adiabatic components; mechanical loss leaves the gas path as heat.",
                "Convergent nozzle; nozzle efficiency applied to the ideal kinetic energy, as in Level 0.",
                "Bleed leaves at compressor exit; cooling air mixes at the turbine inlet at constant pressure, "
                "all of it before the turbine does work (the Level 0 convention).",
            ],
        },
    }


def compare_levels(inputs: TurbojetCycleInputs) -> dict[str, Any]:
    """Level 0 and Level 1 for the same inputs, with the differences."""
    from app.engine_core.turbojet import simulate_turbojet_cycle

    l0 = simulate_turbojet_cycle(inputs)
    l1 = simulate_turbojet_l1(inputs)
    l0_st = {int(s["station"]): s for s in l0["station_table"].values()} if isinstance(
        l0.get("station_table"), dict) else {}
    keys = ["thrust_kN", "TSFC_kg_per_kN_hr", "fuel_air_ratio", "specific_thrust_N_per_kg_s",
            "exit_velocity_m_s", "thermal_efficiency_estimate"]
    diff = {}
    for k in keys:
        v0, v1 = l0.get(k), l1.get(k)
        if isinstance(v0, (int, float)) and isinstance(v1, (int, float)) and v0:
            diff[k] = {"level0": v0, "level1": v1, "delta_percent": 100.0 * (v1 - v0) / abs(v0)}
    temps = {}
    for s in l1["stations"]:
        s0 = l0_st.get(s["station"])
        if s0 and "stagnation_temperature_K" in s0:
            temps[str(s["station"])] = {"level0_K": s0["stagnation_temperature_K"],
                                        "level1_K": s["stagnation_temperature_K"]}
    return {"level0": l0, "level1": l1, "differences": diff, "station_temperatures": temps}
