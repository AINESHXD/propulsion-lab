"""Finite-rate nozzle expansion for ThrustLab's gallery engines (roadmap P2-5); run locally with Cantera.

    .venv/Scripts/python scripts/build_finite_rate_nozzle.py

Real nozzle chemistry lies between frozen flow (the chamber composition held fixed) and shifting equilibrium (infinitely
fast recombination). Instead of a correlation for where the flow freezes, this integrates the quasi-1D steady flow with
finite-rate chemistry (GRI-Mech 3.0 reactions among the product species, with NASA thermo; they cover H, O, OH, CO, H2 recombination
and the NO system) from just past the throat to the exit:

    rho u A = mdot     rho u du = -dp     cp dT + sum h_k dY_k + u du = 0     dY_k/dx = w_k W_k / (rho u)
    =>  du (p/u)(M_f^2 - 1) = p dA/A + p sum(h_k dY_k)/(cp T) + p dW/W

Assumptions, stated in the output: chamber and flow up to an area ratio of START_EPS past the throat in shifting
equilibrium (high density and temperature; the start point's effect is reported); a conical divergence of the given
half-angle from the throat (two angles are run, 15 and 30 degrees, as a geometry sensitivity: real bells turn faster
than a 15 degree cone near the throat and slower than 30 further out); throat size from the engine's published thrust
and vacuum Isp; one-dimensional, adiabatic, inviscid.

Frozen, shifting and finite-rate are all computed here with the same species data, and what is stored is the
finite-rate result's position between the two bounds, phi = (Isp_fr - Isp_frozen)/(Isp_shift - Isp_frozen), which the
runtime applies to its own bounds. Checks run here (asserted): the result lies between the bounds;
rates multiplied by 30 move it towards shifting; rates multiplied by 1e-6 reproduce flow frozen at the start state to
0.1 %. The start point's effect is recorded (start at 1.3 instead of 1.1). Writes app/engine_core/rocket/data/finite_rate.json.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import cantera as ct
import numpy as np
from scipy.integrate import solve_ivp

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_rocket_tables import REACTANTS, SPECIES  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.engine_core.rocket.gallery import ENGINES  # noqa: E402

OUT = ROOT / "app" / "engine_core" / "rocket" / "data" / "finite_rate.json"
START_EPS = 1.10
ANGLES = (15.0, 30.0)
G0 = 9.80665

def gas() -> ct.Solution:
    """The rocket tables' 21 product species with their NASA thermo (valid to 6000 K; GRI-Mech 3.0's own fits stop
    at 3000 K, below rocket chamber temperatures), and the GRI-Mech 3.0 reactions among those species. Third-body
    efficiencies of species not in the set are dropped, which is exact: their concentration is zero."""
    nasa = {s.name: s for s in ct.Species.list_from_file("nasa_gas.yaml")}
    gri = ct.Solution("gri30.yaml")
    names = [n for n in SPECIES if n in nasa and n in gri.species_names]
    rx = []
    for r in gri.reactions():
        if all(k in names for k in list(r.reactants) + list(r.products)):
            tb = getattr(r, "third_body", None)
            if tb is not None and tb.efficiencies:
                tb.efficiencies = {k: v for k, v in tb.efficiencies.items() if k in names}
            rx.append(r)
    return ct.Solution(thermo="ideal-gas", kinetics="gas", species=[nasa[n] for n in names], reactions=rx)


g = gas()
W = g.molecular_weights


def chamber(pair: str, of: float, pc: float):
    o, f = pair.split("/")
    ox, fu = REACTANTS[o], REACTANTS[f]
    wo, wf = of / (1 + of), 1 / (1 + of)
    atoms: dict[str, float] = {}
    for r, w in ((ox, wo), (fu, wf)):
        for el, n in r["atoms"].items():
            atoms[el] = atoms.get(el, 0.0) + w * n / r["M"]
    h = wo * ox["h"] / ox["M"] + wf * fu["h"] / fu["M"]
    # an element-consistent starting composition; equilibrium then finds the species
    X = {}
    if "C" in atoms:
        X["CO"] = atoms["C"]
    X["H2"] = atoms.get("H", 0.0) / 2
    rest_O = atoms.get("O", 0.0) - atoms.get("C", 0.0)
    if rest_O >= 0:
        X["O2"] = rest_O / 2
    else:
        X["CO"] = X.get("CO", 0) + rest_O        # not expected for these pairs
    if "N" in atoms:
        X["N2"] = atoms["N"] / 2
    g.TPX = 3000.0, pc, X
    g.equilibrate("TP")
    g.HP = h, pc
    g.equilibrate("HP")
    return g.enthalpy_mass, g.entropy_mass, g.Y.copy(), g.T


def expansion_curve(h0, s0, Y0, pc, frozen: bool, n=400):
    """Isentropic expansion on a pressure grid: arrays of p, mass flux G = rho u, and vacuum specific impulse
    I = u + p/(rho u) (per unit mass flow, m/s)."""
    ps = pc * np.geomspace(0.999, 1e-5, n)
    G, I, states = [], [], []
    for p in ps:
        g.SPY = s0, p, Y0
        if not frozen:
            g.equilibrate("SP")
        u = math.sqrt(max(2 * (h0 - g.enthalpy_mass), 1e-9))
        G.append(g.density * u)
        I.append(u + p / (g.density * u))
        states.append((g.T, g.Y.copy(), u))
    return ps, np.array(G), np.array(I), states


def at_area_ratio(G, I, eps):
    """Supersonic branch: the point where Gmax/G = eps (interpolated)."""
    k = int(np.argmax(G))
    ar = G[k] / G[k:]
    return float(np.interp(eps, ar, I[k:])), k


def frozen_from_start(h0, s0, Y0, pc, eps_exit, start_eps=START_EPS, n=400):
    """Exact zero-rate limit of the march: composition frozen at the start state, isentropic to the exit area."""
    ps, G, I, states = expansion_curve(h0, s0, Y0, pc, frozen=False)
    k = int(np.argmax(G))
    j = k + int(np.searchsorted(G[k] / G[k:], start_eps))
    Yj = states[j][1]
    Gf, If = [], []
    for p in ps[j] * np.geomspace(1.0, 1e-5 * pc / ps[j], n):
        g.SPY = s0, p, Yj
        u = math.sqrt(max(2 * (h0 - g.enthalpy_mass), 1e-9))
        Gf.append(g.density * u)
        If.append(u + p / (g.density * u))
    return float(np.interp(eps_exit, G[k] / np.array(Gf), np.array(If)))


def march(h0, s0, Y0, pc, eps_exit, mdot, half_angle_deg, rate_multiplier=1.0, start_eps=START_EPS):
    ps, G, I, states = expansion_curve(h0, s0, Y0, pc, frozen=False)
    k = int(np.argmax(G))
    At = mdot / G[k]
    rt = math.sqrt(At / math.pi)
    ar = G[k] / G[k:]
    j = k + int(np.searchsorted(ar, start_eps))
    T, Y, u = states[j]
    eps0 = G[k] / G[j]
    tan = math.tan(math.radians(half_angle_deg))
    x0 = rt * (math.sqrt(eps0) - 1) / tan
    x1 = rt * (math.sqrt(eps_exit) - 1) / tan
    g.set_multiplier(rate_multiplier)
    nsp = g.n_species

    def area(x):
        r = rt + x * tan
        return math.pi * r * r, 2 * math.pi * r * tan

    def rhs(x, y):
        u, T = y[0], y[1]
        Yk = np.clip(y[2:], 0, None)
        A, dA = area(x)
        rho = mdot / (u * A)
        g.TDY = T, rho, Yk
        p = g.P
        wdot = g.net_production_rates * W
        dY = wdot / (rho * u)
        cp = g.cp_mass
        hk = g.partial_molar_enthalpies / W
        Wm = g.mean_molecular_weight
        dW_W = -Wm * np.sum(dY / W)
        sh = float(np.dot(hk, dY))
        coef = rho * u - p / u - p * u / (cp * T)
        du = (p * dA / A + p * sh / (cp * T) + p * dW_W) / coef
        dT = -(sh + u * du) / cp
        return np.concatenate([[du, dT], dY])

    sol = solve_ivp(rhs, (x0, x1), np.concatenate([[u, T], Y]), method="BDF", rtol=1e-7,
                    atol=np.concatenate([[1e-6, 1e-6], np.full(nsp, 1e-14)]))
    g.set_multiplier(1.0)
    if sol.status != 0:
        raise RuntimeError(f"finite-rate march failed: {sol.message}")
    u, T = sol.y[0, -1], sol.y[1, -1]
    A, _ = area(x1)
    rho = mdot / (u * A)
    g.TDY = T, rho, np.clip(sol.y[2:, -1], 0, None)
    return u + g.P / (rho * u), eps0, rt


def main() -> None:
    out = {"source": f"Cantera {ct.__version__}: GRI-Mech 3.0 reactions among the rocket tables' 21 product species "
                     f"({g.n_reactions} reactions), NASA thermo (nasa_gas.yaml) for those species",
           "assumptions": ["equilibrium (shifting) flow up to the start area ratio past the throat",
                           "conical divergence from the throat; 15 and 30 degree half-angles bracket the contour",
                           "throat sized from the published thrust and vacuum Isp",
                           "1D, adiabatic, inviscid",
                           "GRI-Mech 3.0 rate constants used above the temperatures they were fitted for"],
           "start_area_ratio": START_EPS, "half_angles_deg": list(ANGLES), "engines": {}}
    for e in ENGINES:
        pair, of, pc, eps = e["propellants"], e["mixture_ratio"], e["chamber_pressure_Pa"], e["area_ratio"]
        h0, s0, Y0, Tc = chamber(pair, of, pc)
        _, Gs, Is, _ = expansion_curve(h0, s0, Y0, pc, frozen=False)
        _, Gf, If, _ = expansion_curve(h0, s0, Y0, pc, frozen=True)
        I_shift, _ = at_area_ratio(Gs, Is, eps)
        I_frz, _ = at_area_ratio(Gf, If, eps)
        isp = e["published_isp_vacuum_s"] if e["thrust_at"] == "vacuum" else e["published_isp_sea_level_s"]
        mdot = e["thrust_N"] / (isp * G0)
        res = {"Tc_K": round(Tc, 1), "isp_vac_shifting_s": I_shift / G0, "isp_vac_frozen_s": I_frz / G0}
        for ang in ANGLES:
            I_fr, eps0, rt = march(h0, s0, Y0, pc, eps, mdot, ang)
            res[f"isp_vac_finite_rate_{ang:g}deg_s"] = I_fr / G0
            res[f"phi_{ang:g}deg"] = (I_fr - I_frz) / (I_shift - I_frz)
        res["throat_radius_m"] = rt
        # checks, on the 15 degree contour
        fast, _, _ = march(h0, s0, Y0, pc, eps, mdot, 15.0, rate_multiplier=30.0)
        slow, _, _ = march(h0, s0, Y0, pc, eps, mdot, 15.0, rate_multiplier=1e-6)
        late, _, _ = march(h0, s0, Y0, pc, eps, mdot, 15.0, start_eps=1.3)
        I_fs = frozen_from_start(h0, s0, Y0, pc, eps)
        res["check_fast_rates_x30_phi"] = (fast - I_frz) / (I_shift - I_frz)
        res["check_slow_rates_isp_s"] = slow / G0
        res["frozen_from_start_isp_s"] = I_fs / G0
        res["check_start_1p3_phi"] = (late - I_frz) / (I_shift - I_frz)
        assert abs(slow / I_fs - 1) < 1e-3, (e["id"], slow / G0, I_fs / G0)
        assert I_frz < I_fr <= I_shift * (1 + 1e-4) and res["check_fast_rates_x30_phi"] >= res["phi_15deg"] - 1e-3
        out["engines"][e["id"]] = res
        print(f"{e['id']:9s} {pair:9s} frozen {res['isp_vac_frozen_s']:.1f} shifting {res['isp_vac_shifting_s']:.1f} "
              f"FR15 {res['isp_vac_finite_rate_15deg_s']:.1f} (phi {res['phi_15deg']:.3f}) "
              f"FR30 phi {res['phi_30deg']:.3f} | x30 {res['check_fast_rates_x30_phi']:.3f} slow "
              f"{res['check_slow_rates_isp_s']:.2f}/{res['frozen_from_start_isp_s']:.2f} start1.3 "
              f"{res['check_start_1p3_phi']:.3f}", flush=True)
    OUT.write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
