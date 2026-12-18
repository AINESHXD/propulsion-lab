"""ThrustLab turbine-drive gas from equilibrium where it applies (roadmap P2-4)."""

import pytest

from app.engine_core.rocket.cycles import _equilibrium_tables, _gas
from app.engine_core.types import CycleCalculationError


def test_equilibrium_gas_follows_the_temperature():
    cool, hot = _gas("LOX/LH2", "ox", 700.0), _gas("LOX/LH2", "ox", 1100.0)
    assert cool["source"].startswith("equilibrium")
    assert hot["of"] < cool["of"]          # more fuel burnt in the oxygen for a hotter gas


def test_fuel_rich_kerosene_stays_representative_and_says_so():
    g = _gas("LOX/RP1", "fuel", 1100.0)
    assert g["T"] == 1100.0 and g["of"] == 0.33
    assert "representative" in g["source"]


def test_outside_the_table_is_refused_not_clamped():
    with pytest.raises(CycleCalculationError, match="outside the equilibrium turbine-gas table"):
        _gas("LOX/LCH4", "ox", 1350.0)


def test_table_reproduces_cantera_equilibrium():
    """Independent route: equilibrate at the tabulated mixture ratio with Cantera's own HP solver (from a hot
    start) and check the temperature and gas properties come back."""
    ct = pytest.importorskip("cantera")
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
    from build_rocket_tables import PAIRS, REACTANTS, gas

    tab = _equilibrium_tables()
    g = gas()
    for key in ("LOX/LH2|ox", "LOX/LH2|fuel", "LOX/RP1|ox"):
        pair, _side = key.split("|")
        ox, fu = REACTANTS[PAIRS[pair][0]], REACTANTS[PAIRS[pair][1]]
        T_tab, row = tab["T_K"][6], tab["gases"][key]["rows"][6]
        of = row["of"]
        wo, wf = of / (1 + of), 1 / (1 + of)
        atoms = {}
        for r, w in ((ox, wo), (fu, wf)):
            for el, n in r["atoms"].items():
                atoms[el] = atoms.get(el, 0.0) + w * n / r["M"]
        h = wo * ox["h"] / ox["M"] + wf * fu["h"] / fu["M"]
        g.TPX = 1500.0, tab["reference_pressure_Pa"], atoms
        g.equilibrate("TP")
        g.HP = h, tab["reference_pressure_Pa"]
        g.equilibrate("HP")
        assert g.T == pytest.approx(T_tab, abs=1.0)
        assert g.cp_mass == pytest.approx(row["cp"], rel=2e-3)
