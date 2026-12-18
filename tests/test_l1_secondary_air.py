"""Level 1 bleed and cooling air on the shared components (roadmap P2-2)."""

import pytest

from app.engine_core.thermo import components_l1 as C
from app.engine_core.thermo import properties as tp
from app.engine_core.thermo.cycle_l1 import simulate_turbojet_l1
from app.engine_core.thermo.turbofan_l1 import simulate_turbofan_l1
from app.engine_core.turbofan import simulate_turbofan_cycle
from app.engine_core.turbojet import simulate_turbojet_cycle
from app.engine_core.types import CycleCalculationError
from app.schemas import TurbofanInput, TurbojetInput

try:
    import cantera as ct
except ImportError:
    ct = None

SEC = dict(bleed_fraction_hpc_exit=0.05, cooling_fraction_hpt_inlet=0.12)


def _jet(**kw):
    return simulate_turbojet_l1(TurbojetInput(**kw).to_cycle_inputs())


@pytest.mark.parametrize("kw", [dict(bleed_fraction_hpc_exit=0.08), dict(cooling_fraction_hpt_inlet=0.2), SEC])
def test_conservation_closes_with_bleed_and_cooling(kw):
    for r in (_jet(**kw), simulate_turbofan_l1(TurbofanInput(**kw))):
        assert r["valid"], r["invalid_reason"]
        assert all(v < 1e-9 for v in r["residuals"].values()), r["residuals"]


def test_zero_fractions_change_nothing():
    a, b = _jet(), _jet(bleed_fraction_hpc_exit=0.0, cooling_fraction_hpt_inlet=0.0)
    assert a["TSFC_kg_per_N_s"] == b["TSFC_kg_per_N_s"]
    assert a["turbine_inlet_temperature_after_cooling_K"] == TurbojetInput().turbine_inlet_temperature_K


@pytest.mark.skipif(ct is None, reason="Cantera not installed")
def test_cooling_mix_matches_cantera_adiabatic_mixing():
    """Independent route: mix the same masses of products at Tt4 and air at Tt3 in Cantera at constant
    enthalpy and pressure, and compare the temperature and composition with the component's."""
    a = tp.air()
    f, Tt3, Tt4, cool = 0.026, 780.0, 1650.0, 0.15
    sa = C.secondary_air(a, f, Tt3, Tt4, 0.03, cool)
    sp = [s for s in ct.Species.list_from_file("nasa_gas.yaml") if s.name in ("N2", "O2", "Ar", "CO2", "H2O")]
    hot, cold = ct.Solution(thermo="ideal-gas", species=sp), ct.Solution(thermo="ideal-gas", species=sp)
    hot.TPY = Tt4, 2e6, tp.products(f).Y
    cold.TPY = Tt3, 2e6, a.Y
    m_hot, m_cold = sa.combustor_air * (1 + f), cool
    # Quantity mixes at constant U and V unless told otherwise
    q_hot, q_cold = ct.Quantity(hot, mass=m_hot, constant="HP"), ct.Quantity(cold, mass=m_cold, constant="HP")
    mixed = q_hot + q_cold
    assert sa.Tt41 == pytest.approx(mixed.T, abs=0.05)
    for k, y in sa.gas.Y.items():
        assert y == pytest.approx(mixed.phase[k].Y[0], abs=1e-9)


def test_zero_bypass_turbofan_with_bleed_and_cooling_is_the_turbojet():
    """Different assembly of the same components: at zero bypass the turbofan's core air is all the air, so
    with ideal turbomachinery its bleed and cooling bookkeeping must reproduce the turbojet's."""
    common = dict(altitude_m=0.0, mach=0.2, turbine_inlet_temperature_K=1600.0, combustor_efficiency=0.99,
                  combustor_pressure_loss_fraction=0.05, mechanical_efficiency=0.99, inlet_pressure_recovery=0.99,
                  fuel_heating_value_J_kg=43e6, **SEC)
    fan = simulate_turbofan_l1(TurbofanInput(**common, bypass_ratio=0.0, total_mass_flow_air_kg_s=40.0,
                                             fan_pressure_ratio=2.0, core_compressor_pressure_ratio=9.0,
                                             fan_efficiency=1.0, compressor_efficiency=1.0, hp_turbine_efficiency=1.0,
                                             lp_turbine_efficiency=1.0, core_nozzle_efficiency=0.97))
    jet = simulate_turbojet_l1(TurbojetInput(**common, mass_flow_air_kg_s=40.0, compressor_pressure_ratio=18.0,
                                             compressor_efficiency=1.0, turbine_efficiency=1.0,
                                             nozzle_efficiency=0.97).to_cycle_inputs())
    assert fan["TSFC_kg_per_N_s"] == pytest.approx(jet["TSFC_kg_per_N_s"], rel=1e-7)
    assert fan["thrust_N"] == pytest.approx(jet["thrust_N"], rel=1e-7)


@pytest.mark.parametrize("kw", [dict(bleed_fraction_hpc_exit=0.05), dict(cooling_fraction_hpt_inlet=0.12)])
def test_bleed_and_cooling_move_tsfc_as_level0_does(kw):
    """Not a validation: both levels share the bookkeeping, so each effect should have the same sign and a
    similar size at both; a large disagreement would point at a bookkeeping bug. Bleed always costs fuel.
    Cooling at fixed Tt4 dilutes the turbine gas; above the TSFC-optimal temperature that lowers TSFC (while
    costing specific thrust), and the default engines are there at both levels."""
    jet0 = lambda **k: simulate_turbojet_cycle(TurbojetInput(**k).to_cycle_inputs())  # noqa: E731
    fan0 = lambda **k: simulate_turbofan_cycle(TurbofanInput(**k))  # noqa: E731
    fan1 = lambda **k: simulate_turbofan_l1(TurbofanInput(**k))  # noqa: E731
    for solve0, solve1 in ((jet0, _jet), (fan0, fan1)):
        d0 = solve0(**kw)["TSFC_kg_per_N_s"] / solve0()["TSFC_kg_per_N_s"] - 1
        d1 = solve1(**kw)["TSFC_kg_per_N_s"] / solve1()["TSFC_kg_per_N_s"] - 1
        if "bleed_fraction_hpc_exit" in kw:
            assert d0 > 0 and d1 > 0
        assert d1 * d0 > 0
        assert d1 == pytest.approx(d0, rel=0.25)
        assert solve1(**kw)["specific_thrust_N_per_kg_s"] < solve1()["specific_thrust_N_per_kg_s"]


def test_limits_refuse_not_clamp():
    with pytest.raises(CycleCalculationError, match="Bleed fraction"):
        C.secondary_air(tp.air(), 0.02, 700.0, 1500.0, 0.3, 0.0)
    with pytest.raises(CycleCalculationError, match="Cooling fraction"):
        C.secondary_air(tp.air(), 0.02, 700.0, 1500.0, 0.0, 0.31)
