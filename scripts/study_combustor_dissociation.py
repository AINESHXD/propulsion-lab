"""PHYSICS_GAPS gap 4: how much does dissociation change the gas-turbine combustor's fuel-air ratio?

For each combustor exit temperature Tt4, the fuel-air ratio that reaches it from air at Tt3 with fuel entering at
298.15 K (eta_b = 1) is found three ways:

* Level 1 (`components_l1.solve_far`): frozen complete-combustion products on the NASA-7 polynomials;
* Cantera, frozen: the same complete-combustion products, enthalpy balance on Cantera's NASA thermo
  (a consistency check: it should match Level 1 closely);
* Cantera, equilibrium: adiabatic HP equilibrium of the reactants over the NASA species set that holds C, H, O, N,
  Ar species, twice: with NO formation allowed, and with nitrogen inert (N2 the only N-bearing species).

The nitrogen-inert difference from the frozen result is the dissociation effect Level 1 leaves out; the other
adds equilibrium NO, an upper bound a real combustor does not reach. Output:
`docs/platform/data/combustor_dissociation.json`. Run: PYTHONPATH=. python scripts/study_combustor_dissociation.py
"""

from __future__ import annotations

import json
import warnings
from pathlib import Path

import cantera as ct
from scipy.optimize import brentq

from app.engine_core.thermo import components_l1 as C
from app.engine_core.thermo import properties as tp

warnings.filterwarnings("ignore")
OUT = Path(__file__).resolve().parents[1] / "docs" / "platform" / "data" / "combustor_dissociation.json"

ELEMENTS = {"C", "H", "O", "N", "Ar"}
_all = ct.Species.list_from_file("nasa_gas.yaml")
SPECIES = [s for s in _all if set(s.composition) <= ELEMENTS and not s.name.endswith(("(L)", "(cr)", "(s)"))
           and s.name != "Jet-A(g)" and s.thermo.max_temp >= 3000 and sum(s.composition.values()) <= 6]
GAS = ct.Solution(thermo="ideal-gas", species=SPECIES)
# nitrogen inert: N2 the only N-bearing species, so the result is dissociation alone (no equilibrium NO, which a real
# combustor does not reach: NO formation is kinetically limited)
GAS_N2 = ct.Solution(thermo="ideal-gas", species=[s for s in SPECIES if "N" not in s.composition or s.name == "N2"])
FUEL = ct.Solution(thermo="ideal-gas", species=[s for s in _all if s.name == "Jet-A(g)"])
AIR_X = {"N2": tp.DRY_AIR_X["N2"], "O2": tp.DRY_AIR_X["O2"], "CO2": tp.DRY_AIR_X["CO2"], "Ar": tp.DRY_AIR_X["Ar"]}


def _h_reactants(Tt3: float, p: float, f: float) -> tuple[float, dict]:
    """Mixture enthalpy (J/kg) and elemental mass composition of 1 kg air at Tt3 plus f kg fuel at 298.15 K."""
    GAS.TPX = Tt3, p, AIR_X
    ha, Ya = GAS.enthalpy_mass, dict(zip(GAS.species_names, GAS.Y))
    FUEL.TP = 298.15, p
    hf = FUEL.enthalpy_mass
    return (ha + f * hf) / (1 + f), Ya


def _T_equilibrium(Tt3: float, p: float, f: float, gas=None) -> float:
    h, _ = _h_reactants(Tt3, p, f)
    x, y, _mf = tp._fuel_cx_hy()
    a = tp.air()
    nf = f / tp.species_db()[tp.FUEL].molar_mass
    moles = {k: v / a.molar_mass for k, v in a.X.items()}
    moles["O2"] -= (x + y / 4) * nf                 # complete products, then let them equilibrate (same elements)
    moles["CO2"] = moles.get("CO2", 0.0) + x * nf
    moles["H2O"] = y / 2 * nf
    gas = gas or GAS
    gas.TPX = 1500.0, p, moles
    gas.HP = h, p
    gas.equilibrate("HP")
    return gas.T


def _T_frozen(Tt3: float, p: float, f: float) -> float:
    h, _ = _h_reactants(Tt3, p, f)
    x, y, _mf = tp._fuel_cx_hy()
    a = tp.air()
    nf = f / tp.species_db()[tp.FUEL].molar_mass
    moles = {k: v / a.molar_mass for k, v in a.X.items()}
    moles["O2"] -= (x + y / 4) * nf
    moles["CO2"] = moles.get("CO2", 0.0) + x * nf
    moles["H2O"] = y / 2 * nf
    GAS.TPX = 1500.0, p, moles
    GAS.HP = h, p
    return GAS.T


def main() -> None:
    a = tp.air()
    lhv = tp.lower_heating_value()
    f_max = tp.stoichiometric_far() * (1 - 1e-6)
    rows = []
    for Tt3, p_bar in [(800.0, 30.0), (900.0, 45.0), (700.0, 10.0)]:
        p = p_bar * 1e5
        for Tt4 in [1400.0, 1600.0, 1800.0, 2000.0, 2100.0, 2200.0, 2300.0]:
            try:
                f_l1, _ = C.solve_far(a, Tt3, Tt4, 1.0, lhv)
            except Exception as exc:  # noqa: BLE001
                rows.append({"Tt3_K": Tt3, "p_bar": p_bar, "Tt4_K": Tt4, "level1": None, "note": str(exc)})
                continue
            f_fr = brentq(lambda f: _T_frozen(Tt3, p, f) - Tt4, 1e-5, f_max, xtol=1e-12)
            try:
                f_eq = brentq(lambda f: _T_equilibrium(Tt3, p, f) - Tt4, 1e-5, f_max, xtol=1e-12)
            except ValueError:
                f_eq = None
            f_eq_n2 = brentq(lambda f: _T_equilibrium(Tt3, p, f, GAS_N2) - Tt4, 1e-5, f_max, xtol=1e-12)
            rows.append({"Tt3_K": Tt3, "p_bar": p_bar, "Tt4_K": Tt4, "far_level1": f_l1, "far_cantera_frozen": f_fr,
                         "far_equilibrium": f_eq,
                         "frozen_check_percent": 100 * (f_fr / f_l1 - 1),
                         "far_equilibrium_inert_n2": f_eq_n2,
                         "dissociation_percent": 100 * (f_eq_n2 / f_fr - 1),
                         "dissociation_and_equilibrium_no_percent": None if f_eq is None else 100 * (f_eq / f_fr - 1)})
            r = rows[-1]
            print(f"Tt3 {Tt3:.0f} p {p_bar:4.0f} bar Tt4 {Tt4:.0f}: L1 {f_l1:.5f} frozen {f_fr:.5f} "
                  f"({r['frozen_check_percent']:+.3f} %) eq {f_eq if f_eq is None else round(f_eq, 5)} "
                  f"(with NO {'n/a' if f_eq is None else format(r['dissociation_and_equilibrium_no_percent'], '+.2f')} %, "
                  f"N2 inert {r['dissociation_percent']:+.2f} %)", flush=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "source": f"Cantera {ct.__version__}, NASA thermo (nasa_gas.yaml): {GAS.n_species} gas species of C, H, O, N, "
                  "Ar valid to at least 3000 K; Jet-A(g) as the fuel at 298.15 K; eta_b = 1",
        "question": "Fuel-air ratio to reach Tt4 with equilibrium products, against frozen complete-combustion products",
        "rows": rows}, indent=1))


if __name__ == "__main__":
    main()
