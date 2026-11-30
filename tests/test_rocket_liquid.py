"""ThrustLab liquid rocket engine solver: propellant tables, nozzle physics, and published engines.

Validation figures are the engines' published vacuum and sea-level specific impulse. Staged-combustion and expander
engines are held to 3 %. Gas-generator engines (Merlin 1D, F-1, Vulcain 2) dump turbine exhaust overboard at low
Isp, which this solver does not model yet (THRUSTLAB_PLAN.md, phase 2), so they read a few per cent high and are held
to 6 % until the cycle model lands.
"""

from __future__ import annotations

import math

import pytest

from app.engine_core.rocket.liquid import area_ratio_for_exit_pressure, liquid_performance
from app.engine_core.rocket.thermo import expansion, pairs, tables
from app.engine_core.types import CycleCalculationError

# name, propellants, O/F, chamber pressure Pa, area ratio, published Isp vacuum s, sea level s, tolerance, cycle
ENGINES = [
    ("RS-25", "LOX/LH2", 6.03, 20.64e6, 69.0, 452.3, 366.0, 0.03, "staged combustion"),
    ("RD-180", "LOX/RP1", 2.72, 26.7e6, 36.4, 338.0, 311.0, 0.03, "staged combustion"),
    ("Raptor 2", "LOX/LCH4", 3.6, 30.0e6, 34.0, 347.0, 327.0, 0.03, "full-flow staged combustion"),
    ("RL10B-2", "LOX/LH2", 5.88, 4.41e6, 285.0, 465.5, None, 0.03, "expander"),
    ("Merlin 1D", "LOX/RP1", 2.36, 9.7e6, 16.0, 311.0, 282.0, 0.06, "gas generator"),
    ("F-1", "LOX/RP1", 2.27, 6.77e6, 16.0, 304.0, 263.0, 0.06, "gas generator"),
    ("Vulcain 2", "LOX/LH2", 6.1, 11.5e6, 58.5, 431.0, 318.0, 0.06, "gas generator"),
]


def test_tables_cover_every_pair_and_grid() -> None:
    t = tables()
    assert set(pairs()) == {"LOX/LH2", "LOX/RP1", "LOX/LCH4", "NTO/MMH", "NTO/UDMH", "N2O/HTPB", "N2O/PARAFFIN"}
    for pair, p in t["pairs"].items():
        assert len(p["grid"]) == len(p["of"])
        for row in p["grid"]:
            assert len(row) == len(t["pc_MPa"])
            for case in row:
                assert len(case["exp"]) == len(t["pr"])
                assert 1500 < case["chamber"]["T"] < 4200, pair  # very fuel-rich hybrid points run cool


def test_hydrogen_flame_peaks_near_stoichiometric() -> None:
    # stoichiometric LOX/LH2 is O/F 7.94; dissociation keeps the peak close to it, and engines run fuel-rich
    t = tables()["pairs"]["LOX/LH2"]
    temps = [row[4]["chamber"]["T"] for row in t["grid"]]  # 10 MPa column
    assert t["of"][temps.index(max(temps))] >= 7.0
    assert temps == sorted(temps)


def test_characteristic_velocity_matches_textbook_hydrogen() -> None:
    # CEA gives about 2330 m/s for LOX/LH2 at O/F 6 and 20 MPa
    r = liquid_performance("LOX/LH2", 6.0, 20e6, 69, throat_diameter_m=0.26, eta_cstar=1.0)
    assert 2280 < r["cstar_ideal_m_s"] < 2380
    assert 0.53 < r["throat_pressure_ratio"] < 0.6


def test_bigger_nozzle_more_vacuum_isp_but_sea_level_peaks_at_ideal_expansion() -> None:
    vac = [liquid_performance("LOX/RP1", 2.5, 10e6, eps, throat_diameter_m=0.3)["isp_vacuum_s"] for eps in (5, 10, 20, 40, 80)]
    assert vac == sorted(vac)
    eps_sl = area_ratio_for_exit_pressure("LOX/RP1", 2.5, 10e6, 101_325.0)
    assert 9 < eps_sl < 16
    sl = lambda eps: liquid_performance("LOX/RP1", 2.5, 10e6, eps, throat_diameter_m=0.3)["isp_sea_level_s"]  # noqa: E731
    assert sl(eps_sl) > sl(eps_sl * 0.5) and sl(eps_sl) > sl(eps_sl * 2.0)


def test_exit_pressure_matches_the_nozzle_at_ideal_expansion() -> None:
    eps = area_ratio_for_exit_pressure("LOX/LCH4", 3.4, 15e6, 101_325.0)
    r = liquid_performance("LOX/LCH4", 3.4, 15e6, eps, throat_diameter_m=0.2)
    assert r["exit_pressure_Pa"] == pytest.approx(101_325.0, rel=0.01)
    assert r["exit_mach"] > 2.5


def test_thrust_target_sizes_the_throat_consistently() -> None:
    r = liquid_performance("LOX/RP1", 2.36, 9.7e6, 16, thrust_N=845e3, thrust_at="sea_level")
    assert r["thrust_sea_level_N"] == pytest.approx(845e3, rel=1e-6)
    again = liquid_performance("LOX/RP1", 2.36, 9.7e6, 16, throat_diameter_m=r["throat_diameter_m"])
    assert again["thrust_sea_level_N"] == pytest.approx(845e3, rel=1e-6)
    assert r["mass_flow_kg_s"] == pytest.approx(r["oxidiser_flow_kg_s"] + r["fuel_flow_kg_s"])
    assert r["exit_diameter_m"] == pytest.approx(r["throat_diameter_m"] * math.sqrt(16))


def test_vacuum_nozzle_separates_at_sea_level() -> None:
    r = liquid_performance("LOX/LH2", 5.88, 4.41e6, 285, throat_diameter_m=0.15, ambient_Pa=0.0)
    assert r["separated_at_sea_level"] and not r["separated_at_ambient"]
    assert r["isp_sea_level_s"] < r["isp_vacuum_s"] == pytest.approx(r["isp_ambient_s"])


def test_combustion_efficiency_scales_isp() -> None:
    a = liquid_performance("NTO/MMH", 1.65, 1e6, 100, throat_diameter_m=0.05, eta_cstar=1.0)
    b = liquid_performance("NTO/MMH", 1.65, 1e6, 100, throat_diameter_m=0.05, eta_cstar=0.95)
    assert b["isp_vacuum_s"] == pytest.approx(0.95 * a["isp_vacuum_s"], rel=1e-9)
    assert b["mass_flow_kg_s"] == pytest.approx(a["mass_flow_kg_s"] / 0.95, rel=1e-9)


@pytest.mark.parametrize("name,pair,of,pc,eps,isp_vac,isp_sl,tol,cycle", ENGINES, ids=[e[0] for e in ENGINES])
def test_published_engines(name, pair, of, pc, eps, isp_vac, isp_sl, tol, cycle) -> None:
    r = liquid_performance(pair, of, pc, eps, throat_diameter_m=0.3)
    assert r["isp_vacuum_s"] == pytest.approx(isp_vac, rel=tol), (name, cycle, r["isp_vacuum_s"])
    if isp_sl:
        assert r["isp_sea_level_s"] == pytest.approx(isp_sl, rel=tol), (name, cycle, r["isp_sea_level_s"])


def test_bad_inputs_raise_clear_errors() -> None:
    with pytest.raises(CycleCalculationError, match="mixture ratio"):
        expansion("LOX/LH2", 12.0, 10e6)
    with pytest.raises(CycleCalculationError, match="either"):
        liquid_performance("LOX/LH2", 6.0, 10e6, 50, throat_diameter_m=0.2, thrust_N=1e6)
    with pytest.raises(CycleCalculationError, match="Unknown propellant"):
        expansion("LOX/UNOBTAINIUM", 2.0, 10e6)
