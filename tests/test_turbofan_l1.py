"""Level 1 turbofan (roadmap P2-1)."""

import pytest

from app.engine_core.thermo.cycle_l1 import simulate_turbojet_l1
from app.engine_core.thermo.turbofan_l1 import simulate_turbofan_l1
from app.engine_core.turbofan import simulate_turbofan_cycle
from app.engine_core.types import CycleCalculationError
from app.schemas import TurbofanInput, TurbojetInput


@pytest.mark.parametrize("kw", [{}, dict(altitude_m=0, mach=0.05), dict(bypass_ratio=10, fan_pressure_ratio=1.45,
                                                                         turbine_inlet_temperature_K=1750)])
def test_conservation_closes(kw):
    r = simulate_turbofan_l1(TurbofanInput(**kw))
    assert r["valid"]
    assert all(v < 1e-9 for v in r["residuals"].values())


def test_cold_bypass_stream_matches_level0():
    """Air at 290 to 340 K has nearly constant cp, so the bypass stream must agree with Level 0 closely."""
    i = TurbofanInput()
    assert simulate_turbofan_l1(i)["bypass_exit_velocity_m_s"] == pytest.approx(
        simulate_turbofan_cycle(i)["bypass_exit_velocity_m_s"], rel=2e-3)


def test_zero_bypass_ideal_turbofan_is_the_level1_turbojet():
    """Independent route: with ideal compressors and turbines, fan + core compressor in series is one
    compressor of the product ratio and HPT + LPT is one turbine, exactly, on an entropy-based model."""
    fan_pr, core_pr = 2.0, 10.0
    common = dict(altitude_m=3000.0, mach=0.5, turbine_inlet_temperature_K=1500.0, combustor_efficiency=0.99,
                  combustor_pressure_loss_fraction=0.04, mechanical_efficiency=0.99, inlet_pressure_recovery=0.98,
                  fuel_heating_value_J_kg=43e6)
    fan = simulate_turbofan_l1(TurbofanInput(**common, bypass_ratio=0.0, total_mass_flow_air_kg_s=50.0,
                                             fan_pressure_ratio=fan_pr, core_compressor_pressure_ratio=core_pr,
                                             fan_efficiency=1.0, compressor_efficiency=1.0, hp_turbine_efficiency=1.0,
                                             lp_turbine_efficiency=1.0, core_nozzle_efficiency=0.97))
    jet = simulate_turbojet_l1(TurbojetInput(**common, mass_flow_air_kg_s=50.0, compressor_pressure_ratio=fan_pr * core_pr,
                                             compressor_efficiency=1.0, turbine_efficiency=1.0,
                                             nozzle_efficiency=0.97).to_cycle_inputs())
    assert fan["fuel_air_ratio"] == pytest.approx(jet["fuel_air_ratio"], rel=1e-9)
    assert fan["exit_velocity_m_s"] == pytest.approx(jet["exit_velocity_m_s"], rel=1e-7)
    assert fan["TSFC_kg_per_N_s"] == pytest.approx(jet["TSFC_kg_per_N_s"], rel=1e-7)


@pytest.mark.parametrize("kw", [dict(nozzle_configuration="mixed"), dict(use_afterburner=True),
                                dict(use_equilibrium_combustion=True)])
def test_unmodelled_features_refuse(kw):
    with pytest.raises(CycleCalculationError, match="Level 1 does not model"):
        simulate_turbofan_l1(TurbofanInput(**kw))


def test_val1_level1_runs_all_engines_valid():
    from app.engine_core.validation import run_all, summarise
    s = summarise(run_all(1))
    assert s["count"] == 26
    # Recorded, not targeted: these pin the figure reported in VALIDATION_PLAN.md so a change is noticed.
    # 8.03 and 0.819 until 28 December 2026, when the cases stopped being solved at Mach 0.05.
    assert s["mean_signed_error_percent"] == pytest.approx(2.55, abs=0.05)
    assert s["rank_correlation"] == pytest.approx(0.815, abs=0.005)
