"""Level 1 ramjet (PHYSICS_GAPS gap 5): variable properties on the Level 0 component definitions."""

import pytest
from fastapi import HTTPException

from app.engine_core.ramjet import RamjetCycleInputs
from app.engine_core.thermo.ramjet_l1 import compare_ramjet_levels, simulate_ramjet_l1
from app.engine_core.types import CycleCalculationError
from app.main import simulate_ramjet_fidelity_compare
from app.schemas import RamjetInput


@pytest.mark.parametrize("mach,tt4", [(1.5, 1700.0), (2.2, 1900.0), (3.0, 2100.0), (4.0, 2200.0)])
def test_conservation_closes_and_levels_agree_within_a_few_percent(mach, tt4):
    r = compare_ramjet_levels(RamjetCycleInputs(mach=mach, combustor_exit_temperature_K=tt4))
    l1 = r["level1"]
    assert l1["valid"] and all(v < 1e-9 for v in l1["residuals"].values())
    # same components, different property model: the gap is the property model's, a few per cent
    assert abs(r["differences"]["thrust_kN"]["delta_percent"]) < 10
    assert abs(r["differences"]["fuel_air_ratio"]["delta_percent"]) < 15


def test_thrust_identity_and_ram_state():
    l1 = simulate_ramjet_l1(RamjetCycleInputs())
    assert l1["thrust_N"] == pytest.approx(l1["momentum_thrust_N"] + l1["pressure_thrust_N"])
    st = {s["station"]: s for s in l1["stations"]}
    assert st[2]["stagnation_temperature_K"] == pytest.approx(st[0]["stagnation_temperature_K"])  # adiabatic inlet
    assert st[3]["stagnation_pressure_Pa"] < st[2]["stagnation_pressure_Pa"] < st[0]["stagnation_pressure_Pa"]


@pytest.mark.parametrize("kw", [{"nozzle_divergent_area_ratio": 1.5}, {"use_equilibrium_combustion": True}])
def test_unmodelled_features_refused(kw):
    with pytest.raises(CycleCalculationError, match="Level 1 does not model"):
        simulate_ramjet_l1(RamjetCycleInputs(**kw))


def test_route():
    out = simulate_ramjet_fidelity_compare(RamjetInput())
    assert out["model_status"].fidelity_level == 1 and out["model_status"].valid
    with pytest.raises(HTTPException) as e:
        simulate_ramjet_fidelity_compare(RamjetInput(nozzle_divergent_area_ratio=1.6))
    assert e.value.status_code == 400
