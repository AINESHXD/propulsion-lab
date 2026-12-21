"""P1-4 remainder: sweeps, transients and map-matching routes carry the model_status envelope."""

from app.model_status import status, sweep_status


def test_sweep_status_counts_invalid_points_not_refused_ones():
    ok = status("X", "m", 1, validation="uncompared")
    bad = status("X", "m", 1, validation="uncompared", invalid_reason="past the fit")
    s = sweep_status([ok, ok], 3, division="X", model="m", level=1, validation="uncompared")
    assert s.valid and "5 points, 3 refused" in s.model
    s = sweep_status([ok, bad], 0, division="X", model="m", level=1, validation="uncompared")
    assert not s.valid and "1 of 2" in s.invalid_reason and "past the fit" in s.invalid_reason
    s = sweep_status([], 2, division="X", model="m", level=0, validation="uncompared")
    assert s.valid and s.fidelity_level == 0


def test_piston_sweep_has_status():
    from app.schemas_piston import PistonSimulateInput, PistonSweepInput, run_piston_sweep
    out = run_piston_sweep(PistonSweepInput(base_input=PistonSimulateInput(), sweep_parameter="rpm",
                                            values=[2000.0, 4000.0]))
    assert out.model_status.division == "PistonLab" and out.model_status.fidelity_level == 1


def test_thrust_sweep_has_status():
    from app.schemas_rocket import ThrustSimulateInput, ThrustSweepInput, run_thrust_sweep
    out = run_thrust_sweep(ThrustSweepInput(base=ThrustSimulateInput(), parameter="mixture_ratio", values=[2.2, 2.4, 99.0]))
    assert out.model_status.division == "ThrustLab" and "refused" in out.model_status.model


def test_turbojet_sweep_and_transient_have_status():
    from app.main import simulate_turbojet_sweep, simulate_turbojet_transient
    from app.schemas import TurbojetInput, TurbojetSweepInput, TurbojetTransientInput
    out = simulate_turbojet_sweep(TurbojetSweepInput(base_input=TurbojetInput(), sweep_parameter="compressor_pressure_ratio",
                                                     values=[8.0, 12.0]))
    assert out.model_status.fidelity_level == 0
    tr = simulate_turbojet_transient(TurbojetTransientInput())
    assert "transient" in tr.model_status.model


def test_map_match_routes_have_status():
    from app.main import map_match_turbofan, map_match_turbojet
    from app.schemas import MapMatchInput, TurbofanMapMatchInput
    for out in (map_match_turbojet(MapMatchInput()), map_match_turbofan(TurbofanMapMatchInput())):
        assert out["model_status"]["fidelity_level"] == 0 and "synthetic" in out["model_status"]["model"]
