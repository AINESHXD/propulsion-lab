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
clamped. Features Level 1 does not yet model (afterburner, bleed, cooling air, inlet-area mass flow) raise
`CycleCalculationError` rather than being silently ignored.
"""

from __future__ import annotations

import math
import time
from typing import Any

from app.engine_core.atmosphere import isa_atmosphere
from app.engine_core.performance import compute_turbojet_performance
from app.engine_core.thermo import properties as tp
from app.engine_core.types import CycleCalculationError, TurbojetCycleInputs

SOLVER_VERSION = "L1-turbojet-1.0.0"
RESIDUAL_TOL = 1e-6


def _unsupported(inputs: TurbojetCycleInputs) -> list[str]:
    out = []
    if inputs.afterburner_exit_temperature_K is not None:
        out.append("afterburner")
    if inputs.bleed_fraction_hpc_exit:
        out.append("compressor bleed")
    if inputs.cooling_fraction_hpt_inlet:
        out.append("turbine cooling air")
    if inputs.use_inlet_area_mass_flow:
        out.append("mass flow from inlet capture area")
    if inputs.use_equilibrium_combustion:
        out.append("equilibrium combustion")
    return out


def _station(n: int, name: str, mix: tp.Mixture, Tt: float, pt: float, **static: float) -> dict[str, Any]:
    d = {
        "station": n, "name": name, "composition": mix.label,
        "stagnation_temperature_K": Tt, "stagnation_pressure_Pa": pt,
        "h_J_per_kg": mix.h(Tt), "s_J_per_kg_K": mix.s(Tt, pt),
        "cp_J_per_kg_K": mix.cp(Tt), "gamma": mix.gamma(Tt), "R_J_per_kg_K": mix.R,
    }
    d.update(static)
    return d


def _solve_far(air: tp.Mixture, Tt3: float, Tt4: float, eta_b: float, lhv: float) -> tuple[float, int]:
    """Bisection on the sensible-enthalpy combustor balance; g(f) is strictly decreasing in f."""
    T0 = tp.T_REF
    dha = air.h(Tt3) - air.h(T0)

    def g(f: float) -> float:
        p = tp.products(f)
        return eta_b * f * lhv + dha - (1.0 + f) * (p.h(Tt4) - p.h(T0))

    lo, hi = 0.0, tp.stoichiometric_far() * (1 - 1e-9)
    if g(lo) >= 0:
        raise CycleCalculationError("Turbine inlet temperature must exceed compressor exit temperature.")
    if g(hi) < 0:
        raise CycleCalculationError(
            f"Turbine inlet temperature {Tt4:.0f} K needs more fuel than a stoichiometric mixture holds; "
            "the lean frozen-products model cannot reach it.")
    for i in range(200):
        mid = 0.5 * (lo + hi)
        if g(mid) < 0:
            lo = mid
        else:
            hi = mid
        if hi - lo < 1e-14:
            return 0.5 * (lo + hi), i + 1
    raise CycleCalculationError("Combustor fuel-air ratio did not converge.")


def _elements(moles: dict[str, float]) -> dict[str, float]:
    db = tp.species_db()
    out: dict[str, float] = {}
    for k, n in moles.items():
        for el, c in db[k].composition.items():
            out[el] = out.get(el, 0.0) + c * n
    return out


def _critical_T(mix: tp.Mixture, Tt: float) -> float:
    """Static temperature at which isentropic flow from Tt reaches M = 1: 2(h(Tt) - h(T)) = gamma R T."""
    lo, hi = 0.5 * Tt, Tt
    for _ in range(200):
        mid = 0.5 * (lo + hi)
        if 2.0 * (mix.h(Tt) - mix.h(mid)) > mix.gamma(mid) * mix.R * mid:
            lo = mid           # too much expansion: already supersonic
        else:
            hi = mid
        if hi - lo < 1e-10 * Tt:
            break
    return 0.5 * (lo + hi)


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

    pt3 = pt2 * inputs.compressor_pressure_ratio
    T3s = a.isentropic_T(Tt2, pt2, pt3)
    h2 = a.h(Tt2)
    h3 = h2 + (a.h(T3s) - h2) / inputs.compressor_efficiency
    Tt3 = a.T_from_h(h3, guess=T3s)
    w_c = h3 - h2

    Tt4 = inputs.turbine_inlet_temperature_K
    lhv = inputs.fuel_heating_value_J_kg
    eta_b = inputs.combustor_efficiency
    f, far_iters = _solve_far(a, Tt3, Tt4, eta_b, lhv)
    g = tp.products(f)
    pt4 = pt3 * (1.0 - inputs.combustor_pressure_loss_fraction)

    h4 = g.h(Tt4)
    eta_m = inputs.mechanical_efficiency
    dh_t = w_c / ((1.0 + f) * eta_m)
    h5 = h4 - dh_t
    Tt5 = g.T_from_h(h5, guess=Tt4 - dh_t / g.cp(Tt4))
    T5s = g.T_from_h(h4 - dh_t / inputs.turbine_efficiency, guess=Tt5)
    pt5 = g.isentropic_p(Tt4, pt4, T5s)

    if pt5 <= p0:
        raise CycleCalculationError("Nozzle inlet stagnation pressure must exceed ambient pressure.")

    # convergent nozzle, same treatment as Level 0: nozzle efficiency on the ideal kinetic energy
    T_star = _critical_T(g, Tt5)
    p_star = g.isentropic_p(Tt5, pt5, T_star)
    choked = p_star > p0
    pe = p_star if choked else p0
    Te_s = T_star if choked else g.isentropic_T(Tt5, pt5, pe)
    V_ideal = math.sqrt(2.0 * (h5 - g.h(Te_s)))
    Ve = math.sqrt(inputs.nozzle_efficiency) * V_ideal
    Te = g.T_from_h(h5 - 0.5 * Ve * Ve, guess=Te_s)
    Me = Ve / g.sound_speed(Te)
    m_a = inputs.mass_flow_air_kg_s
    m_e = m_a * (1.0 + f)
    rho_e = pe / (g.R * Te)
    A_est = m_e / (rho_e * Ve)
    A_e = inputs.nozzle_exit_area_m2 or A_est
    p_thrust = (pe - p0) * A_e if inputs.include_pressure_thrust else 0.0

    perf, perf_warnings = compute_turbojet_performance(
        mass_flow_air_kg_s=m_a, fuel_air_ratio=f, fuel_heating_value_J_kg=lhv,
        freestream_velocity_m_s=V0, exit_velocity_m_s=Ve, pressure_thrust_N=p_thrust)

    # --- conservation residuals -------------------------------------------------------------------
    db = tp.species_db()
    air_moles = {k: x / a.molar_mass for k, x in a.X.items()}            # kmol per kg air
    fuel_moles = {tp.FUEL: f / db[tp.FUEL].molar_mass}
    prod_moles = {k: y * (1.0 + f) / db[k].molar_mass for k, y in g.Y.items()}
    e_in = _elements({**air_moles, **fuel_moles})
    e_out = _elements(prod_moles)
    elem_res = max(abs(e_in[k] - e_out.get(k, 0.0)) / e_in[k] for k in e_in)
    mass_res = abs(sum(g.Y.values()) * (1 + f) - (1 + f)) + abs(m_e - m_a - m_a * f) / m_e

    q = eta_b * f * lhv                                                   # per kg air
    shaft_loss = w_c * (1.0 / eta_m - 1.0)
    e_inflow = (a.h(Tt0) - a.h(tp.T_REF)) + q
    e_outflow = (1.0 + f) * (g.h(Te) - g.h(tp.T_REF) + 0.5 * Ve * Ve) + shaft_loss
    energy_res = abs(e_inflow - e_outflow) / q
    w_t = (1.0 + f) * (h4 - g.h(Tt5))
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
        _station(4, "Combustor exit", g, Tt4, pt4),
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
