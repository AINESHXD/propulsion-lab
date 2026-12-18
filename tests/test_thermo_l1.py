"""Level 1 property library and cycle: verification against Cantera and against the Level 0 limit."""

import math

import pytest

from app.engine_core.thermo import properties as tp
from app.engine_core.thermo.cycle_l1 import compare_levels, simulate_turbojet_l1
from app.engine_core.types import CycleCalculationError, TurbojetCycleInputs

try:
    import cantera as ct
except ImportError:          # production image has no Cantera; the verification tests are then skipped
    ct = None
needs_ct = pytest.mark.skipif(ct is None, reason="Cantera not installed")


def _ct_gas():
    names = ["N2", "O2", "Ar", "CO2", "H2O"]
    sp = [s for s in ct.Species.list_from_file("nasa_gas.yaml") if s.name in names]
    return ct.Solution(thermo="ideal-gas", species=sp)


# --- property layer ---------------------------------------------------------------------------------

@needs_ct
@pytest.mark.parametrize("T", [200.0, 300.0, 750.0, 1000.0, 1000.001, 1800.0, 3000.0])
def test_air_cp_and_h_match_cantera(T):
    gas = _ct_gas()
    gas.TPX = T, 1e5, tp.DRY_AIR_X
    a = tp.air()
    assert a.cp(T) == pytest.approx(gas.cp_mass, rel=1e-9)
    assert a.h(T) == pytest.approx(gas.enthalpy_mass, abs=1e-4 * abs(gas.enthalpy_mass) + 1e-3)


@needs_ct
def test_products_entropy_differences_match_cantera():
    """Absolute entropy differs by R ln(101325/1e5) (Cantera's 1 atm default vs the data's 1 bar); differences agree."""
    gas = _ct_gas()
    p = tp.products(0.025)
    gas.TPY = 900.0, 3e5, p.Y
    s1 = gas.entropy_mass
    gas.TPY = 1600.0, 2.5e6, p.Y
    s2 = gas.entropy_mass
    assert p.s(1600.0, 2.5e6) - p.s(900.0, 3e5) == pytest.approx(s2 - s1, rel=1e-9)
    assert p.s(900.0, 3e5) - s1 == pytest.approx(-p.R * math.log(101325.0 / 1e5), rel=1e-6)


def test_dry_air_gas_constant_and_stoichiometry():
    a = tp.air()
    assert a.molar_mass == pytest.approx(28.965, abs=0.002)
    assert a.R == pytest.approx(287.05, abs=0.05)
    # C12H23 in air: (12 + 23/4) mol O2 per mol fuel
    assert tp.stoichiometric_far() == pytest.approx(0.0682, abs=0.0003)


def test_surrogate_lhv_is_in_kerosene_band():
    # gaseous C12H23 surrogate; liquid Jet-A is about 43 MJ/kg, vapour slightly higher
    assert 42.5e6 < tp.lower_heating_value() < 44.5e6


def test_inversions_round_trip():
    p = tp.products(0.02)
    for T in (250.0, 999.9, 1000.1, 2200.0):
        assert p.T_from_h(p.h(T)) == pytest.approx(T, rel=1e-10)
        assert p.T_from_s0(p.s0(T)) == pytest.approx(T, rel=1e-10)
    T2 = p.isentropic_T(1500.0, 2e6, 2e5)
    assert p.s(T2, 2e5) == pytest.approx(p.s(1500.0, 2e6), abs=1e-7)


def test_out_of_range_temperature_raises():
    with pytest.raises(tp.ThermoRangeError):
        tp.air().cp(7000.0)


def test_rich_mixture_is_refused_not_clamped():
    with pytest.raises(ValueError):
        tp.products(0.08)


# --- cycle ------------------------------------------------------------------------------------------

def test_l1_conserves_mass_energy_elements_and_shaft_power():
    r = simulate_turbojet_l1(TurbojetCycleInputs())
    assert r["valid"] is True
    for k, v in r["residuals"].items():
        assert v < 1e-9, k


@needs_ct
def test_l1_compressor_and_turbine_exit_match_cantera_isentropes():
    """Independent route: Cantera SP/HP state setting on the same species data."""
    inp = TurbojetCycleInputs(altitude_m=0.0, mach=0.0, compressor_pressure_ratio=25.0,
                              turbine_inlet_temperature_K=1600.0)
    r = simulate_turbojet_l1(inp)
    st = {s["station"]: s for s in r["stations"]}
    gas = _ct_gas()
    gas.TPX = st[2]["stagnation_temperature_K"], st[2]["stagnation_pressure_Pa"], tp.DRY_AIR_X
    h2, s2 = gas.enthalpy_mass, gas.entropy_mass
    gas.SP = s2, st[3]["stagnation_pressure_Pa"]
    h3 = h2 + (gas.enthalpy_mass - h2) / inp.compressor_efficiency
    gas.HP = h3, st[3]["stagnation_pressure_Pa"]
    assert st[3]["stagnation_temperature_K"] == pytest.approx(gas.T, rel=1e-7)

    f = r["fuel_air_ratio"]
    gas.TPY = 1600.0, st[4]["stagnation_pressure_Pa"], tp.products(f).Y
    h4, s4 = gas.enthalpy_mass, gas.entropy_mass
    dh = (h3 - h2) / ((1 + f) * inp.mechanical_efficiency)
    gas.HP = h4 - dh / inp.turbine_efficiency, 1e5
    T5s = gas.T
    gas.TP = T5s, 1e5
    # pressure on the isentrope through state 4 at T5s: s(T5s, p5) = s4
    p5 = 1e5 * math.exp((gas.entropy_mass - s4) / (ct.gas_constant / gas.mean_molecular_weight))
    assert st[5]["stagnation_pressure_Pa"] == pytest.approx(p5, rel=1e-7)


@needs_ct
def test_l1_combustor_balance_matches_cantera_enthalpies():
    inp = TurbojetCycleInputs()
    r = simulate_turbojet_l1(inp)
    st = {s["station"]: s for s in r["stations"]}
    f = r["fuel_air_ratio"]
    gas = _ct_gas()

    def h(T, Y):
        gas.TPY = T, 1e5, Y
        return gas.enthalpy_mass

    air_Y, prod_Y = tp.air().Y, tp.products(f).Y
    lhs = (1 + f) * (h(st[4]["stagnation_temperature_K"], prod_Y) - h(298.15, prod_Y))
    rhs = h(st[3]["stagnation_temperature_K"], air_Y) - h(298.15, air_Y) \
        + inp.combustor_efficiency * f * inp.fuel_heating_value_J_kg
    assert lhs == pytest.approx(rhs, rel=1e-9)


def test_l1_approaches_level0_when_temperatures_are_low():
    """At a small temperature rise both models use nearly the same cp, so the cycles must agree closely."""
    inp = TurbojetCycleInputs(altitude_m=0.0, mach=0.0, compressor_pressure_ratio=2.0,
                              turbine_inlet_temperature_K=700.0, nozzle_efficiency=1.0)
    c = compare_levels(inp)
    t3 = c["station_temperatures"]["3"]
    assert t3["level1_K"] == pytest.approx(t3["level0_K"], rel=0.005)


def test_l1_shows_the_expected_direction_of_the_property_effect():
    c = compare_levels(TurbojetCycleInputs(altitude_m=0.0, mach=0.0, compressor_pressure_ratio=30.0,
                                           turbine_inlet_temperature_K=1700.0))
    t = c["station_temperatures"]
    assert t["3"]["level1_K"] < t["3"]["level0_K"]      # cp of air rises with T: less temperature rise
    assert t["5"]["level1_K"] > t["5"]["level0_K"]      # cp of hot products > 1150 J/kg K: less drop


def test_l1_refuses_features_it_does_not_model():
    with pytest.raises(CycleCalculationError, match="afterburner"):
        simulate_turbojet_l1(TurbojetCycleInputs(afterburner_exit_temperature_K=2000.0))
    with pytest.raises(CycleCalculationError, match="equilibrium combustion"):
        simulate_turbojet_l1(TurbojetCycleInputs(use_equilibrium_combustion=True))


def test_l1_reports_unreachable_tt4_instead_of_clamping():
    with pytest.raises(CycleCalculationError, match="stoichiometric"):
        simulate_turbojet_l1(TurbojetCycleInputs(turbine_inlet_temperature_K=2700.0))


def test_l1_result_carries_diagnostics():
    d = simulate_turbojet_l1(TurbojetCycleInputs())["diagnostics"]
    assert d["solver_version"].startswith("L1-")
    assert "TM-4513" in d["property_source"]
    assert d["wall_time_s"] < 1.0


# --- API ------------------------------------------------------------------------------------------

def test_fidelity_compare_endpoint():
    from fastapi import HTTPException

    from app.main import simulate_turbojet_fidelity_compare
    from app.schemas import TurbojetInput

    body = simulate_turbojet_fidelity_compare(TurbojetInput())
    assert body["level1"]["valid"] is True
    assert "TSFC_kg_per_kN_hr" in body["differences"]
    with pytest.raises(HTTPException) as e:
        simulate_turbojet_fidelity_compare(TurbojetInput(afterburner_exit_temperature_K=2000))
    assert e.value.status_code == 400
