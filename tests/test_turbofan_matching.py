"""Full two-spool component matching of the separate-flow turbofan on its maps (roadmap P2-3)."""

import pytest

from app.engine_core.constants import cp_air, cp_gas
from app.engine_core.turbofan import simulate_turbofan_cycle
from app.engine_core.turbofan_matching import match_turbofan, prepare_turbofan_design
from app.engine_core.turbojet_matching import TOL
from app.engine_core.types import CycleCalculationError
from app.schemas import TurbofanInput

INP = TurbofanInput()
D = prepare_turbofan_design(INP)
TT4 = D.T["4"]


def _at(**kw):
    base = dict(altitude_m=D.altitude_m, mach=D.mach, turbine_inlet_temperature_K=TT4)
    return match_turbofan(D, **{**base, **kw})


def test_design_point_reproduces_the_design_deck():
    r, d = _at(), simulate_turbofan_cycle(INP)
    assert r["converged"]
    assert r["thrust_N"] == pytest.approx(d["thrust_N"], rel=1e-12)
    assert r["TSFC_kg_per_N_s"] == pytest.approx(d["TSFC_kg_per_N_s"], rel=1e-12)
    assert r["bypass_ratio"] == pytest.approx(INP.bypass_ratio, rel=1e-12)


@pytest.mark.parametrize("kw", [dict(turbine_inlet_temperature_K=0.9 * 1550), dict(turbine_inlet_temperature_K=1.02 * 1550),
                                dict(altitude_m=0.0, mach=0.0), dict(altitude_m=11000.0, mach=0.85)])
def test_matched_points_satisfy_the_balances(kw):
    """Shaft powers, the flow split and the map pressure ratios recomputed from the reported stations and flows,
    not taken from the solver's residual vector."""
    r = _at(**kw)
    assert r["converged"], r.get("failure_reason")
    assert max(abs(v) for v in r["residuals"].values()) < TOL
    s, f, eta_m = r["stations"], r["fuel_air_ratio"], INP.mechanical_efficiency
    m_core, m_tot = r["core_mass_flow_kg_s"], r["total_mass_flow_air_kg_s"]
    assert eta_m * (1 + f) * cp_gas * (s["Tt4"] - s["Tt45"]) == pytest.approx(cp_air * (s["Tt3"] - s["Tt13"]), rel=1e-9)
    assert eta_m * m_core * (1 + f) * cp_gas * (s["Tt45"] - s["Tt5"]) == pytest.approx(
        m_tot * cp_air * (s["Tt13"] - s["Tt2"]), rel=1e-9)
    assert m_tot == pytest.approx(m_core * (1 + r["bypass_ratio"]), rel=1e-9)
    assert s["pt13"] / s["pt2"] == pytest.approx(r["maps"]["fan"]["pressure_ratio"], rel=1e-12)
    assert s["pt3"] / s["pt13"] == pytest.approx(r["maps"]["compressor"]["pressure_ratio"], rel=1e-12)


def test_bypass_ratio_follows_the_match():
    """The old projection matcher held BPR at design; matched, it rises as the core is throttled back."""
    bprs = [_at(turbine_inlet_temperature_K=fr * 1550)["bypass_ratio"] for fr in (1.02, 1.0, 0.95, 0.9, 0.85)]
    assert bprs == sorted(bprs)
    assert bprs[-1] > 1.2 * INP.bypass_ratio


def test_turning_point_is_diagnosed_not_reported_as_a_map_edge():
    """Below about 81 % of design Tt4 the default maps fold before any map edge: the stop is called a turning point,
    with no figures returned."""
    r = _at(turbine_inlet_temperature_K=0.75 * 1550)
    assert r["converged"] is False and r["stop_kind"] == "turning_point"
    assert 0.80 * 1550 < r["last_matched_turbine_inlet_temperature_K"] < 0.83 * 1550
    assert "thrust_N" not in r


def test_overspeed_is_a_map_edge():
    r = _at(turbine_inlet_temperature_K=1.1 * 1550)
    assert r["stop_kind"] == "map_edge" and "overspeed" in r["failure_reason"]


def test_unmodelled_design_features_refuse():
    with pytest.raises(CycleCalculationError, match="mixed exhaust"):
        prepare_turbofan_design(TurbofanInput(nozzle_configuration="mixed"))


def test_console_route_uses_full_matching_and_lists_failures():
    from app.main import map_match_turbofan
    from app.schemas import TurbofanMapMatchInput
    out = map_match_turbofan(TurbofanMapMatchInput(throttles_K=[1550.0, 1450.0, 1100.0]))
    assert out["method"].startswith("full component matching")
    assert len(out["points"]) == 2 and out["failed_points"][0]["stop_kind"] == "turning_point"
    assert {"fan", "compressor", "bypass_ratio"} <= set(out["points"][0])


def test_console_route_falls_back_to_the_old_matcher_for_unmodelled_decks():
    """Decks the full matcher refuses go to the projection matcher, which keeps its behaviour: it refuses bleed
    and cooling too, with the same 400 as before this change."""
    from fastapi import HTTPException

    from app.main import map_match_turbofan
    from app.schemas import TurbofanMapMatchInput
    with pytest.raises(HTTPException) as exc:
        map_match_turbofan(TurbofanMapMatchInput(design=TurbofanInput(bleed_fraction_hpc_exit=0.05)))
    assert exc.value.status_code == 400 and "bleed" in exc.value.detail
