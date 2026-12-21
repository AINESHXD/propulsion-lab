"""Solid motor chamber filling: ignition rise and tail-off from the chamber mass balance (roadmap P2-6).

The quasi-steady march in `solid.py` neglects the gas stored in the chamber, so its pressure jumps to the operating
value at ignition and drops to zero at burnout. Here the chamber is a control volume V(w) (the free volume: ports,
any head and convergent volume given, plus the propellant already burned) holding gas at the chamber temperature:

    d(pc V / RT)/dt = rho_p r(pc) A_b(w) - mdot_nozzle(pc)          dw/dt = r(pc)          dV/dt = r A_b

    =>  V dpc/dt = RT (rho_p r A_b - mdot_nozzle) - pc r A_b

RT is taken from the delivered characteristic velocity, RT = (c* Gamma(gamma))^2 / gamma, so with the storage terms
dropped this reduces exactly to the quasi-steady equation; with them kept the plateau is lower by the factor
(1 - rho_gas / rho_p), the gas-density correction the quasi-steady form leaves out.

Nozzle flow: choked, pc At / c*, above the critical pressure ratio; below it, isentropic subsonic flow through the
throat area to ambient (a simplification: with a divergent section the throat of a subsonic nozzle is below ambient
pressure, so the flow is slightly underestimated in these short phases). Thrust: the quasi-steady thrust coefficient
while choked; unchoked, the mass flow times the isentropic jet velocity to ambient; both times the same divergence
factor and nozzle efficiency as the quasi-steady march.

Stated assumptions: the whole burning surface ignites at t = 0 (no igniter or flame-spread model); the chamber gas is
at the chamber temperature throughout (no heat loss, and isothermal blowdown in the tail-off); the burn-rate law
holds down to ambient pressure. The tail-off ends when the chamber is within 2 % of ambient pressure.
A failed integration is reported, never replaced by the quasi-steady curve.
"""

from __future__ import annotations

import math

import numpy as np
from scipy.integrate import solve_ivp

from app.engine_core.rocket.solid import PROPELLANTS, Segment, thrust_coefficient

END_RATIO = 1.02        # tail-off ends when pc falls to this multiple of ambient


def _gamma_fn(g: float) -> float:
    return math.sqrt(g) * (2.0 / (g + 1.0)) ** ((g + 1.0) / (2.0 * (g - 1.0)))


def free_volume_initial(segments: list[Segment]) -> float:
    """Port volume of the grain: each segment's bore (case inner diameter times length) minus its propellant."""
    return sum(math.pi * (s.outer_diameter / 2) ** 2 * s.length - s.volume() for s in segments)


def chamber_filling(propellant: str, segments: list[Segment], throat_diameter_m: float, area_ratio: float, *,
                    ambient_Pa: float = 101_325.0, nozzle_factor: float, extra_free_volume_m3: float = 0.0,
                    samples: int = 400) -> dict:
    """Integrate ignition, burn and tail-off. Returns `solved` and, when solved, the curve and summary figures.

    `nozzle_factor` is the divergence factor times the propellant's nozzle efficiency, as in the quasi-steady march."""
    P = PROPELLANTS[propellant]
    g = P.gamma
    At = math.pi * throat_diameter_m ** 2 / 4
    cstar = P.cstar * P.eta_cstar
    RT = (cstar * _gamma_fn(g)) ** 2 / g
    crit = (2.0 / (g + 1.0)) ** (g / (g - 1.0))
    psi = lambda x: math.sqrt(max(0.0, 2 * g / (g - 1) * (x ** (2 / g) - x ** ((g + 1) / g))))  # noqa: E731
    psi_c = psi(crit)
    wmax = max(s.web() for s in segments)
    V0 = free_volume_initial(segments) + extra_free_volume_m3
    if V0 <= 0.0:
        return {"solved": False, "failure_reason": "The grain leaves no free volume in the chamber (an end-burner fills "
                "its case); give the head and convergent volume to integrate the chamber filling."}

    # free volume as a function of web: V0 plus the propellant burned, the integral of A_b dw
    wg = np.linspace(0.0, wmax, 2001)
    Ab_g = np.array([sum(s.burning_area(w) for s in segments) for w in wg])
    Vg = V0 + np.concatenate([[0.0], np.cumsum(0.5 * (Ab_g[1:] + Ab_g[:-1]) * np.diff(wg))])

    def Ab(w: float) -> float:
        return sum(s.burning_area(w) for s in segments)

    def rate(pc: float) -> float:
        return P.r_ref * (max(pc, 1.0) / P.p_ref) ** P.n

    def nozzle(pc: float) -> float:
        if pc <= ambient_Pa:
            return 0.0
        x = ambient_Pa / pc
        choked = pc * At / cstar
        return choked if x <= crit else choked * psi(x) / psi_c

    def thrust(pc: float) -> float:
        if pc <= ambient_Pa:
            return 0.0
        if ambient_Pa / pc <= crit:
            cf, _ = thrust_coefficient(g, area_ratio, pc, ambient_Pa)
            return max(0.0, nozzle_factor * cf * pc * At)
        v = math.sqrt(2 * g / (g - 1) * RT * (1 - (ambient_Pa / pc) ** ((g - 1) / g)))
        return nozzle_factor * nozzle(pc) * v

    def burn_rhs(t, y):
        pc, w = y
        w = min(w, wmax)
        r = rate(pc)
        A = Ab(w)
        V = float(np.interp(w, wg, Vg))
        return [(RT * (P.density * r * A - nozzle(pc)) - pc * r * A) / V, r]

    def burnout(t, y):
        return y[1] - wmax * (1 - 1e-9)
    burnout.terminal, burnout.direction = True, 1

    # a time scale for the integration limit: quasi-steady burn time at the initial pressure, generously
    K = P.density * P.r_ref * P.p_ref ** (-P.n) * cstar / At
    A0 = Ab(0.0)
    if A0 <= 0.0:
        return {"solved": False, "failure_reason": "The grain has no burning surface."}
    pc_qs0 = (K * A0) ** (1.0 / (1.0 - P.n))
    t_scale = wmax / rate(min(pc_qs0, 1e9))
    s1 = solve_ivp(burn_rhs, (0.0, 50.0 * t_scale + 10.0), [ambient_Pa, 0.0], method="LSODA", events=burnout,
                   rtol=1e-8, atol=[1e-3, 1e-12], dense_output=True, max_step=t_scale / 200)
    if s1.status != 1:
        why = s1.message if s1.status < 0 else ("the web did not burn out within the time limit (the chamber pressure "
                                                "stalled; the motor may not sustain combustion at this Kn)")
        return {"solved": False, "failure_reason": f"Chamber filling integration failed during the burn: {why}."}
    t_b = float(s1.t_events[0][0])
    pc_b = float(s1.y_events[0][0][0])
    V_b = float(Vg[-1])

    def blow_rhs(t, y):
        return [-RT * nozzle(y[0]) / V_b]

    def ended(t, y):
        return y[0] - END_RATIO * ambient_Pa
    ended.terminal, ended.direction = True, -1

    if pc_b > END_RATIO * ambient_Pa:
        tau = V_b * cstar / (RT * At)      # blowdown time constant while choked
        s2 = solve_ivp(blow_rhs, (t_b, t_b + 1000.0 * tau + 1.0), [pc_b], method="LSODA", events=ended, rtol=1e-8,
                       atol=1e-3, dense_output=True)
        if s2.status != 1:
            return {"solved": False, "failure_reason": f"Chamber filling integration failed in the tail-off: {s2.message}."}
        t_end = float(s2.t_events[0][0])
    else:
        s2, t_end = None, t_b

    n1 = max(20, int(samples * t_b / t_end))
    ts1 = np.unique(np.concatenate([np.geomspace(max(t_b * 1e-6, 1e-9), t_b, n1 // 2), np.linspace(0, t_b, n1 // 2)]))
    curve = []
    for t in ts1:
        pc, w = s1.sol(t)
        w = min(float(w), wmax)
        curve.append({"time_s": float(t), "chamber_pressure_Pa": float(pc), "web_m": w, "thrust_N": thrust(float(pc)),
                      "nozzle_mass_flow_kg_s": nozzle(float(pc)),
                      "generated_mass_flow_kg_s": P.density * rate(float(pc)) * Ab(w), "phase": "burn"})
    if s2 is not None:
        for t in np.linspace(t_b, t_end, max(20, samples - n1))[1:]:
            pc = float(s2.sol(t)[0])
            curve.append({"time_s": float(t), "chamber_pressure_Pa": pc, "web_m": wmax, "thrust_N": thrust(pc),
                          "nozzle_mass_flow_kg_s": nozzle(pc), "generated_mass_flow_kg_s": 0.0, "phase": "tail-off"})

    tt = np.array([c["time_s"] for c in curve])
    F = np.array([c["thrust_N"] for c in curve])
    pcs = np.array([c["chamber_pressure_Pa"] for c in curve])
    mn = np.array([c["nozzle_mass_flow_kg_s"] for c in curve])
    impulse = float(np.trapezoid(F, tt))
    expelled = float(np.trapezoid(mn, tt))
    gas_left = ambient_Pa * END_RATIO * V_b / RT
    m_prop = P.density * sum(s.volume() for s in segments)
    i90 = np.argmax(pcs >= 0.9 * pc_qs0) if np.any(pcs >= 0.9 * pc_qs0) else None
    return {
        "solved": True,
        "method": "chamber mass balance (filling, burn, blowdown), isothermal gas at the chamber temperature",
        "assumptions": ["whole burning surface ignited at t = 0 (no igniter or flame-spread model)",
                        "chamber gas at the chamber temperature throughout, no heat loss",
                        "burn-rate law used down to ambient pressure",
                        "unchoked nozzle flow taken through the throat area to ambient"],
        "initial_free_volume_m3": V0, "final_free_volume_m3": V_b,
        "ignition_rise_time_s": float(tt[i90]) if i90 is not None else None,
        "web_burnout_time_s": t_b, "tail_off_s": t_end - t_b, "end_time_s": t_end,
        "peak_pressure_Pa": float(pcs.max()), "total_impulse_Ns": impulse,
        "mass_balance_error": (expelled + gas_left - m_prop - ambient_Pa * V0 / RT) / m_prop,
        "curve": curve,
    }


__all__ = ["chamber_filling", "free_volume_initial"]
