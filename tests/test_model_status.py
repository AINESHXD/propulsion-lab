"""P1-4: every single-point route returns a model_status envelope with an honest validity flag."""

from app.engine_core.rocket.gallery import ELECTRIC_THRUSTERS, ENGINES, SOLID_MOTORS
from app.main import simulate_turbofan, simulate_turbojet
from app.schemas import TurbofanInput, TurbojetInput
from app.schemas_piston import PistonSimulateInput, run_piston_simulation
from app.schemas_rocket import (ThrustElectricInput, ThrustSimulateInput, ThrustSolidInput, run_electric, run_solid,
                                run_thrust_simulation)


def test_propulsion_routes_report_level_0():
    for r in (simulate_turbojet(TurbojetInput()), simulate_turbofan(TurbofanInput())):
        assert r.model_status.fidelity_level == 0 and r.model_status.valid
    assert "26 turbofans" in simulate_turbofan(TurbofanInput()).model_status.validation
    assert "Not yet" in simulate_turbojet(TurbojetInput()).model_status.validation


def _liquid(**over):
    e = next(x for x in ENGINES if x["id"] == "rs25")
    b = {k: v for k, v in e.items() if k not in ("id", "name", "vehicle", "published_isp_vacuum_s", "published_isp_sea_level_s")}
    return run_thrust_simulation(ThrustSimulateInput(**{**b, **over}))


def test_liquid_valid_at_altitude_invalid_when_separated():
    assert _liquid(altitude_m=20000).model_status.valid
    sep = _liquid(area_ratio=150, altitude_m=0)
    assert sep.separated_here and not sep.model_status.valid
    assert "Summerfield" in sep.model_status.invalid_reason


def test_solid_and_electric_carry_status():
    m = next(x for x in SOLID_MOTORS if x["id"] == "apcp54")
    s = run_solid(ThrustSolidInput(**{k: v for k, v in m.items() if k in ThrustSolidInput.model_fields}))
    assert s.model_status.fidelity_level == 0
    t = ELECTRIC_THRUSTERS[0]
    e = run_electric(ThrustElectricInput(**{k: v for k, v in t.items() if k in ThrustElectricInput.model_fields}))
    assert e.model_status.valid and "partly a fit" in e.model_status.validation


def test_piston_status_follows_the_model():
    r = run_piston_simulation(PistonSimulateInput(fuel="gasoline"))
    assert r.model_status.fidelity_level == 1 and r.model_status.valid
    assert "measured engine" in r.model_status.validation
    r0 = run_piston_simulation(PistonSimulateInput(fuel="gasoline", variable_specific_heats=False, two_zone_combustion=False))
    assert r0.model_status.fidelity_level == 0


def test_solid_tail_off_separation_is_a_warning_not_invalid():
    """RSRM at sea level separates only in the tail-off (under 2 % of the impulse): warned, still valid."""
    m = next(x for x in SOLID_MOTORS if x["id"] == "rsrm")
    s = run_solid(ThrustSolidInput(**{k: v for k, v in m.items() if k in ThrustSolidInput.model_fields}))
    assert s.model_status.valid
    assert any("Summerfield" in w for w in s.warnings)
    over = run_solid(ThrustSolidInput(**{**{k: v for k, v in m.items() if k in ThrustSolidInput.model_fields},
                                         "area_ratio": 60.0}))
    assert not over.model_status.valid
