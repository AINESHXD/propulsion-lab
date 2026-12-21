"""Level 1 ramjet design point: variable-property ideal gas, frozen complete-combustion products (PHYSICS_GAPS gap 5).

Same component definitions as the Level 0 ramjet (`ramjet.py`), so the two compare like for like:

* freestream stagnation state from the enthalpy, h(Tt0) = h(T0) + V0^2/2, and the isentrope;
* inlet recovery: the user's value, capped by the MIL-E-5008B curve when that option is on (the Level 0 function);
* diffuser: the Level 0 total-pressure loss pt3 = pt2 sqrt(eta_d), adiabatic;
* combustor: the shared sensible-enthalpy balance (`components_l1.solve_far`) with the combustor pressure loss;
* convergent nozzle with the nozzle efficiency on the ideal kinetic energy (`components_l1.nozzle`).

The Rayleigh thermal-choke check is Level 0's constant-gamma estimate, evaluated at the combustor-exit gamma of this
property model, and is labelled an estimate. Features Level 1 does not model (a divergent nozzle, equilibrium
combustion) raise `CycleCalculationError` rather than being ignored. Element, mass and energy residuals are
computed from the inverted states and mark the result invalid above `RESIDUAL_TOL`; nothing is clamped.
"""

from __future__ import annotations

import math
from typing import Any

from app.engine_core.atmosphere import isa_atmosphere
from app.engine_core.ramjet import _coerce_inputs, _mil_spec_inlet_recovery
from app.engine_core.thermo import components_l1 as C
from app.engine_core.thermo import properties as tp
from app.engine_core.thermo.components_l1 import RESIDUAL_TOL
from app.engine_core.types import CycleCalculationError

SOLVER_VERSION = "L1-ramjet-1.0.0"


def _rayleigh_exit_mach(Mi: float, tt_ratio: float, g: float) -> tuple[float, bool]:
    f = lambda M: (g + 1) * M * M * (2 + (g - 1) * M * M) / (1 + g * M * M) ** 2  # noqa: E731
    target = f(Mi) * tt_ratio
    if target >= 1.0:
        return 1.0, True
    lo, hi = Mi, 1.0
    for _ in range(60):
        mid = 0.5 * (lo + hi)
        lo, hi = (mid, hi) if f(mid) < target else (lo, mid)
    return 0.5 * (lo + hi), False


def simulate_ramjet_l1(inputs: Any) -> dict[str, Any]:
    c = _coerce_inputs(inputs)
    bad = []
    if abs(c.nozzle_divergent_area_ratio - 1.0) > 1e-12:
        bad.append("a convergent-divergent nozzle")
    if c.use_equilibrium_combustion:
        bad.append("equilibrium combustion")
    if bad:
        raise CycleCalculationError("Level 1 does not model " + " or ".join(bad) + " yet; use Level 0 for these.")
    if c.mach <= 0.0:
        raise CycleCalculationError("Ramjet flight Mach must be > 0.")
    if not 0.05 < c.combustor_inlet_mach < 1.0:
        raise CycleCalculationError("Combustor inlet Mach must be subsonic and > 0.05 for ramjet.")
    for name, v in [("combustor_efficiency", c.combustor_efficiency), ("nozzle_efficiency", c.nozzle_efficiency),
                    ("diffuser_efficiency", c.diffuser_efficiency),
                    ("inlet_pressure_recovery", c.inlet_pressure_recovery)]:
        if not 0.0 < v <= 1.0:
            raise CycleCalculationError(f"{name} must be between 0 and 1.")

    a = tp.air()
    atm = isa_atmosphere(c.altitude_m)
    T0, p0 = atm.temperature_K, atm.pressure_Pa
    V0 = c.mach * a.sound_speed(T0)
    Tt0 = a.T_from_h(a.h(T0) + 0.5 * V0 * V0, guess=T0)
    pt0 = a.isentropic_p(T0, p0, Tt0)

    recovery = min(c.inlet_pressure_recovery, _mil_spec_inlet_recovery(c.mach)) if c.use_mil_spec_inlet_recovery \
        else c.inlet_pressure_recovery
    Tt2, pt2 = Tt0, pt0 * recovery
    Tt3, pt3 = Tt2, pt2 * math.sqrt(c.diffuser_efficiency)

    Tt4 = c.combustor_exit_temperature_K
    if Tt4 <= Tt3:
        raise CycleCalculationError(f"Combustor exit temperature {Tt4:.0f} K must exceed the inlet's {Tt3:.0f} K.")
    lhv, eta_b = c.fuel_heating_value_J_kg, c.combustor_efficiency
    f, far_iters = C.solve_far(a, Tt3, Tt4, eta_b, lhv)
    pt4 = pt3 * (1.0 - c.combustor_pressure_loss_fraction)
    g = tp.products(f)

    m_a = c.mass_flow_air_kg_s
    m_e = m_a * (1.0 + f)
    noz = C.nozzle(g, Tt4, pt4, p0, c.nozzle_efficiency, m_e, "Ramjet nozzle")
    Ve, pe, Te, Ae = noz["Ve"], noz["pe"], noz["Te"], noz["Ae"]
    mom = m_e * Ve - m_a * V0
    thrust = mom + noz["pressure_thrust_N"]
    if thrust <= 0.0:
        raise CycleCalculationError("Ramjet produced non-positive net thrust.")

    # combustor-inlet static state at the stated Mach, on this property model: h(Tt) - h(T) = M^2 gamma R T / 2
    Mc = c.combustor_inlet_mach
    lo, hi = 0.8 * Tt3, Tt3      # M < 1 and gamma <= 1.4 put the static temperature above Tt/1.2
    for _ in range(100):
        mid = 0.5 * (lo + hi)
        lo, hi = (lo, mid) if 2 * (a.h(Tt3) - a.h(mid)) > Mc * Mc * a.gamma(mid) * a.R * mid else (mid, hi)
    T3 = 0.5 * (lo + hi)
    M_out, choked_thermal = _rayleigh_exit_mach(Mc, Tt4 / Tt3, g.gamma(Tt4))

    fuel = f * m_a
    q = eta_b * f * lhv
    e_in = (a.h(Tt0) - a.h(tp.T_REF)) + q
    e_out = (1.0 + f) * (g.h(Te) - g.h(tp.T_REF) + 0.5 * Ve * Ve)
    residuals = {"element_balance": C.element_residual(a, f, [(g, 1.0 + f)]),
                 "mass_balance": abs(sum(g.Y.values()) - 1.0),
                 "energy_balance": abs(e_in - e_out) / q}
    failed = [k for k, v in residuals.items() if not v <= RESIDUAL_TOL]

    warnings = ["Level 1 ramjet: subsonic combustion only, no isolator; convergent nozzle."]
    if c.mach < 1.5:
        warnings.append("CAUTION: Ramjets are inefficient below ~M1.5 — ram compression is insufficient.")
    if c.mach > 5.0:
        warnings.append("CAUTION: Inlet recovery model loses fidelity above ~M5.")
    if choked_thermal:
        warnings.append("CRITICAL: Heat addition is at or near Rayleigh thermal choking (constant-gamma estimate at "
                        "the exit gamma) — reduce the combustor exit temperature.")
    elif M_out > 0.95:
        warnings.append("CAUTION: Combustor exit Mach approaches 1 (constant-gamma Rayleigh estimate).")
    if not noz["choked"]:
        warnings.append("INFO: Nozzle is unchoked at this operating point.")
    if failed:
        warnings.append("Conservation check failed: " + ", ".join(failed) + f" above {RESIDUAL_TOL:g}.")

    ke = 0.5 * (m_e * Ve * Ve - m_a * V0 * V0)
    return {
        "engine_type": "ramjet",
        "fidelity_level": 1,
        "fidelity": "Level 1: variable-property ideal gas, frozen complete-combustion products",
        "valid": not failed,
        "invalid_reason": None if not failed else warnings[-1],
        "thrust_N": thrust, "thrust_kN": thrust / 1000.0,
        "specific_thrust_N_per_kg_s": thrust / m_a,
        "fuel_air_ratio": f, "fuel_flow_kg_s": fuel,
        "TSFC_kg_per_N_s": fuel / thrust, "TSFC_kg_per_kN_hr": fuel / thrust * 3.6e6,
        "exit_velocity_m_s": Ve, "freestream_velocity_m_s": V0,
        "nozzle_choked": noz["choked"], "momentum_thrust_N": mom, "pressure_thrust_N": noz["pressure_thrust_N"],
        "nozzle_exit_pressure_Pa": pe, "nozzle_exit_area_m2": Ae,
        "thermal_efficiency": ke / (fuel * lhv),
        "propulsive_efficiency": thrust * V0 / ke if ke > 0 else None,
        "overall_efficiency": thrust * V0 / (fuel * lhv),
        "stations": [
            C.station(0, "Freestream", a, Tt0, pt0, static_temperature_K=T0, static_pressure_Pa=p0, velocity_m_s=V0,
                      mach=c.mach),
            C.station(2, "Inlet exit", a, Tt2, pt2),
            C.station(3, "Diffuser exit / combustor inlet", a, Tt3, pt3, static_temperature_K=T3, mach=Mc),
            C.station(4, "Combustor exit", g, Tt4, pt4),
            C.station(9, "Ramjet nozzle exit", g, Tt4, pt4, static_temperature_K=Te, static_pressure_Pa=pe,
                      velocity_m_s=Ve, mach=noz["Me"]),
        ],
        "residuals": residuals,
        "warnings": warnings,
        "extra": {"applied_inlet_recovery": recovery, "mil_spec_inlet_recovery": _mil_spec_inlet_recovery(c.mach),
                  "combustor_exit_mach_estimate": M_out, "rayleigh_thermal_choke": choked_thermal,
                  "ram_pressure_ratio": pt2 / p0},
        "diagnostics": {
            "solver_version": SOLVER_VERSION, "residual_tolerance": RESIDUAL_TOL,
            "combustor_bisection_iterations": far_iters,
            "property_source": "NASA 7-coefficient polynomials, McBride, Gordon and Reno (1993), NASA TM-4513",
            "fuel_surrogate": "Jet-A(g), C12H23",
            "assumptions": ["Ideal gas; frozen complete-combustion products, lean only; no dissociation.",
                            "Fuel enters at 298.15 K; combustion inefficiency is lost heat.",
                            "Adiabatic inlet and diffuser; the Level 0 diffuser loss pt3 = pt2 sqrt(eta_d).",
                            "Convergent nozzle; nozzle efficiency on the ideal kinetic energy, as in Level 0.",
                            "Rayleigh thermal-choke check is a constant-gamma estimate."],
        },
    }


def compare_ramjet_levels(inputs: Any) -> dict[str, Any]:
    from app.engine_core.ramjet import simulate_ramjet_cycle

    l0, l1 = simulate_ramjet_cycle(inputs), simulate_ramjet_l1(inputs)
    diff = {}
    for k in ["thrust_kN", "TSFC_kg_per_kN_hr", "fuel_air_ratio", "specific_thrust_N_per_kg_s", "exit_velocity_m_s"]:
        v0, v1 = l0.get(k), l1.get(k)
        if isinstance(v0, (int, float)) and isinstance(v1, (int, float)) and v0:
            diff[k] = {"level0": v0, "level1": v1, "delta_percent": 100.0 * (v1 - v0) / abs(v0)}
    return {"level0": l0, "level1": l1, "differences": diff}
