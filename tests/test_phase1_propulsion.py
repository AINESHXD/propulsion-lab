"""Phase 1 correctness items for PropulsionLab (docs/platform/DEVELOPMENT_ROADMAP.md, P1-1)."""

import pytest

from app.engine_core.streams import compute_stream_efficiencies
from app.main import simulate_turbofan, simulate_turbojet
from app.schemas import TurbofanInput, TurbojetInput


@pytest.mark.parametrize("run,inp", [(simulate_turbojet, TurbojetInput), (simulate_turbofan, TurbofanInput)])
def test_static_efficiencies_are_marked_undefined(run, inp):
    """B3: at zero flight speed propulsive and overall efficiency are 0/0, not 0."""
    r = run(inp(altitude_m=0, mach=0))
    assert "propulsive_efficiency_estimate" in r.unavailable_quantities
    assert "overall_efficiency_estimate" in r.unavailable_quantities
    assert "thermal_efficiency_estimate" not in r.unavailable_quantities


@pytest.mark.parametrize("run,inp", [(simulate_turbojet, TurbojetInput), (simulate_turbofan, TurbofanInput)])
def test_flight_efficiencies_are_estimates(run, inp):
    r = run(inp(altitude_m=10000, mach=0.8))
    assert r.unavailable_quantities == {}
    assert 0 < r.propulsive_efficiency_estimate < 1


def test_out_of_range_efficiency_is_flagged_not_hidden():
    """A propulsive efficiency above 1 is a model failure; it must be listed, not silently clamped to 1."""
    e = compute_stream_efficiencies(thrust_N=1000.0, freestream_velocity_m_s=300.0, fuel_flow_kg_s=1.0,
                                    fuel_heating_value_J_kg=43e6, jet_kinetic_power_change_W=1e5,
                                    pressure_thrust_power_W=0.0)
    assert e["propulsive_efficiency_estimate"] == 1.0
    assert "outside 0 to 1" in e["unavailable_quantities"]["propulsive_efficiency_estimate"]


def test_turbine_efficiency_clamp_is_warned():
    """B4: the synthetic turbine map used to be sized with a silently bounded efficiency."""
    from dataclasses import replace
    from app.engine_core.map_matching import implied_turbine_efficiency, match_turbojet_on_maps
    from app.engine_core.off_design import calibrate_turbojet_reference
    ref = calibrate_turbojet_reference(TurbojetInput().to_cycle_inputs())
    assert 0.5 < implied_turbine_efficiency(ref) < 0.999
    r = match_turbojet_on_maps(ref, altitude_m=ref.design_inputs.altitude_m, mach=ref.design_inputs.mach,
                               turbine_inlet_temperature_K=ref.design_tt4_K)
    assert not any("turbine efficiency" in w for w in r["warnings"])
    # A reference whose turbine ratios imply 105 % efficiency must be warned, not quietly bounded.
    from app.engine_core.map_matching import _GAMMA_EXP_GAS
    bad = replace(ref, turbine_temp_ratio=1.0 - 1.05 * (1.0 - ref.turbine_pressure_ratio**_GAMMA_EXP_GAS))
    assert implied_turbine_efficiency(bad) == pytest.approx(1.05)
    r = match_turbojet_on_maps(bad, altitude_m=bad.design_inputs.altitude_m, mach=bad.design_inputs.mach,
                               turbine_inlet_temperature_K=bad.design_tt4_K)
    assert any("turbine efficiency of 1.050" in w for w in r["warnings"])


def test_transient_reports_its_operating_line():
    """B5/B6: failed operating-line points are counted; the model is labelled reduced-order."""
    from app.main import simulate_turbojet_transient
    from app.schemas import TurbojetTransientInput
    r = simulate_turbojet_transient(TurbojetTransientInput(design=TurbojetInput()))
    assert r.operating_line_points >= 3
    assert r.operating_line_failed >= 0
    assert any("Reduced-order" in n and "quasi-steadily" in n for n in r.notes)
