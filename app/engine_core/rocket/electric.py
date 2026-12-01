"""Electric propulsion: gridded ion and Hall-effect thrusters.

Both accelerate ions electrostatically, so the exhaust speed comes from the accelerating voltage and the ion's mass,
v = sqrt(2 e V / m). What differs is how much of the voltage, the current and the propellant actually ends up in a
directed beam:

Gridded ion: ions are extracted by grids at the beam voltage V_b, carrying the beam current J_b.
    thrust      T = gamma * (J_b m / e) * sqrt(2 e V_b / m)
    propellant  mdot = (J_b m / e) / eta_m              (eta_m: mass utilisation, cathode flows included)
    power       P = J_b V_b + eps_B J_b + P_fixed        (eps_B: discharge loss per ampere of beam)

Hall: ions fall through part of the discharge voltage V_d in an annular channel, carrying part of the discharge current.
    v = sqrt(2 e eta_v V_d / m),   I_b = eta_b I_d,   T = gamma * (I_b m / e) * v
    mdot = (I_b m / e) / eta_m,    P = V_d I_d + P_fixed

gamma folds together beam divergence and multiply-charged ions. Each thruster type uses one set of typical
efficiencies (Goebel and Katz, Fundamentals of Electric Propulsion), not fitted per thruster. The ion values sit close
to NSTAR's and NEXT's own, so for those two the check is partly a fit; the Hall values are checked against SPT-100
and PPS-5000, and the newer, more efficient PPS-5000 comes out about a tenth short on thrust. Thrust per unit power follows as T / P = 2 eta / (g0 Isp).
"""

from __future__ import annotations

import math

G0 = 9.80665
E = 1.602176634e-19
AMU = 1.66053906660e-27

PROPELLANTS = {"Xe": ("Xenon", 131.293), "Kr": ("Krypton", 83.798), "Ar": ("Argon", 39.948)}

# typical efficiencies by thruster type (Goebel and Katz)
ION = dict(gamma=0.96, eta_m=0.82, eps_B=180.0, p_fixed_frac=0.03)
HALL = dict(gamma=0.90, eta_b=0.76, eta_v=0.90, eta_m=0.88, p_fixed_frac=0.03)


def thruster(kind: str, propellant: str, voltage_V: float, current_A: float, **over) -> dict:
    """Rate an ion or Hall thruster at a voltage and current (beam for ion, discharge for Hall)."""

    m = PROPELLANTS[propellant][1] * AMU
    if kind == "ion":
        k = {**ION, **over}
        v = math.sqrt(2 * E * voltage_V / m)
        mi = current_A * m / E
        T = k["gamma"] * mi * v
        mdot = mi / k["eta_m"]
        p_core = current_A * voltage_V + k["eps_B"] * current_A
        beam_power = current_A * voltage_V
        Ib = current_A
    elif kind == "hall":
        k = {**HALL, **over}
        v = math.sqrt(2 * E * k["eta_v"] * voltage_V / m)
        Ib = k["eta_b"] * current_A
        mi = Ib * m / E
        T = k["gamma"] * mi * v
        mdot = mi / k["eta_m"]
        p_core = voltage_V * current_A
        beam_power = 0.5 * mi * v * v
    else:
        raise ValueError(f"Unknown thruster type {kind!r}.")
    P = p_core * (1 + k["p_fixed_frac"])
    isp = T / (mdot * G0)
    eta = T * T / (2 * mdot * P)
    return {"kind": kind, "propellant": propellant, "voltage_V": voltage_V, "current_A": current_A, "thrust_N": T,
            "isp_s": isp, "mass_flow_kg_s": mdot, "power_W": P, "efficiency": eta, "ion_velocity_m_s": v,
            "thrust_per_power_mN_kW": T / P * 1e6, "beam_power_W": beam_power, "exhaust_velocity_m_s": isp * G0,
            "beam_current_A": Ib, "ion_mass_flow_kg_s": mi, "thrust_factor": k["gamma"], "ion_mass_amu": PROPELLANTS[propellant][1]}


def mission(thrust_N: float, mass_flow_kg_s: float, isp_s: float, dry_mass_kg: float, propellant_kg: float) -> dict:
    """Delta-v from the rocket equation and the firing time to use the propellant, for one thruster."""

    m0 = dry_mass_kg + propellant_kg
    dv = isp_s * G0 * math.log(m0 / dry_mass_kg)
    t = propellant_kg / mass_flow_kg_s
    return {"delta_v_m_s": dv, "firing_time_s": t, "initial_acceleration_m_s2": thrust_N / m0}
