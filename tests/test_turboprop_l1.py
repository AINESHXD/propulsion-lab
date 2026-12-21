"""Level 1 turboprop (PHYSICS_GAPS gap 5), and the Level 0 power-turbine work fix."""

import pytest
from fastapi import HTTPException

from app.engine_core.constants import cp_gas
from app.engine_core.thermo.turboprop_l1 import compare_turboprop_levels, simulate_turboprop_l1
from app.engine_core.turboprop import TurbopropCycleInputs as T
from app.engine_core.turboprop import simulate_turboprop_cycle
from app.engine_core.types import CycleCalculationError
from app.main import simulate_turboprop_fidelity_compare
from app.schemas import TurbopropInput

CASES = [{}, {"mach": 0.0, "altitude_m": 0.0}, {"turbine_inlet_temperature_K": 1450.0, "compressor_pressure_ratio": 14.0},
         {"bleed_fraction_hpc_exit": 0.03, "cooling_fraction_hpt_inlet": 0.08}]


@pytest.mark.parametrize("kw", CASES)
def test_conservation_closes_and_levels_agree(kw):
    r = compare_turboprop_levels(T(**kw))
    l1 = r["level1"]
    assert l1["valid"] and all(v < 1e-9 for v in l1["residuals"].values())
    assert abs(r["differences"]["shaft_power_kW"]["delta_percent"]) < 10
    assert abs(r["differences"]["fuel_air_ratio"]["delta_percent"]) < 15


def test_level0_power_turbine_work_counts_efficiency_once():
    """The actual drop Tt45 - Tt5 times cp is the work; eta_pt sets only the isentropic drop (fixed 2026-12-21)."""
    c = T()
    r = simulate_turboprop_cycle(c)
    drop = r["extra"]["power_turbine_drop_K"]
    m_gas = r["extra"]["hpt_inlet_mass_flow_kg_s"]
    assert r["shaft_power_W"] == pytest.approx(m_gas * cp_gas * drop * c.mechanical_efficiency * c.gearbox_efficiency)


def test_equilibrium_refused_and_route():
    with pytest.raises(CycleCalculationError, match="equilibrium"):
        simulate_turboprop_l1(T(use_equilibrium_combustion=True))
    out = simulate_turboprop_fidelity_compare(TurbopropInput())
    assert out["model_status"].fidelity_level == 1
    with pytest.raises(HTTPException):
        simulate_turboprop_fidelity_compare(TurbopropInput(use_equilibrium_combustion=True))


def test_turbofan_fidelity_compare_route():
    from app.main import simulate_turbofan_fidelity_compare
    from app.schemas import TurbofanInput
    out = simulate_turbofan_fidelity_compare(TurbofanInput(nozzle_configuration="separate"))
    assert out["level1"]["valid"] and out["model_status"].fidelity_level == 1
    assert out["differences"]["TSFC_kg_per_kN_hr"]["delta_percent"] < 0     # Level 0 reads high (gap 1)
    with pytest.raises(HTTPException):
        simulate_turbofan_fidelity_compare(TurbofanInput(nozzle_configuration="mixed"))
