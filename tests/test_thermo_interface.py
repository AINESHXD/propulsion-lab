"""One property interface (roadmap P2-8): every gas model meets the same identities, and the divisions' property
sources agree with each other where they describe the same gas."""

import math

import pytest

from app.engine_core.constants import cp_air, cp_gas, R_air
from app.engine_core.thermo.interface import ConstantCpGas, GasModel, Nasa7Gas, PistonChargeGas
from app.engine_core.thermo.properties import Mixture, ThermoRangeError, _mass_from_moles, air, products

MODELS = [
    ConstantCpGas(cp_air, R_air, "Level 0 air"),
    ConstantCpGas(cp_gas, R_air, "Level 0 gas"),
    Nasa7Gas(air()),
    Nasa7Gas(products(0.02)),
    PistonChargeGas(0.0),
    PistonChargeGas(0.5),
    PistonChargeGas(1.0),
]
IDS = [m.label for m in MODELS]
TS = (350.0, 800.0, 1500.0, 2400.0)


@pytest.mark.parametrize("g", MODELS, ids=IDS)
def test_is_a_gas_model(g):
    assert isinstance(g, GasModel)


@pytest.mark.parametrize("g", MODELS, ids=IDS)
@pytest.mark.parametrize("T", TS)
def test_identities(g, T):
    """dh/dT = cp, ds0/dT = cp/T, gamma = cp/(cp - R), and h inverts."""
    d = 1e-3 * T
    assert (g.h(T + d) - g.h(T - d)) / (2 * d) == pytest.approx(g.cp(T), rel=1e-6)
    assert (g.s0(T + d) - g.s0(T - d)) / (2 * d) == pytest.approx(g.cp(T) / T, rel=1e-6)
    assert g.gamma(T) == pytest.approx(g.cp(T) / (g.cp(T) - g.R), rel=1e-12)
    assert g.T_from_h(g.h(T)) == pytest.approx(T, rel=1e-9)


@pytest.mark.parametrize("g", MODELS, ids=IDS)
def test_isentropic_conserves_entropy(g):
    T1, p1, p2 = 400.0, 1e5, 2e6
    T2 = g.isentropic_T(T1, p1, p2)
    assert g.s0(T2) - g.R * math.log(p2) == pytest.approx(g.s0(T1) - g.R * math.log(p1), abs=1e-6)


@pytest.mark.parametrize("g", MODELS[2:], ids=IDS[2:])
def test_raises_outside_range_never_clamps(g):
    with pytest.raises(ThermoRangeError):
        g.cp(20.0)
    with pytest.raises(ThermoRangeError):
        g.T_from_h(g.h(1000.0) * 1e3)


# ---- cross-division agreement -----------------------------------------------------------------------------

@pytest.mark.parametrize("T", (300.0, 600.0, 1000.0, 1500.0, 2000.0, 2500.0, 3000.0))
def test_piston_air_agrees_with_nasa7_air(T):
    """PistonLab's air polynomial (fitted to Cantera GRI-Mech 3.0) against the NASA-7 dry air of PropulsionLab
    Level 1: within 0.3 % in cp and 0.01 % in R."""
    p, n = PistonChargeGas(0.0), Nasa7Gas(air())
    assert p.cp(T) == pytest.approx(n.cp(T), rel=3e-3)
    assert p.R == pytest.approx(n.R, rel=1e-4)


@pytest.mark.parametrize("T", (300.0, 1000.0, 2000.0, 3000.0))
def test_piston_products_agree_with_nasa7_at_the_same_composition(T):
    """PistonLab's products are C8H16 burned stoichiometrically in air of 3.762 N2 per O2 (no argon, `piston/fuel.py`).
    Built from the NASA-7 species at that composition they agree within 0.2 % in cp and 0.01 % in R. (Against
    products of the argon-bearing NASA dry air the difference is about 0.7 %: a composition convention, not data.)"""
    nasa = Nasa7Gas(Mixture(_mass_from_moles({"CO2": 8.0, "H2O": 8.0, "N2": 12 * 3.762}), "C8H16 products"))
    p = PistonChargeGas(1.0)
    assert p.cp(T) == pytest.approx(nasa.cp(T), rel=2e-3)
    assert p.R == pytest.approx(nasa.R, rel=1e-4)


def test_level0_air_constant_is_cold_air():
    """Level 0's cp_air (1004) is NASA-7 dry air's cp at 300 K to 0.1 %; by 1000 K the real value is 13 % higher,
    the gap Level 1 exists to close."""
    n = Nasa7Gas(air())
    assert cp_air == pytest.approx(n.cp(300.0), rel=1e-3)
    assert n.cp(1000.0) / cp_air == pytest.approx(1.13, abs=0.01)
