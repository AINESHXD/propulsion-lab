"""Level 1 turboprop design point: variable-property ideal gas, frozen complete-combustion products (gap 5).

Same component definitions as the Level 0 turboprop (`turboprop.py`): inlet, compressor, combustor, bleed and
cooling (`components_l1.secondary_air`), a gas-generator turbine that drives the compressor, a free power turbine
for the propeller, and a convergent residual nozzle. The power turbine is sized by the Level 0 rule, done on
enthalpy: expand to the minimum core-nozzle temperature, then shrink the actual drop by 10 % steps until the nozzle
inlet stagnation pressure exceeds 1.05 times ambient. The propeller is the Level 0 curve (`_propeller_efficiency`,
actuator disk when static); it is not a property model and is unchanged.

Element, mass, energy (whole engine, with the shaft power as an outflow) and gas-generator shaft residuals are
computed from the inverted states and mark the result invalid above `RESIDUAL_TOL`. Equilibrium combustion is
refused rather than ignored. Nothing is clamped.
"""

from __future__ import annotations

import math
from typing import Any

from app.engine_core.atmosphere import isa_atmosphere
from app.engine_core.thermo import components_l1 as C
from app.engine_core.thermo import properties as tp
from app.engine_core.thermo.components_l1 import RESIDUAL_TOL
from app.engine_core.turboprop import _actuator_disk_static_thrust, _coerce_inputs, _propeller_efficiency
from app.engine_core.types import CycleCalculationError

SOLVER_VERSION = "L1-turboprop-1.0.0"


def simulate_turboprop_l1(inputs: Any) -> dict[str, Any]:
    c = _coerce_inputs(inputs)
    if c.use_equilibrium_combustion:
        raise CycleCalculationError("Level 1 does not model equilibrium combustion yet; use Level 0 for it.")
    for name, v in [("compressor_efficiency", c.compressor_efficiency), ("hp_turbine_efficiency", c.hp_turbine_efficiency),
                    ("power_turbine_efficiency", c.power_turbine_efficiency),
                    ("combustor_efficiency", c.combustor_efficiency), ("mechanical_efficiency", c.mechanical_efficiency),
                    ("gearbox_efficiency", c.gearbox_efficiency), ("nozzle_efficiency", c.nozzle_efficiency),
                    ("inlet_pressure_recovery", c.inlet_pressure_recovery)]:
        if not 0.0 < v <= 1.0:
            raise CycleCalculationError(f"{name} must be between 0 and 1.")

    a = tp.air()
    atm = isa_atmosphere(c.altitude_m)
    T0, p0 = atm.temperature_K, atm.pressure_Pa
    V0 = c.mach * a.sound_speed(T0)
    Tt0 = a.T_from_h(a.h(T0) + 0.5 * V0 * V0, guess=T0)
    pt0 = a.isentropic_p(T0, p0, Tt0)
    Tt2, pt2 = Tt0, pt0 * c.inlet_pressure_recovery
    Tt3, pt3, w_c = C.compress(a, Tt2, pt2, c.compressor_pressure_ratio, c.compressor_efficiency)

    lhv, eta_b, eta_m = c.fuel_heating_value_J_kg, c.combustor_efficiency, c.mechanical_efficiency
    f, far_iters = C.solve_far(a, Tt3, c.turbine_inlet_temperature_K, eta_b, lhv)
    pt4 = pt3 * (1.0 - c.combustor_pressure_loss_fraction)
    sa = C.secondary_air(a, f, Tt3, c.turbine_inlet_temperature_K, c.bleed_fraction_hpc_exit,
                         c.cooling_fraction_hpt_inlet)
    g, m_t = sa.gas, sa.turbine_flow

    dh_hpt = w_c / (m_t * eta_m)
    h45, Tt45, pt45 = C.turbine(g, sa.h41, sa.Tt41, pt4, dh_hpt, c.hp_turbine_efficiency, "HP turbine")

    # power turbine, the Level 0 sizing rule on enthalpy
    dh_pt = max(0.0, h45 - g.h(c.minimum_core_nozzle_temperature_K))
    steps = 0

    def pt_exit(dh: float) -> tuple[float, float, float]:
        return C.turbine(g, h45, Tt45, pt45, dh, c.power_turbine_efficiency, "Power turbine")

    h5, Tt5, pt5 = pt_exit(dh_pt)
    while pt5 < 1.05 * p0 and dh_pt > 5.0 * g.cp(Tt45):
        dh_pt *= 0.9
        steps += 1
        h5, Tt5, pt5 = pt_exit(dh_pt)
    if pt5 <= p0:
        raise CycleCalculationError("Power turbine work extraction left the residual nozzle unusable.")

    m_a = c.mass_flow_air_kg_s
    shaft_W = m_a * m_t * dh_pt * eta_m * c.gearbox_efficiency

    tip_V = math.sqrt(V0 ** 2 + (math.pi * c.propeller_diameter_m * c.propeller_rpm / 60.0) ** 2)
    tip_M = tip_V / atm.speed_of_sound_m_s
    eta_prop, regime, J = _propeller_efficiency(V0, c.propeller_rpm, c.propeller_diameter_m,
                                                c.peak_propeller_efficiency, c.advance_ratio_at_peak, tip_M)
    if regime == "advance-ratio":
        F_prop = eta_prop * shaft_W / max(V0, 1e-3)
    else:
        F_prop = _actuator_disk_static_thrust(shaft_W, c.propeller_diameter_m, atm.density_kg_m3)
        eta_prop = 0.0

    m_e = m_a * m_t
    noz = C.nozzle(g, Tt5, pt5, p0, c.nozzle_efficiency, m_e, "Residual core nozzle")
    Ve, pe, Te = noz["Ve"], noz["pe"], noz["Te"]
    mom = m_e * Ve - m_a * V0
    F_jet = mom + noz["pressure_thrust_N"]
    thrust = F_prop + F_jet
    if thrust <= 0.0:
        raise CycleCalculationError("Turboprop produced non-positive net thrust.")
    fuel = m_a * sa.fuel

    # residuals, per kg of reference air
    q = eta_b * sa.fuel * lhv
    w_pt = m_t * dh_pt
    e_in = (a.h(Tt0) - a.h(tp.T_REF)) + q
    e_out = (m_t * (g.h(Te) - g.h(tp.T_REF) + 0.5 * Ve * Ve) + sa.bleed * (a.h(Tt3) - a.h(tp.T_REF))
             + w_pt + w_c * (1.0 / eta_m - 1.0))
    residuals = {"element_balance": C.element_residual(a, sa.fuel, [(a, sa.bleed), (g, m_t)]),
                 "mass_balance": abs(sum(g.Y.values()) - 1.0) + abs(sa.bleed + m_t - (1.0 + sa.fuel)),
                 "energy_balance": abs(e_in - e_out) / q,
                 "shaft_power_balance": abs(eta_m * m_t * (sa.h41 - g.h(Tt45)) - w_c) / w_c}
    failed = [k for k, v in residuals.items() if not v <= RESIDUAL_TOL]

    warnings = ["Turboprop model uses a simplified propeller curve, not a propeller map."]
    if tip_M > 0.92:
        warnings.append("CAUTION: Propeller tip Mach number is high; tip losses are simplified.")
    if regime == "static-actuator-disk":
        warnings.append("INFO: Static / low-Mach regime — propeller thrust uses actuator-disk model.")
    if steps:
        warnings.append(f"INFO: Power-turbine drop reduced in {steps} step(s) of 10 % to keep the nozzle inlet "
                        "above 1.05 times ambient (the Level 0 sizing rule).")
    if failed:
        warnings.append("Conservation check failed: " + ", ".join(failed) + f" above {RESIDUAL_TOL:g}.")

    return {
        "engine_type": "turboprop",
        "fidelity_level": 1,
        "fidelity": "Level 1: variable-property ideal gas, frozen complete-combustion products",
        "valid": not failed,
        "invalid_reason": None if not failed else warnings[-1],
        "thrust_N": thrust, "thrust_kN": thrust / 1000.0, "propeller_thrust_N": F_prop, "jet_thrust_N": F_jet,
        "specific_thrust_N_per_kg_s": thrust / m_a, "fuel_air_ratio": f, "fuel_flow_kg_s": fuel,
        "TSFC_kg_per_N_s": fuel / thrust, "TSFC_kg_per_kN_hr": fuel / thrust * 3.6e6,
        "shaft_power_W": shaft_W, "shaft_power_kW": shaft_W / 1000.0,
        "equivalent_shaft_power_kW": (shaft_W + F_jet * V0) / 1000.0,
        "BSFC_kg_per_kW_h": fuel * 3.6e6 / shaft_W if shaft_W > 0 else None,
        "exit_velocity_m_s": Ve, "freestream_velocity_m_s": V0, "nozzle_choked": noz["choked"],
        "nozzle_exit_pressure_Pa": pe,
        "stations": [
            C.station(0, "Freestream", a, Tt0, pt0, static_temperature_K=T0, static_pressure_Pa=p0, velocity_m_s=V0,
                      mach=c.mach),
            C.station(2, "Inlet exit", a, Tt2, pt2),
            C.station(3, "Compressor exit", a, Tt3, pt3),
            C.station(4, "Combustor exit", tp.products(f), c.turbine_inlet_temperature_K, pt4),
            *([C.station(41, "HP turbine inlet (after cooling mix)", g, sa.Tt41, pt4)] if sa.cooling else []),
            C.station(45, "HP turbine exit (gas-gen)", g, Tt45, pt45),
            C.station(5, "Power turbine exit / nozzle inlet", g, Tt5, pt5),
            C.station(9, "Residual core nozzle exit", g, Tt5, pt5, static_temperature_K=Te, static_pressure_Pa=pe,
                      velocity_m_s=Ve, mach=noz["Me"]),
        ],
        "residuals": residuals,
        "warnings": warnings,
        "extra": {"propeller_efficiency": eta_prop, "propeller_regime": regime, "advance_ratio": J,
                  "propeller_tip_mach": tip_M, "power_turbine_reduction_steps": steps},
        "diagnostics": {
            "solver_version": SOLVER_VERSION, "residual_tolerance": RESIDUAL_TOL,
            "combustor_bisection_iterations": far_iters,
            "property_source": "NASA 7-coefficient polynomials, McBride, Gordon and Reno (1993), NASA TM-4513",
            "fuel_surrogate": "Jet-A(g), C12H23",
            "assumptions": ["Ideal gas; frozen complete-combustion products, lean only; no dissociation.",
                            "Fuel enters at 298.15 K; combustion inefficiency is lost heat.",
                            "Adiabatic components; mechanical and gearbox losses leave the gas path as heat.",
                            "Power turbine sized by the Level 0 rule (minimum nozzle temperature, nozzle inlet "
                            "above 1.05 times ambient).",
                            "Propeller: the Level 0 analytic curve, not a map."],
        },
    }


def compare_turboprop_levels(inputs: Any) -> dict[str, Any]:
    from app.engine_core.turboprop import simulate_turboprop_cycle

    l0, l1 = simulate_turboprop_cycle(inputs), simulate_turboprop_l1(inputs)
    diff = {}
    for k in ["thrust_kN", "shaft_power_kW", "BSFC_kg_per_kW_h", "TSFC_kg_per_kN_hr", "fuel_air_ratio"]:
        v0, v1 = l0.get(k), l1.get(k)
        if isinstance(v0, (int, float)) and isinstance(v1, (int, float)) and v0:
            diff[k] = {"level0": v0, "level1": v1, "delta_percent": 100.0 * (v1 - v0) / abs(v0)}
    return {"level0": l0, "level1": l1, "differences": diff}
