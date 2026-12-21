"""Build PistonLab's burned-gas dissociation table by equilibrium (run locally with Cantera; production reads JSON).

    .venv/Scripts/python scripts/build_piston_dissociation.py

PistonLab's charge is a mass blend of air (O2 + 3.762 N2, `piston/fuel.py`) and the stoichiometric products of its
gasoline (C8H16 + 12 O2 -> 8 CO2 + 8 H2O, carrying 12 x 3.762 N2), frozen. For a products mass share c, this script
puts that frozen mixture at (T, p) in Cantera (GRI-Mech 3.0, whose species cover the C/H/O/N equilibrium products:
CO, H2, OH, H, O, NO, ...), equilibrates it at fixed T and p, and stores the differences

    du = u_equilibrium - u_frozen        dR = R_equilibrium - R_frozen       (J/kg, J/(kg K))

Only differences are stored, so PistonLab keeps its own sensible-energy datum and Wiebe heat release: du is the
energy the dissociation absorbs at that state. Below T_MIN (900 K) the differences are under 0.02 % of the sensible u and are taken as zero
(checked here). Writes app/engine_core/piston/data/dissociation.json.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import cantera as ct

OUT = Path(__file__).resolve().parents[1] / "app" / "engine_core" / "piston" / "data" / "dissociation.json"
N2_PER_O2 = 3.762
C_GRID = [0.0, 0.2, 0.4, 0.6, 0.7, 0.8, 0.85, 0.9, 0.93, 0.95, 0.97, 0.98, 0.99, 1.0]
T_GRID = [900.0 + 50.0 * i for i in range(53)]               # 900 to 3500 K
P_GRID = [1e5 * 10 ** (k / 8) for k in range(-3, 22)]        # 0.42 to 562 bar, 8 per decade
T_MIN = T_GRID[0]

g = ct.Solution("gri30.yaml")


def frozen_Y(c: float) -> dict[str, float]:
    prod = {"CO2": 8.0, "H2O": 8.0, "N2": 12 * N2_PER_O2}
    air = {"O2": 1.0, "N2": N2_PER_O2}
    mw = {k: g.molecular_weights[g.species_index(k)] for k in ("CO2", "H2O", "N2", "O2")}
    mp = sum(n * mw[k] for k, n in prod.items())
    ma = sum(n * mw[k] for k, n in air.items())
    Y: dict[str, float] = {}
    for k, n in prod.items():
        Y[k] = Y.get(k, 0.0) + c * n * mw[k] / mp
    for k, n in air.items():
        Y[k] = Y.get(k, 0.0) + (1 - c) * n * mw[k] / ma
    return Y


def point(c: float, T: float, p: float) -> tuple[float, float, float]:
    g.TPY = T, p, frozen_Y(c)
    u0, R0 = g.int_energy_mass, ct.gas_constant / g.mean_molecular_weight
    g.equilibrate("TP")
    return g.int_energy_mass - u0, ct.gas_constant / g.mean_molecular_weight - R0, u0


def main() -> None:
    du, dR = [], []
    worst_low = 0.0
    for c in C_GRID:
        du.append([[point(c, T, p)[0] for p in P_GRID] for T in T_GRID])
        dR.append([[point(c, T, p)[1] for p in P_GRID] for T in T_GRID])
        for p in P_GRID:
            d, _, _ = point(c, T_MIN, p)
            g.TPY = T_MIN, p, frozen_Y(c)
            g.TPY = 298.15, p, frozen_Y(c)
            u298 = g.int_energy_mass
            g.TPY = T_MIN, p, frozen_Y(c)
            worst_low = max(worst_low, abs(d) / (g.int_energy_mass - u298))
    assert worst_low < 2e-4, f"dissociation at {T_MIN} K is {worst_low:.2e} of sensible u; lower T_MIN"
    OUT.write_text(json.dumps({
        "source": f"Cantera {ct.__version__}, GRI-Mech 3.0 (gri30.yaml), TP equilibrium minus frozen composition",
        "composition": "c kg of C8H16 stoichiometric products + (1 - c) kg of air, O2 + 3.762 N2",
        "c": C_GRID, "T_K": T_GRID, "p_Pa": P_GRID, "du_J_kg": du, "dR_J_kgK": dR,
        "below_T_min_max_share_of_sensible_u": worst_low,
    }))
    print(f"wrote {OUT.name}; largest du {max(max(max(r) for r in t) for t in du) / 1e3:.0f} kJ/kg; "
          f"share at {T_MIN:.0f} K {worst_low:.1e}; log10 p step {math.log10(P_GRID[1] / P_GRID[0]):.3f}")


if __name__ == "__main__":
    main()
