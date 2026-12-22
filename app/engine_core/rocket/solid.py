"""Solid rocket motor ballistics: grain burn-back, chamber pressure, thrust curve.

The propellant burns normal to every exposed surface at Saint-Robert's (Vieille's) law r = r_ref (Pc / p_ref)^n.
At each instant the chamber pressure is the one at which the gas the grain generates equals the gas the throat
passes (quasi-steady; the chamber's own gas storage is neglected, so the start and tail-off are instantaneous):

    rho_p r(Pc) A_b = Pc A_t / c*      ->      Pc = (rho_p r_ref p_ref^-n c* A_b / A_t)^(1 / (1 - n))

The march steps through the web burned, not through time: every surface has receded by the same web w, so the
burning area A_b(w) is pure geometry, and dt = dw / r. The grain is a stack of segments, each a BATES grain (a
cylinder with a round core, its ends burning unless inhibited), a tube (core only), an end-burner, or a star (an
n-pointed port whose burn-back is exact: the burned port at web w is everything within w of the initial port, from
a distance transform, and the burning perimeter is the rate that area grows).

Thrust is F = Cf Pc A_t with the ideal thrust coefficient for the propellant's (two-phase) ratio of specific heats,
the nozzle's area ratio and the ambient pressure, times a nozzle efficiency (divergence and two-phase losses).

Propellant parameters are published figures (sources in PROPELLANTS); aluminised propellants are not computed from
equilibrium chemistry because their condensed alumina needs species the liquid tables do not carry.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

G0 = 9.80665
PSI = 6894.757
INCH = 0.0254


@dataclass(frozen=True)
class SolidPropellant:
    id: str
    name: str
    density: float          # kg/m^3, as cast
    r_ref: float            # burn rate at p_ref, m/s
    p_ref: float            # Pa
    n: float                # pressure exponent
    cstar: float            # theoretical characteristic velocity, m/s
    gamma: float            # ratio of specific heats for the expansion (two-phase effective where condensed)
    T_c: float              # chamber temperature, K
    molar_mass: float       # kg/kmol (gas plus condensed, per mole of products)
    eta_cstar: float        # delivered over theoretical c*
    eta_cf: float           # nozzle efficiency on Cf beyond divergence (two-phase lag, boundary layer)
    source: str


PROPELLANTS: dict[str, SolidPropellant] = {
    "PBAN": SolidPropellant(
        "PBAN", "PBAN / AP / aluminium (TP-H1148, Shuttle SRB)", 1772.0, 0.368 * INCH, 625 * PSI, 0.35,
        1600.0, 1.17, 3420.0, 29.4, 0.975, 0.985,
        "Burn rate 0.368 in/s at 625 psia, n 0.35, density 0.064 lb/in^3 (Thiokol RSRM data); c*, gamma and Tc "
        "representative of 16 % aluminised PBAN (delivered c* about 1,560 m/s)."),
    "APCP": SolidPropellant(
        "APCP", "AP / HTPB / aluminium (hobby APCP)", 1720.0, 0.30 * INCH, 1000 * PSI, 0.35,
        1520.0, 1.20, 3150.0, 26.0, 0.95, 0.94,
        "Representative composite AP/HTPB with a little aluminium: about 0.3 in/s at 1,000 psi, n 0.35."),
    "KNSU": SolidPropellant(
        "KNSU", "Potassium nitrate / sucrose 65/35 (KNSU)", 1841.0, 8.26e-3, 1.0e6, 0.319,
        909.0, 1.044, 1720.0, 42.0, 0.92, 0.92,
        "Richard Nakka's measured burn rate r = 8.26 P^0.319 mm/s (P in MPa), density 1.841 g/cc as cast; c* 909 m/s, "
        "two-phase gamma 1.044, Tc 1,720 K (Nakka, Solid Rocket Motor Theory)."),
}


def mach_from_area_ratio(eps: float, g: float) -> float:
    """Supersonic Mach number at an area ratio."""

    if eps <= 1.0:
        return 1.0
    ar = lambda M: (1 / M) * ((2 / (g + 1)) * (1 + 0.5 * (g - 1) * M * M)) ** ((g + 1) / (2 * (g - 1)))  # noqa: E731
    lo, hi = 1.0, 60.0
    for _ in range(80):
        mid = 0.5 * (lo + hi)
        if ar(mid) > eps:
            hi = mid
        else:
            lo = mid
    return 0.5 * (lo + hi)


def thrust_coefficient(g: float, eps: float, pc: float, pa: float) -> tuple[float, float]:
    """Ideal Cf (momentum plus pressure thrust) and the exit-to-chamber pressure ratio."""

    M = mach_from_area_ratio(eps, g)
    pr = (1 + 0.5 * (g - 1) * M * M) ** (-g / (g - 1))
    mom = math.sqrt(2 * g * g / (g - 1) * (2 / (g + 1)) ** ((g + 1) / (g - 1)) * (1 - pr ** ((g - 1) / g)))
    return mom + (pr - pa / pc) * eps, pr


# ------------------------------------------------------------------ grain geometry


@dataclass
class Segment:
    kind: str                     # "bates" | "tube" | "endburner" | "star"
    outer_diameter: float         # m (propellant outer, i.e. case inner)
    length: float                 # m
    core_diameter: float = 0.0    # m (bates, tube)
    inhibit_ends: bool = False    # bates: ends burn unless inhibited; tube: always inhibited
    points: int = 6               # star
    star_outer: float = 0.0       # m, radius to the star tips
    star_inner: float = 0.0       # m, radius to the valleys between them
    _table: tuple | None = field(default=None, repr=False)

    def web(self) -> float:
        R = self.outer_diameter / 2
        if self.kind == "endburner":
            return self.length
        if self.kind == "star":
            return R - self.star_inner
        rc = self.core_diameter / 2
        w = R - rc
        if self.kind == "bates" and not self.inhibit_ends:
            w = min(w, self.length / 2)
        return w

    def volume(self) -> float:
        R = self.outer_diameter / 2
        if self.kind == "endburner":
            return math.pi * R * R * self.length
        if self.kind == "star":
            return (math.pi * R * R - self._star()[1][0]) * self.length
        return math.pi * (R * R - (self.core_diameter / 2) ** 2) * self.length

    # star: the port area as a function of web, from a distance transform of the initial port
    def _star(self):
        if self._table is None:
            from scipy.ndimage import distance_transform_edt

            R = self.outer_diameter / 2
            N = 501
            h = 2 * R / (N - 1)
            xs = np.linspace(-R, R, N)
            X, Y = np.meshgrid(xs, xs)
            r = np.hypot(X, Y)
            th = np.arctan2(Y, X)
            # a star: the boundary radius swings linearly between valley and tip with angle
            k = self.points
            phase = np.abs(((th * k / (2 * np.pi)) % 1.0) - 0.5) * 2.0      # 1 at a tip, 0 in a valley
            rb = self.star_inner + (self.star_outer - self.star_inner) * phase
            port = r <= rb
            d = distance_transform_edt(~port) * h
            inside = r <= R
            # web samples at least 1.5 cells apart, so each step's area change spans whole cells
            ns = int(max(20, min(200, self.web() / (1.5 * h))))
            ws = np.linspace(0.0, self.web(), ns)
            area = np.array([np.count_nonzero((d <= w) & inside) * h * h for w in ws])
            per = np.gradient(area, ws)
            per = np.convolve(np.pad(per, 1, mode="edge"), np.ones(3) / 3, mode="valid")   # light smoothing
            self._table = (ws, area, per)
        return self._table

    def port_area(self, w: float) -> float:
        """Flow area of the port after a web w has burned (0 for an end-burner, which has no port)."""

        R = self.outer_diameter / 2
        if self.kind == "endburner":
            return 0.0
        if self.kind == "star":
            ws, area, _ = self._star()
            return float(np.interp(min(w, self.web()), ws, area))
        rc = min(self.core_diameter / 2 + w, R)
        return math.pi * rc * rc

    def burning_area(self, w: float) -> float:
        """Burning surface after a web w has burned (0 once the segment has burned out)."""

        R = self.outer_diameter / 2
        if w >= self.web() - 1e-12:
            return 0.0
        if self.kind == "endburner":
            return math.pi * R * R
        ends = not self.inhibit_ends and self.kind != "tube"
        L = self.length - (2 * w if ends else 0.0)
        if L <= 0:
            return 0.0
        if self.kind == "star":
            ws, area, pers = self._star()
            Ap = float(np.interp(w, ws, area))
            per = float(np.interp(w, ws, pers))
            return per * L + (2 * (math.pi * R * R - Ap) if ends else 0.0)
        rc = self.core_diameter / 2 + w
        return 2 * math.pi * rc * L + (2 * math.pi * (R * R - rc * rc) if ends else 0.0)


# ------------------------------------------------------------------ the motor


def solid_motor(
    propellant: str,
    segments: list[Segment],
    throat_diameter_m: float,
    area_ratio: float,
    *,
    ambient_Pa: float = 101_325.0,
    half_angle_deg: float = 15.0,
    divergence: float | None = None,
    steps: int = 300,
) -> dict:
    """March a motor's burn from ignition to burnout; return the curves and the summary figures."""

    P = PROPELLANTS[propellant]
    At = math.pi * throat_diameter_m ** 2 / 4
    cstar = P.cstar * P.eta_cstar
    # a conical nozzle loses (1 - cos a) / 2 of its axial momentum; a contoured (bell) nozzle gives its own factor
    lam = divergence if divergence is not None else 0.5 * (1 + math.cos(math.radians(half_angle_deg)))
    separated_steps = 0
    wmax = max(s.web() for s in segments)
    K = P.density * P.r_ref * P.p_ref ** (-P.n) * cstar / At
    t = 0.0
    I = 0.0
    curve = []
    prev = None
    m_total = P.density * sum(s.volume() for s in segments)
    m_burned = 0.0
    for i in range(steps + 1):
        w = wmax * i / steps
        Ab = sum(s.burning_area(w) for s in segments)
        if Ab <= 0:
            if prev is not None:
                # the last surface burns at its area right up to burnout, then the thrust stops
                dt = (w - prev["web_m"]) / prev["burn_rate_m_s"]
                t += dt
                I += prev["thrust_N"] * dt
                m_burned += prev["mass_flow_kg_s"] * dt
                curve.append({**prev, "time_s": t, "web_m": w})
                curve.append({**prev, "time_s": t, "web_m": w, "chamber_pressure_Pa": 0.0, "thrust_N": 0.0, "thrust_vacuum_N": 0.0,
                              "mass_flow_kg_s": 0.0, "burning_area_m2": 0.0, "kn": 0.0, "burn_rate_m_s": 0.0})
            break
        pc = (K * Ab) ** (1.0 / (1.0 - P.n))
        r = P.r_ref * (pc / P.p_ref) ** P.n
        cf, pr = thrust_coefficient(P.gamma, area_ratio, pc, ambient_Pa)
        cf_vac, _ = thrust_coefficient(P.gamma, area_ratio, pc, 0.0)
        eff = lam * P.eta_cf
        F_raw = eff * cf * pc * At
        if pr * pc < 0.4 * ambient_Pa:
            separated_steps += 1
        F = max(0.0, F_raw)
        mdot = P.density * r * Ab
        if prev is not None:
            dt = (w - prev["web_m"]) / (0.5 * (r + prev["burn_rate_m_s"]))
            t += dt
            I += 0.5 * (F + prev["thrust_N"]) * dt
            m_burned += 0.5 * (mdot + prev["mass_flow_kg_s"]) * dt
        pt = {"time_s": t, "web_m": w, "chamber_pressure_Pa": pc, "burn_rate_m_s": r, "burning_area_m2": Ab,
              "kn": Ab / At, "thrust_N": F, "thrust_vacuum_N": eff * cf_vac * pc * At, "mass_flow_kg_s": mdot,
              "exit_pressure_Pa": pr * pc}
        curve.append(pt)
        prev = pt
    if not curve:
        raise ValueError("The grain has no burning surface.")
    burn = curve[-1]["time_s"]
    F_vac_I = sum(0.5 * (a["thrust_vacuum_N"] + b["thrust_vacuum_N"]) * (b["time_s"] - a["time_s"]) for a, b in zip(curve, curve[1:]))
    # Share of the vacuum impulse delivered while the nozzle is separated (Summerfield). Tail-off
    # separation carries a few per cent; separation through the main burn carries most of it.
    sep_I = sum(0.5 * (a["thrust_vacuum_N"] + b["thrust_vacuum_N"]) * (b["time_s"] - a["time_s"])
                for a, b in zip(curve, curve[1:]) if b["exit_pressure_Pa"] < 0.4 * ambient_Pa)
    separated_impulse_fraction = sep_I / F_vac_I if F_vac_I > 0 else 0.0
    peak_p = max(p["chamber_pressure_Pa"] for p in curve)
    return {
        "propellant": P.id, "propellant_name": P.name, "burn_time_s": burn, "total_impulse_Ns": I,
        "total_impulse_vacuum_Ns": F_vac_I, "average_thrust_N": I / burn if burn > 0 else 0.0,
        "peak_thrust_N": max(p["thrust_N"] for p in curve), "peak_pressure_Pa": peak_p,
        "average_pressure_Pa": sum(0.5 * (a["chamber_pressure_Pa"] + b["chamber_pressure_Pa"]) * (b["time_s"] - a["time_s"]) for a, b in zip(curve, curve[1:])) / burn if burn > 0 else peak_p,
        "propellant_mass_kg": m_total, "isp_s": I / (m_total * G0), "isp_vacuum_s": F_vac_I / (m_total * G0),
        "kn_initial": curve[0]["kn"], "kn_max": max(p["kn"] for p in curve),
        "throat_diameter_m": throat_diameter_m, "area_ratio": area_ratio, "exit_diameter_m": throat_diameter_m * math.sqrt(area_ratio),
        "cstar_m_s": cstar, "gamma": P.gamma, "chamber_temperature_K": P.T_c, "web_m": wmax,
        "exit_mach": mach_from_area_ratio(area_ratio, P.gamma),
        "impulse_class": impulse_class(I), "curve": curve,
        "separated_steps": separated_steps,
        "separated_impulse_fraction": separated_impulse_fraction,
    }


# Core mass flux design criteria for mass-flux-based erosive burning, Rogers, "The Solid Rocket Motor - Part 6:
# Erosive Burning Design Criteria for High Power and Experimental/Amateur Solid Rocket Motors", High Power Rocketry,
# January 2005 (read 2026-12-21, REFERENCES_READ.md). From the data of a representative composite propellant; lb/s-in^2.
# Non-erosive: 1.0 at 400-600 psia, 1.75 at 800 psia, 2.0 at 1400 psia. Maximum recommended erosivity (about a 20 %
# burn-rate increase): 2.0 at 400 psia, 2.5 at 600 psia, 3.0 at 800 psia and above. The author proposes that 1.0 is
# likely non-erosive for all solid propellants at all chamber pressures.
LB_S_IN2 = 0.45359237 / INCH ** 2       # 1 lb/(s in^2) in kg/(s m^2)
_ROGERS_NON_EROSIVE = ((0.0, 1.0), (800.0, 1.75), (1400.0, 2.0))       # (from this pressure in psia, limit)
_ROGERS_MAX = ((0.0, 2.0), (600.0, 2.5), (800.0, 3.0))


def _step(table: tuple, psia: float) -> float:
    """The criterion of the highest stated pressure at or below psia (no interpolation between the stated points;
    below 400 psia the 400 psia figure, outside the stated range)."""
    return [v for p0, v in table if psia >= p0][-1]


def erosive_burning_check(curve: list[dict], segments: list[Segment]) -> dict:
    """Core mass flux at the aft end of the port through the burn, against Rogers' (2005) design criteria.

    The aft end is the last segment in the list (segments are listed forward to aft); all the gas the grain makes
    passes through its port. This is a check, not a model: the burn rate itself carries no erosive augmentation."""
    aft = segments[-1]
    if aft.kind == "endburner":
        return {"applicable": False, "reason": "The aft segment is an end-burner, with no port for the core flow."}
    worst, worst_ratio = None, -1.0
    for q in curve:
        Ap = aft.port_area(q["web_m"])
        if Ap <= 0.0 or q["mass_flow_kg_s"] <= 0.0:
            continue
        G = q["mass_flow_kg_s"] / Ap / LB_S_IN2
        psia = q["chamber_pressure_Pa"] / PSI
        ratio = G / _step(_ROGERS_NON_EROSIVE, psia)
        if ratio > worst_ratio:
            worst_ratio = ratio
            worst = {"time_s": q["time_s"], "core_mass_flux_lb_s_in2": G, "core_mass_flux_kg_s_m2": G * LB_S_IN2,
                     "chamber_pressure_psia": psia, "non_erosive_limit_lb_s_in2": _step(_ROGERS_NON_EROSIVE, psia),
                     "max_recommended_lb_s_in2": _step(_ROGERS_MAX, psia)}
    if worst is None:
        return {"applicable": False, "reason": "No port flow during the burn."}
    G, lim, mx = worst["core_mass_flux_lb_s_in2"], worst["non_erosive_limit_lb_s_in2"], worst["max_recommended_lb_s_in2"]
    verdict = "non-erosive" if G <= lim else ("erosive, within the maximum recommended" if G <= mx else
                                             "beyond the maximum recommended erosivity")
    return {"applicable": True, "verdict": verdict, "worst": worst,
            "burn_rate_augmented": False,
            "source": "Rogers, The Solid Rocket Motor - Part 6: Erosive Burning Design Criteria, High Power Rocketry, "
                      "January 2005 (criteria from a representative composite propellant)"}


def impulse_class(I: float) -> str:
    """The hobby motor letter: A is up to 2.5 N s, each letter doubles."""

    if I <= 0:
        return "-"
    k = max(0, math.ceil(math.log2(I / 2.5)))
    return chr(ord("A") + k) if k < 15 else "beyond O"
