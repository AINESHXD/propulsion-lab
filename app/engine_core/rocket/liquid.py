"""Liquid bipropellant rocket engine performance (ThrustLab).

Thermochemistry comes from the shifting-equilibrium tables (thermo.py). From the gas along the expansion:

* mass flux G = rho*u at each pressure ratio; its maximum is the throat, so c* = Pc / G_throat;
* area ratio from continuity, eps = G_throat / G, which locates the exit for a given nozzle;
* vacuum thrust F_vac = mdot * lambda * u_e + p_e * A_e, and at ambient pressure F = F_vac - p_a * A_e.

Real engines fall short of the ideal by a combustion efficiency on c* (eta_cstar: mixing and incomplete reaction
raise the mass flow a throat passes at a given chamber pressure, so specific impulse falls in proportion, since
Isp = c* * Cf) and a nozzle divergence factor on the jet momentum (lambda: (1 + cos a)/2 for a conical nozzle of half-angle a, about 0.985 for a
contoured bell). A nozzle whose exit pressure drops below about 0.4 of ambient is flagged as separated (Summerfield
criterion); the attached-flow thrust is then not reliable.
"""

from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path

import numpy as np

from app.engine_core.rocket.thermo import Expansion, expansion, reactant, tables
from app.engine_core.types import CycleCalculationError

G0 = 9.80665
P_SEA_LEVEL = 101_325.0
SUMMERFIELD = 0.4
# Typical c* efficiencies by propellant pair (Sutton and Biblarz; Huzel and Huang): hydrogen mixes and burns most
# completely, kerosene least. Used when the caller gives none.
ETA_CSTAR = {"LOX/LH2": 0.99, "LOX/LCH4": 0.98, "LOX/RP1": 0.965, "NTO/MMH": 0.97, "NTO/UDMH": 0.97,
             "N2O/HTPB": 0.92, "N2O/PARAFFIN": 0.92}


def _throat(e: Expansion) -> tuple[float, float]:
    """(ln pressure ratio, mass flux) at the throat, by a parabola through the largest tabulated mass flux."""

    G = e.density * e.velocity
    k = int(np.argmax(G))
    if k == 0 or k == len(G) - 1:
        raise CycleCalculationError("Could not locate the nozzle throat in the expansion table.")
    x = np.log(e.pr[k - 1:k + 2])
    a, b, c = np.polyfit(x, G[k - 1:k + 2], 2)
    xt = -b / (2 * a)
    return float(xt), float(a * xt * xt + b * xt + c)


def _supersonic(e: Expansion, xt: float, Gt: float) -> tuple[np.ndarray, np.ndarray]:
    """ln(pressure ratio) and ln(area ratio) along the supersonic branch, starting at the throat."""

    G = e.density * e.velocity
    x = np.log(e.pr)
    keep = x < xt
    return np.concatenate([[xt], x[keep]]), np.concatenate([[0.0], np.log(Gt / G[keep])])


def _at(e: Expansion, xq: float) -> tuple[float, float, float]:
    """(T, M, dh) at ln pressure ratio xq, interpolated along the table (which runs from high to low pressure)."""

    x = np.log(e.pr)[::-1]
    return tuple(float(np.interp(xq, x, arr[::-1])) for arr in (e.T, e.M, e.dh))  # type: ignore[return-value]


def _density(e: Expansion, xq: float) -> float:
    T, M, _ = _at(e, xq)
    return math.exp(xq) * e.pc_Pa * (M / 1000.0) / (8.314462618 * T)


def area_ratio_for_exit_pressure(pair: str, of: float, pc_Pa: float, pe_Pa: float) -> float:
    """The nozzle area ratio that expands exactly to ``pe_Pa`` (the ideal, fully expanded nozzle)."""

    e = expansion(pair, of, pc_Pa)
    xt, Gt = _throat(e)
    xs, ys = _supersonic(e, xt, Gt)
    xq = math.log(pe_Pa / pc_Pa)
    if not xs[-1] <= xq <= xs[0]:
        raise CycleCalculationError("That exit pressure is outside the tabulated expansion.")
    return float(math.exp(np.interp(xq, xs[::-1], ys[::-1])))



_FR_PATH = Path(__file__).resolve().parent / "data" / "finite_rate.json"


@lru_cache(maxsize=1)
def _finite_rate_table() -> dict:
    return json.loads(_FR_PATH.read_text())


def finite_rate_estimate(pair: str, of: float, pc_Pa: float, area_ratio: float, isp_frozen: float | None,
                         isp_shifting: float) -> dict:
    """Level 2 finite-rate vacuum Isp for a gallery engine, from `scripts/build_finite_rate_nozzle.py`.

    The build integrates the quasi-1D nozzle flow with finite-rate kinetics and stores where the result falls between
    its own frozen and shifting bounds (phi); that position is applied here to this model's bounds, for a 30 and a
    15 degree conical divergence (a contour bracket). Computed for the gallery engines' operating points only (O/F
    within 0.005, chamber pressure and area ratio within 0.5 %): any other point returns `available: False` and the
    reason, not an estimate."""
    from app.engine_core.rocket.gallery import ENGINES

    t = _finite_rate_table()
    for e in ENGINES:
        # matched within the console's slider resolution (log sliders round pc by up to 0.21 % and the area
        # ratio by up to 0.28 %); phi moves far less than that over such a step
        if (e["propellants"] == pair and abs(e["mixture_ratio"] - of) <= 0.005
                and abs(e["chamber_pressure_Pa"] / pc_Pa - 1) <= 0.005 and abs(e["area_ratio"] / area_ratio - 1) <= 0.005
                and e["id"] in t["engines"]):
            if isp_frozen is None:
                break
            r = t["engines"][e["id"]]
            lo, hi = sorted((r["phi_30deg"], r["phi_15deg"]))
            return {"available": True, "engine": e["id"], "phi_range": [lo, hi],
                    "isp_vacuum_s_range": [isp_frozen + lo * (isp_shifting - isp_frozen),
                                           isp_frozen + hi * (isp_shifting - isp_frozen)],
                    "source": t["source"], "assumptions": t["assumptions"]}
    return {"available": False,
            "reason": "The finite-rate expansion is computed offline for the gallery engines' operating points only."}

def liquid_performance(
    pair: str,
    of: float,
    pc_Pa: float,
    area_ratio: float,
    *,
    throat_diameter_m: float | None = None,
    thrust_N: float | None = None,
    thrust_at: str = "vacuum",
    ambient_Pa: float = P_SEA_LEVEL,
    eta_cstar: float | None = None,
    nozzle: str = "bell",
    half_angle_deg: float = 15.0,
    bell_efficiency: float = 0.985,
) -> dict:
    """Size and rate a liquid rocket engine. Give either the throat diameter or a thrust (in vacuum or at sea level)."""

    if area_ratio < 1.5:
        raise CycleCalculationError("Nozzle area ratio must be at least 1.5.")
    if eta_cstar is None:
        eta_cstar = ETA_CSTAR.get(pair, 0.97)
    if not 0.8 <= eta_cstar <= 1.0:
        raise CycleCalculationError("c* efficiency must be between 0.8 and 1.")
    if (throat_diameter_m is None) == (thrust_N is None):
        raise CycleCalculationError("Give either a throat diameter or a thrust, not both.")

    e = expansion(pair, of, pc_Pa)
    xt, Gt = _throat(e)
    xs, ys = _supersonic(e, xt, Gt)
    ye = math.log(area_ratio)
    if ye > ys[-1]:
        raise CycleCalculationError(f"Area ratio {area_ratio:g} is beyond the tabulated expansion (max {math.exp(ys[-1]):.0f}).")
    xe = float(np.interp(ye, ys, xs))
    Te, Me, dhe = _at(e, xe)
    pe = math.exp(xe) * pc_Pa
    ue = math.sqrt(2.0 * dhe)
    rho_e = _density(e, xe)
    # equilibrium sound speed from the isentrope: a^2 = dp/drho across a 2 % pressure step
    d = 0.01
    ae = math.sqrt((math.exp(xe + d) - math.exp(xe - d)) * pc_Pa / (_density(e, xe + d) - _density(e, xe - d)))

    lam = bell_efficiency if nozzle == "bell" else (1.0 + math.cos(math.radians(half_angle_deg))) / 2.0
    cstar_ideal = pc_Pa / Gt
    cstar = eta_cstar * cstar_ideal
    # vacuum thrust coefficient of the ideal flow (divergence loss on the momentum term), times pc*At; the real c*
    # then sets the mass flow, so Isp = c* * Cf carries the combustion loss
    cf_vac = (lam * ue + pe / (rho_e * ue)) * Gt / pc_Pa
    f_vac_per_At = cf_vac * pc_Pa
    if throat_diameter_m is not None:
        At = math.pi * throat_diameter_m ** 2 / 4.0
    else:
        p_ref = 0.0 if thrust_at == "vacuum" else P_SEA_LEVEL
        per = f_vac_per_At - p_ref * area_ratio
        if per <= 0:
            raise CycleCalculationError("This nozzle makes no net thrust at sea level.")
        At = thrust_N / per
    Ae = area_ratio * At
    mdot = pc_Pa * At / cstar
    F_vac = f_vac_per_At * At
    F = lambda pa: F_vac - pa * Ae  # noqa: E731

    # Frozen-chemistry limit at the same nozzle, efficiencies and sizing: the true performance lies between this and
    # the shifting-equilibrium figures above, so both are reported (and, for gallery engines, a finite-rate estimate).
    ef = expansion(pair, of, pc_Pa, frozen=True)
    xtf, Gtf = _throat(ef)
    xsf, ysf = _supersonic(ef, xtf, Gtf)
    if ye > ysf[-1]:
        isp_vac_frozen = None
    else:
        xef = float(np.interp(ye, ysf, xsf))
        _, _, dhf = _at(ef, xef)
        uef = math.sqrt(2.0 * dhf)
        cf_vac_f = (lam * uef + math.exp(xef) * pc_Pa / (_density(ef, xef) * uef)) * Gtf / pc_Pa
        isp_vac_frozen = eta_cstar * (pc_Pa / Gtf) * cf_vac_f / G0

    isp_vac_shift = F_vac / mdot / G0
    finite_rate = finite_rate_estimate(pair, of, pc_Pa, area_ratio, isp_vac_frozen, isp_vac_shift)

    ox, fu = (tables()["pairs"][pair][k] for k in ("ox", "fuel"))
    rho_ox, rho_fu = reactant(ox)["rho"], reactant(fu)["rho"]
    try:
        eps_sl = area_ratio_for_exit_pressure(pair, of, pc_Pa, P_SEA_LEVEL)
    except CycleCalculationError:
        eps_sl = None
    return {
        "propellants": pair,
        "mixture_ratio": of,
        "chamber_pressure_Pa": pc_Pa,
        "chamber_temperature_K": e.T_chamber_K,
        "chamber_molar_mass": e.M_chamber,
        "chamber_gamma": e.gamma_chamber,
        "area_ratio": area_ratio,
        "throat_diameter_m": math.sqrt(4.0 * At / math.pi),
        "exit_diameter_m": math.sqrt(4.0 * Ae / math.pi),
        "throat_pressure_ratio": math.exp(xt),
        "cstar_ideal_m_s": cstar_ideal,
        "cstar_m_s": cstar,
        "exit_pressure_Pa": pe,
        "exit_temperature_K": Te,
        "exit_velocity_m_s": ue,
        "exit_mach": ue / ae,
        "divergence_factor": lam,
        "cstar_efficiency": eta_cstar,
        "mass_flow_kg_s": mdot,
        "oxidiser_flow_kg_s": mdot * of / (1.0 + of),
        "fuel_flow_kg_s": mdot / (1.0 + of),
        "bulk_density_kg_m3": (1.0 + of) / (of / rho_ox + 1.0 / rho_fu),
        "thrust_vacuum_N": F_vac,
        "thrust_sea_level_N": F(P_SEA_LEVEL),
        "thrust_ambient_N": F(ambient_Pa),
        "ambient_pressure_Pa": ambient_Pa,
        "isp_vacuum_s": F_vac / mdot / G0,
        "isp_vacuum_frozen_s": isp_vac_frozen,
        "finite_rate": finite_rate,
        "chemistry_model": "shifting equilibrium (upper limit); frozen-composition figure given as the lower limit",
        "isp_sea_level_s": F(P_SEA_LEVEL) / mdot / G0,
        "isp_ambient_s": F(ambient_Pa) / mdot / G0,
        "cf_vacuum": F_vac / (pc_Pa * At),
        "cf_sea_level": F(P_SEA_LEVEL) / (pc_Pa * At),
        "separated_at_sea_level": pe < SUMMERFIELD * P_SEA_LEVEL,
        "separated_at_ambient": pe < SUMMERFIELD * ambient_Pa,
        "ideal_area_ratio_sea_level": eps_sl,
    }
