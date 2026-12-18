"""PistonLab audit fixes (docs/platform/ENGINEERING_AUDIT.md, section P).

Each test pins a defect the audit measured, so it cannot come back unnoticed.
"""

from dataclasses import replace

import pytest

from app.engine_core.piston import thermo
from app.engine_core.piston.cycle import PistonCycleInputs, _solve_cycle, simulate_piston_cycle
from app.engine_core.piston.fuel import fuel_air_ratio
from app.engine_core.piston.valvetrain import ValveTiming
from app.engine_core.thermo import properties as tp
from app.schemas_piston import PistonSimulateInput

PRESETS = {
    "NA petrol I4": dict(fuel="gasoline", compression_ratio=11.0, rpm=4000),
    "Turbo petrol": dict(fuel="gasoline", compression_ratio=9.5, bore_m=0.083, stroke_m=0.092, rpm=3500,
                         aspiration="turbocharged", intake_pressure_Pa=1.8e5, intake_temperature_K=320),
    "Car diesel": dict(fuel="diesel", compression_ratio=18.0, bore_m=0.085, stroke_m=0.088, rpm=3000,
                       aspiration="turbocharged", intake_pressure_Pa=2.0e5, intake_temperature_K=320,
                       equivalence_ratio=0.65, combustion_start_deg=-8),
    "E85 turbo": dict(fuel="ethanol", compression_ratio=11.5, rpm=4000, aspiration="turbocharged",
                      intake_pressure_Pa=2.0e5, intake_temperature_K=320),
}


def _loop_work(trace):
    return sum(0.5 * (a["pressure_Pa"] + b["pressure_Pa"]) * (b["volume_m3"] - a["volume_m3"])
               for a, b in zip(trace, trace[1:]))


@pytest.mark.parametrize("name", PRESETS)
def test_drawn_loop_encloses_the_reported_work(name):
    """P1: with two zones the work used the bulk pressure while the loop showed the two-zone pressure,
    1.0 to 1.7 % apart at any step size. They must now be the same pressure."""
    r = simulate_piston_cycle(PistonSimulateInput(**PRESETS[name]).to_cycle_inputs(), trace_points=10**6)
    assert r.two_zone_combustion
    assert _loop_work(r.trace) == pytest.approx(r.indicated_work_J, rel=1e-4)


@pytest.mark.parametrize("name", PRESETS)
def test_presets_stay_inside_the_property_fit(name):
    r = simulate_piston_cycle(PistonSimulateInput(**PRESETS[name]).to_cycle_inputs())
    assert r.property_range_exceeded is False
    assert not [w for w in r.operating_warnings if w["kind"] in ("model_range", "solver")]
    assert r.two_zone_max_energy_residual < 1e-6


def test_lean_burned_gas_carries_its_excess_air():
    """P2: burned gas was always stoichiometric gasoline products; at phi 0.65 that put cp 4 to 5 % high."""
    phi = 0.65
    r = simulate_piston_cycle(PistonSimulateInput(**PRESETS["Car diesel"]).to_cycle_inputs())
    f_st = fuel_air_ratio("diesel", 1.0)
    assert r.burned_gas_product_share == pytest.approx(phi * (1 + f_st) / (1 + phi * f_st))
    cp_model = thermo.cp_J_per_kg_K(2000.0, r.burned_gas_product_share)
    cp_nasa = tp.products(phi * tp.stoichiometric_far()).cp(2000.0)   # independent data, C12H23 surrogate
    assert cp_model == pytest.approx(cp_nasa, rel=0.015)


def test_stoichiometric_and_rich_keep_full_products():
    r = simulate_piston_cycle(PistonSimulateInput(**PRESETS["NA petrol I4"]).to_cycle_inputs())
    assert r.burned_gas_product_share == 1.0


def test_residual_gas_is_a_converged_fixed_point():
    """P4: two passes were claimed exact; the residual fraction was 2.5 % off its fixed point."""
    base = PistonSimulateInput(fuel="gasoline", intake_pressure_Pa=0.5e5).to_cycle_inputs()
    inp = replace(base, valve_timing=ValveTiming())
    r = simulate_piston_cycle(inp)
    assert r.residual_iterations and r.residual_iterations >= 2
    again = _solve_cycle(replace(inp, residual_reference_temperature_K=r.exhaust_temperature_K), 4)
    assert again.residual_fraction == pytest.approx(r.residual_fraction, rel=1e-3)


def test_temperature_beyond_the_fit_is_reported_not_hidden():
    """P3: iterates were held at 3500 K and returned as if solved."""
    inp = PistonCycleInputs(variable_specific_heats=True, two_zone_combustion=True,
                            wall_heat_transfer_multiplier=0.0, heat_release_J_per_kg=3.5e6)
    r = simulate_piston_cycle(inp)
    assert r.property_range_exceeded is True
    assert any(w["kind"] == "model_range" for w in r.operating_warnings)


def test_range_limit_helper():
    assert thermo.at_range_limit(thermo.VALID_MAX_K)
    assert thermo.at_range_limit(thermo.VALID_MIN_K)
    assert not thermo.at_range_limit(2000.0)


def test_no_brake_work_point_is_served_with_null_bsfc():
    """P8 and a found bug: a point where friction exceeds indicated work returned BSFC = inf, which broke
    the JSON response (500); sweeps sent -1. Both are now null with a warning."""
    import json
    from fastapi.encoders import jsonable_encoder
    from app.main import piston_simulate
    r = piston_simulate(PistonSimulateInput(fuel="gasoline", intake_pressure_Pa=0.15e5, rpm=7000))
    assert r.brake_power_W < 0
    assert r.bsfc_g_per_kWh is None
    assert any(w.kind == "no_brake_work" for w in r.operating_warnings)
    json.dumps(jsonable_encoder(r), allow_nan=False)


def test_sweep_has_no_bsfc_sentinel():
    from app.schemas_piston import PistonSweepMetrics
    r = simulate_piston_cycle(PistonSimulateInput(fuel="gasoline", intake_pressure_Pa=0.15e5, rpm=7000).to_cycle_inputs())
    assert PistonSweepMetrics.from_result(r).bsfc_g_per_kWh is None


def test_unburned_zone_carries_the_residual():
    """P7: residual gas is burned gas, so the unburned zone is not pure air."""
    kw = dict(volume_m3=4e-4, internal_energy_J=400.0, mass_kg=6e-4, burned_fraction=0.3,
              unburned_reference_temperature_K=400.0, unburned_reference_pressure_Pa=1e5,
              pressure_guess_Pa=3e6)
    p_air, _, _ = thermo.two_zone_state(**kw)
    p_res, _, _ = thermo.two_zone_state(**kw, unburned_composition=0.1)
    assert p_res != pytest.approx(p_air, rel=1e-6)


@pytest.mark.parametrize("fuel,dch_kJ_mol,molar_mass,n_h2o", [
    ("ethanol", 1367.6, 46.0684, 3),   # NIST WebBook, Chao and Rossini 1965
    ("methanol", 725.7, 32.0419, 2),
])
def test_alcohol_lhv_matches_nist_derivation(fuel, dch_kJ_mol, molar_mass, n_h2o):
    """P1-3: alcohol LHV from NIST liquid enthalpy of combustion minus product-water vaporisation (CODATA)."""
    from app.engine_core.piston.fuel import get_fuel
    dvap = 285.830 - 241.826                                   # kJ/mol, CODATA dfH(l) - dfH(g)
    lhv = (dch_kJ_mol - n_h2o * dvap) / molar_mass * 1e6       # J/kg
    assert get_fuel(fuel).lower_heating_value_J_per_kg == pytest.approx(lhv, rel=1e-3)
