"""Build ThrustLab's propellant tables with Cantera (run locally; production only reads the result).

    .venv/Scripts/python scripts/build_rocket_tables.py

For each propellant pair, mixture ratio (O/F) and chamber pressure, the chamber is found by constant-enthalpy,
constant-pressure equilibrium from the reactants as stored (cryogens and storables at their liquid enthalpy of
formation), then expanded isentropically in shifting equilibrium through a list of pressure ratios. Each expansion
point keeps the temperature, mean molar mass and enthalpy drop, which is all the runtime solver needs: velocity from
the enthalpy drop, density from the ideal-gas law, and area ratio from continuity. A second, frozen expansion (chamber
composition held fixed) is stored beside it as the other chemistry limit.

Writes app/engine_core/rocket/data/liquid_tables.json.gz.
"""

from __future__ import annotations

import gzip
import json
import math
from pathlib import Path

import cantera as ct

OUT = Path(__file__).resolve().parents[1] / "app" / "engine_core" / "rocket" / "data" / "liquid_tables.json.gz"

# Reactants: element counts per mole, molar mass kg/mol, enthalpy of formation J/mol at storage conditions, density
# kg/m^3 at storage. Values are the NASA CEA reference set (liquid species at their normal boiling point for
# cryogens, 298 K for storables) unless noted.
REACTANTS = {
    "LOX": dict(atoms={"O": 2}, M=0.0319988, h=-12_979.0, rho=1141.0, T=90.17, name="Liquid oxygen"),
    "LH2": dict(atoms={"H": 2}, M=0.0020159, h=-9_012.0, rho=70.8, T=20.27, name="Liquid hydrogen"),
    "LCH4": dict(atoms={"C": 1, "H": 4}, M=0.0160425, h=-89_233.0, rho=422.6, T=111.6, name="Liquid methane"),
    # RP-1 as CEA's surrogate CH1.9423
    "RP1": dict(atoms={"C": 1, "H": 1.9423}, M=0.0139787, h=-24_717.7, rho=810.0, T=298.15, name="RP-1 kerosene"),
    "NTO": dict(atoms={"N": 2, "O": 4}, M=0.0920110, h=-19_564.0, rho=1440.0, T=298.15, name="Nitrogen tetroxide"),
    "MMH": dict(atoms={"C": 1, "H": 6, "N": 2}, M=0.0460717, h=54_200.0, rho=875.0, T=298.15, name="Monomethylhydrazine"),
    "UDMH": dict(atoms={"C": 2, "H": 8, "N": 2}, M=0.0600983, h=48_300.0, rho=791.0, T=298.15, name="UDMH"),
    # Nitrous oxide as stored self-pressurised near room temperature: the gas-phase heat of formation (+82.05 kJ/mol)
    # less a vaporisation enthalpy of about 6 kJ/mol near 293 K (approximate)
    "N2O": dict(atoms={"N": 2, "O": 1}, M=0.0440128, h=76_000.0, rho=745.0, T=293.0, name="Nitrous oxide"),
    # HTPB binder, R-45M-type formula as used in hybrid-motor literature; heat of formation approximate
    "HTPB": dict(atoms={"C": 7.075, "H": 10.65, "O": 0.223, "N": 0.063}, M=0.0985, h=-51_900.0, rho=930.0, T=298.15, name="HTPB"),
    # Paraffin wax as n-dotriacontane C32H66, solid
    "PARAFFIN": dict(atoms={"C": 32, "H": 66}, M=0.450870, h=-968_300.0, rho=900.0, T=298.15, name="Paraffin wax"),
}

PAIRS = {
    "LOX/LH2": ("LOX", "LH2", [3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0]),
    "LOX/RP1": ("LOX", "RP1", [1.6, 1.8, 2.0, 2.2, 2.4, 2.6, 2.8, 3.0, 3.2, 3.4]),
    "LOX/LCH4": ("LOX", "LCH4", [2.2, 2.6, 2.8, 3.0, 3.2, 3.4, 3.6, 3.8, 4.2]),
    "NTO/MMH": ("NTO", "MMH", [1.2, 1.4, 1.6, 1.8, 2.0, 2.2, 2.4, 2.8]),
    "NTO/UDMH": ("NTO", "UDMH", [1.4, 1.6, 1.8, 2.0, 2.2, 2.4, 2.6, 3.0]),
    "N2O/HTPB": ("N2O", "HTPB", [3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0]),
    "N2O/PARAFFIN": ("N2O", "PARAFFIN", [3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0]),
}
PC_MPA = [0.5, 1.0, 2.0, 5.0, 10.0, 20.0, 35.0]
# exit-to-chamber pressure ratios: dense near the throat (about 0.55), then down to area ratios of several hundred
PR = [1.0, 0.9, 0.8, 0.7, 0.65, 0.6, 0.58, 0.56, 0.54, 0.52, 0.5, 0.45, 0.4, 0.3, 0.2, 0.1, 0.05, 0.02, 0.01,
      5e-3, 2e-3, 1e-3, 5e-4, 2e-4, 1e-4, 5e-5, 2e-5, 1e-5]

SPECIES = ["CO", "CO2", "H2O", "H2", "O2", "OH", "H", "O", "N2", "NO", "N", "C", "CH4", "HO2", "H2O2", "HCO", "NO2",
           "N2O", "NH3", "CN", "HCN"]


def gas() -> ct.Solution:
    sp = {s.name: s for s in ct.Species.list_from_file("nasa_gas.yaml")}
    return ct.Solution(thermo="ideal-gas", species=[sp[n] for n in SPECIES])


def chamber_and_expansion(g: ct.Solution, ox: dict, fu: dict, of: float, pc: float) -> dict:
    wo, wf = of / (1 + of), 1 / (1 + of)
    atoms: dict[str, float] = {}
    for r, w in ((ox, wo), (fu, wf)):
        for el, n in r["atoms"].items():
            atoms[el] = atoms.get(el, 0.0) + w * n / r["M"]
    h_reac = wo * ox["h"] / ox["M"] + wf * fu["h"] / fu["M"]  # J/kg
    # start from atoms at a hot guess, settle a composition, then impose the reactant enthalpy
    g.TPX = 3000.0, pc, atoms
    g.equilibrate("TP")
    g.HP = h_reac, pc
    g.equilibrate("HP")
    h0, s0 = g.enthalpy_mass, g.entropy_mass
    Tc, Yc = g.T, g.Y.copy()
    cham = dict(T=round(g.T, 1), M=round(g.mean_molecular_weight, 4), gamma=round(g.cp / g.cv, 4))
    pts = []
    for r in PR:
        if r < 1.0:
            g.SP = s0, pc * r
            g.equilibrate("SP")
        pts.append([round(g.T, 1), round(g.mean_molecular_weight, 4), round(max(0.0, h0 - g.enthalpy_mass))])
    # Frozen limit: chamber composition held fixed through the nozzle (no recombination). Real nozzles lie between
    # this and the shifting-equilibrium expansion above, so the two bracket the chemistry. Molar mass is constant.
    frz = []
    for r in PR:
        g.TPY = Tc, pc, Yc
        if r < 1.0:
            g.SP = s0, pc * r
        frz.append([round(g.T, 1), round(max(0.0, h0 - g.enthalpy_mass))])
    return dict(chamber=cham, exp=pts, frz=frz)


def main() -> None:
    g = gas()
    out = {"pc_MPa": PC_MPA, "pr": PR, "reactants": {}, "pairs": {}}
    for k, r in REACTANTS.items():
        out["reactants"][k] = {kk: r[kk] for kk in ("name", "M", "h", "rho", "T")}
    for pair, (o, f, ofs) in PAIRS.items():
        ox, fu = REACTANTS[o], REACTANTS[f]
        grid = [[chamber_and_expansion(g, ox, fu, of, pc * 1e6) for pc in PC_MPA] for of in ofs]
        out["pairs"][pair] = {"ox": o, "fuel": f, "of": ofs, "grid": grid}
        best = max(((of, c["chamber"]["T"]) for of, row in zip(ofs, grid) for c in row[4:5]), key=lambda x: x[1])
        print(f"{pair:14} {len(ofs)} O/F x {len(PC_MPA)} Pc   peak Tc {best[1]:.0f} K at O/F {best[0]} (10 MPa)")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(OUT, "wt", encoding="utf-8") as fh:
        json.dump(out, fh, separators=(",", ":"))
    print(f"{OUT}  {OUT.stat().st_size // 1024} KB")
    assert math.isfinite(out["pairs"]["LOX/LH2"]["grid"][0][0]["chamber"]["T"])


if __name__ == "__main__":
    main()
