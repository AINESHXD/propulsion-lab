"""Build ThrustLab's turbine-drive gas tables by equilibrium (run locally with Cantera; production reads the JSON).

    .venv/Scripts/python scripts/build_turbine_gas.py

For each preburner or gas-generator gas where equilibrium is a defensible model, the mixture ratio that gives a
turbine inlet temperature is found by adiabatic, constant-pressure equilibrium of the stored reactants (the same
reactant set and species as build_rocket_tables.py), over a grid of temperatures. At each point the gas's frozen cp,
gamma and molar mass are stored. Pressure has little effect at these temperatures; the sensitivity between 5 and
40 MPa is recorded in the output.

Where equilibrium is not representative it is not used, and the runtime keeps its representative values, labelled:
* fuel-rich LOX/RP-1: equilibrium collapses the gas to methane and carbon at room temperature, while real gas
  generators run kinetically frozen and sooting;
* fuel-rich MMH and UDMH: equilibrium decomposes the hydrazine past the target temperature with no oxidiser at all;
* fuel-rich LOX/methane: equilibrium keeps most of the methane and methanates the products; how close real
  preburner gas is to that depends on kinetics this model does not have.
Oxygen-rich gas (a few per cent of fuel burnt completely in oxygen) and hydrogen-rich LOX/LH2 gas (hydrogen and
steam) are close to equilibrium and are tabulated.

Writes app/engine_core/rocket/data/turbine_gas.json.
"""

from __future__ import annotations

import json
from pathlib import Path

from build_rocket_tables import PAIRS, REACTANTS, gas

OUT = Path(__file__).resolve().parents[1] / "app" / "engine_core" / "rocket" / "data" / "turbine_gas.json"
P_REF = 20e6
T_GRID = [600.0 + 50.0 * i for i in range(15)]           # 600 to 1300 K
CASES = {("LOX/RP1", "ox"): (5.0, 400.0), ("LOX/LH2", "ox"): (5.0, 400.0), ("LOX/LCH4", "ox"): (5.0, 400.0),
         ("NTO/UDMH", "ox"): (5.0, 400.0), ("LOX/LH2", "fuel"): (0.2, 3.0)}

g = gas()


def adiabatic(ox: dict, fu: dict, of: float, p: float) -> float:
    """Adiabatic equilibrium temperature, by bisection on T with TP equilibrium (robust at low temperature)."""
    wo, wf = of / (1 + of), 1 / (1 + of)
    atoms: dict[str, float] = {}
    for r, w in ((ox, wo), (fu, wf)):
        for el, n in r["atoms"].items():
            atoms[el] = atoms.get(el, 0.0) + w * n / r["M"]
    h = wo * ox["h"] / ox["M"] + wf * fu["h"] / fu["M"]
    lo, hi = 250.0, 4500.0
    for _ in range(70):
        mid = 0.5 * (lo + hi)
        g.TPX = mid, p, atoms
        g.equilibrate("TP")
        lo, hi = (lo, mid) if g.enthalpy_mass > h else (mid, hi)
    g.TPX = 0.5 * (lo + hi), p, atoms
    g.equilibrate("TP")
    return g.T


def of_for(ox: dict, fu: dict, T: float, lo: float, hi: float, p: float) -> float:
    f = lambda of: adiabatic(ox, fu, of, p) - T  # noqa: E731
    flo = f(lo)
    if flo * f(hi) >= 0:
        raise RuntimeError(f"no bracket for {T} K")
    for _ in range(70):
        mid = 0.5 * (lo + hi)
        fm = f(mid)
        lo, flo, hi = (mid, fm, hi) if (fm < 0) == (flo < 0) else (lo, flo, mid)
    return 0.5 * (lo + hi)


def main() -> None:
    out: dict = {"reference_pressure_Pa": P_REF, "T_K": T_GRID, "gases": {},
                 "source": "Cantera 3 equilibrium on nasa_gas.yaml species, reactants as build_rocket_tables.py"}
    for (pair, side), (lo, hi) in CASES.items():
        oxn, fun, _ = PAIRS[pair]
        ox, fu = REACTANTS[oxn], REACTANTS[fun]
        rows = []
        for T in T_GRID:
            of = of_for(ox, fu, T, lo, hi, P_REF)
            adiabatic(ox, fu, of, P_REF)
            rows.append({"of": of, "cp": g.cp_mass, "gamma": g.cp_mass / g.cv_mass, "M": g.mean_molecular_weight})
        # pressure sensitivity of the mixture ratio at the middle temperature
        Tm = T_GRID[len(T_GRID) // 2]
        s = [of_for(ox, fu, Tm, lo, hi, p) for p in (5e6, 40e6)]
        out["gases"][f"{pair}|{side}"] = {"rows": rows, "of_change_5_to_40MPa_percent": 100 * (s[1] / s[0] - 1)}
        print(pair, side, f"of {rows[0]['of']:.3f}..{rows[-1]['of']:.3f}", f"dp sensitivity {100 * (s[1] / s[0] - 1):+.2f}%")
    OUT.write_text(json.dumps(out, indent=1))
    print("wrote", OUT)


if __name__ == "__main__":
    main()
