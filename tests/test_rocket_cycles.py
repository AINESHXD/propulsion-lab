"""ThrustLab engine cycles: the turbopump power balance, what each cycle costs, and where each one runs out."""

from __future__ import annotations

import pytest

from app.engine_core.rocket.cycles import CYCLES, engine_cycle, liquid_engine
from app.engine_core.rocket.liquid import liquid_performance
from app.engine_core.types import CycleCalculationError


def _cycle(pair, of, pc, eps, cycle, **opts):
    return liquid_engine(pair, of, pc, eps, cycle, throat_diameter_m=0.3, cycle_options=opts)


@pytest.mark.parametrize("cycle,pair,of,pc", [
    ("gas_generator", "LOX/RP1", 2.36, 9.7e6), ("staged_fuel_rich", "LOX/LH2", 6.0, 20e6),
    ("staged_ox_rich", "LOX/RP1", 2.7, 25e6), ("full_flow", "LOX/LCH4", 3.6, 30e6), ("expander", "LOX/LH2", 5.9, 4.4e6)])
def test_turbines_deliver_exactly_what_the_pumps_take(cycle, pair, of, pc) -> None:
    c = _cycle(pair, of, pc, 30, cycle)["cycle"]
    assert sum(t["power_W"] for t in c["turbines"]) == pytest.approx(c["pump_power_ox_W"] + c["pump_power_fuel_W"], rel=1e-6)


def test_gas_generator_dumps_a_few_percent_and_costs_isp() -> None:
    r = _cycle("LOX/RP1", 2.36, 9.7e6, 16, "gas_generator")
    c, ch = r["cycle"], r["chamber"]
    assert 0.015 < c["gas_generator_fraction"] < 0.06
    assert c["dump_isp_s"] < 0.5 * ch["isp_vacuum_s"]
    assert c["engine_isp_vacuum_s"] < ch["isp_vacuum_s"]
    assert c["engine_mixture_ratio"] < ch["mixture_ratio"]  # the generator burns fuel-rich


@pytest.mark.parametrize("cycle", ["staged_fuel_rich", "full_flow", "expander"])
def test_closed_cycles_waste_nothing(cycle) -> None:
    pair, of, pc = {"staged_fuel_rich": ("LOX/LH2", 6.0, 20e6), "full_flow": ("LOX/LCH4", 3.6, 30e6), "expander": ("LOX/LH2", 5.9, 4.4e6)}[cycle]
    r = _cycle(pair, of, pc, 40, cycle)
    assert r["cycle"]["engine_isp_vacuum_s"] == pytest.approx(r["chamber"]["isp_vacuum_s"])
    assert r["cycle"]["engine_mass_flow_kg_s"] == pytest.approx(r["chamber"]["mass_flow_kg_s"])


def test_rs25_turbopumps_are_about_70_megawatts() -> None:
    # RS-25's two high-pressure turbopumps deliver about 70 MW together (about 71,000 hp fuel side, 23,000 hp oxygen)
    c = liquid_engine("LOX/LH2", 6.03, 20.64e6, 69, "staged_fuel_rich", throat_diameter_m=0.2616)["cycle"]
    assert 55e6 < c["turbines"][0]["power_W"] < 85e6
    assert 35e6 < c["pump_discharge_fuel_Pa"] < 48e6  # published about 41 MPa


def test_oxygen_rich_staging_pushes_the_oxygen_pump_hardest() -> None:
    c = _cycle("LOX/RP1", 2.72, 26.7e6, 36.4, "staged_ox_rich")["cycle"]
    assert c["pump_discharge_ox_Pa"] > 1.5 * c["pump_discharge_fuel_Pa"]
    assert 50e6 < c["pump_discharge_ox_Pa"] < 90e6  # RD-180: about 60 MPa


def test_full_flow_has_two_turbines_one_per_propellant() -> None:
    c = _cycle("LOX/LCH4", 3.6, 30e6, 34, "full_flow")["cycle"]
    assert [t["drives"] for t in c["turbines"]] == ["fuel pump", "oxidiser pump"]
    assert all(1.05 < t["pressure_ratio"] < 3.0 for t in c["turbines"])


def test_expander_runs_out_of_power_at_high_chamber_pressure() -> None:
    assert _cycle("LOX/LH2", 5.88, 4.4e6, 100, "expander")["cycle"]["turbines"][0]["pressure_ratio"] < 1.5
    with pytest.raises(CycleCalculationError, match="expander cycle cannot reach"):
        _cycle("LOX/LH2", 5.88, 15e6, 100, "expander")


def test_higher_chamber_pressure_needs_a_bigger_turbine_pressure_ratio() -> None:
    prs = [_cycle("LOX/LH2", 6.0, pc, 50, "staged_fuel_rich")["cycle"]["turbines"][0]["pressure_ratio"] for pc in (8e6, 14e6, 20e6)]
    assert prs == sorted(prs)


def test_pressure_fed_needs_tanks_above_chamber_pressure() -> None:
    c = _cycle("NTO/MMH", 1.65, 1.0e6, 150, "pressure_fed")["cycle"]
    assert c["tank_pressure_fuel_Pa"] > c["tank_pressure_ox_Pa"] > 1.0e6
    assert "warning" not in c
    assert "warning" in _cycle("NTO/MMH", 1.65, 5.0e6, 150, "pressure_fed")["cycle"]


def test_unknown_cycle_and_missing_gas_data_raise() -> None:
    perf = liquid_performance("LOX/LH2", 6.0, 10e6, 50, throat_diameter_m=0.2)
    with pytest.raises(CycleCalculationError, match="Unknown cycle"):
        engine_cycle(perf, "nuclear")
    hybrid = liquid_performance("N2O/HTPB", 6.0, 3e6, 8, throat_diameter_m=0.05)
    with pytest.raises(CycleCalculationError, match="turbine gas data"):
        engine_cycle(hybrid, "gas_generator")
    assert set(CYCLES) == {"pressure_fed", "gas_generator", "staged_fuel_rich", "staged_ox_rich", "full_flow", "expander"}
