"""PistonLab Level 2: equilibrium (dissociating) burned gas from a Cantera table (roadmap P2-10)."""

from dataclasses import replace

import pytest

from app.engine_core.piston import dissociation
from app.engine_core.piston.cycle import simulate_piston_cycle
from app.engine_core.thermo.properties import ThermoRangeError
from app.schemas_piston import PistonSimulateInput

BASE = PistonSimulateInput().to_cycle_inputs()


def _run(**kw):
    return simulate_piston_cycle(replace(BASE, fuel="gasoline", **kw))


@pytest.mark.parametrize("c, T, p", [(1.0, 2725.0, 4.2e6), (0.7, 2480.0, 6.3e6), (0.95, 2210.0, 1.3e6),
                                     (0.3, 3110.0, 2.2e5)])
def test_table_matches_direct_equilibrium_off_grid(c, T, p):
    """Interpolated du and dR against Cantera at points between the grid nodes."""
    ct = pytest.importorskip("cantera")
    import importlib.util
    import pathlib
    spec = importlib.util.spec_from_file_location(
        "bpd", pathlib.Path(__file__).resolve().parents[1] / "scripts" / "build_piston_dissociation.py")
    bpd = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bpd)
    du_ref, dR_ref, _ = bpd.point(c, T, p)
    du, dR = dissociation.correction(T, p, c)
    # 300 random states at build time: worst 1.2 % of du where du > 20 kJ/kg, 0.12 % of the sensible energy
    assert du == pytest.approx(du_ref, rel=0.02, abs=2e3)
    assert dR == pytest.approx(dR_ref, rel=0.02, abs=0.05)
    assert ct.__version__


def test_correction_is_zero_cold_and_refuses_beyond_the_table():
    assert dissociation.correction(800.0, 5e6, 1.0) == (0.0, 0.0)
    with pytest.raises(ThermoRangeError):
        dissociation.correction(3600.0, 5e6, 1.0)
    with pytest.raises(ThermoRangeError):
        dissociation.correction(2500.0, 1e9, 1.0)


def test_dissociation_grows_with_temperature_and_falls_with_pressure():
    a = dissociation.correction(2400.0, 5e6, 1.0)[0]
    assert dissociation.correction(2800.0, 5e6, 1.0)[0] > a > 0
    assert dissociation.correction(2400.0, 5e5, 1.0)[0] > a


@pytest.mark.parametrize("phi", [1.0, 0.8])
def test_first_law_closes_with_equilibrium_gas(phi):
    r = _run(equilibrium_burned_gas=True, equivalence_ratio=phi)
    assert r.equilibrium_burned_gas
    assert abs(r.energy_residual_J) < 1e-8


def test_dissociation_lowers_peak_burned_temperature_most_at_stoichiometric():
    d = {}
    for phi in (1.0, 0.8):
        f, e = _run(equivalence_ratio=phi), _run(equivalence_ratio=phi, equilibrium_burned_gas=True)
        d[phi] = f.peak_burned_temperature_K - e.peak_burned_temperature_K
        assert e.peak_pressure_Pa < f.peak_pressure_Pa
        assert e.thermal_efficiency < f.thermal_efficiency
        assert e.exhaust_temperature_K > f.exhaust_temperature_K       # recombination returns the energy late
    assert d[1.0] > 2 * d[0.8] > 0


def test_rich_charge_is_refused_at_level_2():
    with pytest.raises(ValueError, match="rich"):
        _run(equivalence_ratio=1.2, equilibrium_burned_gas=True)


def test_api_reports_level_2():
    from app.schemas_piston import PistonSimulateOutput
    inp = PistonSimulateInput(fuel="gasoline", equilibrium_burned_gas=True)
    out = PistonSimulateOutput.from_result(simulate_piston_cycle(inp.to_cycle_inputs()), include_trace=False)
    assert out.model_status.fidelity_level == 2 and "equilibrium" in out.model_status.model
    assert PistonSimulateInput().equilibrium_burned_gas is False       # opt-in: Level 1 stays the default
