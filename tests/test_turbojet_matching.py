"""Full component matching of the turbojet on its maps (roadmap P2-3)."""

import math

import pytest

from app.engine_core.constants import cp_air, cp_gas
from app.engine_core.turbojet import simulate_turbojet_cycle
from app.engine_core.turbojet_matching import TOL, match_turbojet, prepare_design
from app.engine_core.types import CycleCalculationError
from app.schemas import MapMatchInput, TurbojetInput

INP = TurbojetInput().to_cycle_inputs()
D = prepare_design(INP)


def _at(**kw):
    base = dict(altitude_m=D.altitude_m, mach=D.mach, turbine_inlet_temperature_K=D.Tt4)
    return match_turbojet(D, **{**base, **kw})


def test_design_point_reproduces_the_design_deck():
    r, d = _at(), simulate_turbojet_cycle(INP)
    assert r["converged"]
    assert r["thrust_N"] == pytest.approx(d["thrust_N"], rel=1e-12)
    assert r["TSFC_kg_per_N_s"] == pytest.approx(d["TSFC_kg_per_N_s"], rel=1e-12)
    assert r["shaft_speed_fraction"] == pytest.approx(1.0, abs=1e-12)


@pytest.mark.parametrize("kw", [dict(turbine_inlet_temperature_K=1.02 * 1400), dict(turbine_inlet_temperature_K=0.99 * 1400),
                                dict(altitude_m=11000.0), dict(altitude_m=12000.0, mach=0.9)])
def test_matched_points_satisfy_the_balances(kw):
    """Check the converged state against the balances recomputed from the reported stations, not the solver's
    own residual vector: shaft work from the temperatures, and the map pressure ratios from the pressures."""
    r = _at(**kw)
    assert r["converged"], r.get("failure_reason")
    assert max(abs(v) for v in r["residuals"].values()) < TOL
    s, f = r["stations"], r["fuel_air_ratio"]
    w_c = cp_air * (s["Tt3"] - s["Tt2"])
    w_t = INP.mechanical_efficiency * (1 + f) * cp_gas * (s["Tt4"] - s["Tt5"])
    assert w_t == pytest.approx(w_c, rel=1e-9)
    assert s["pt3"] / s["pt2"] == pytest.approx(r["maps"]["compressor"]["pressure_ratio"], rel=1e-12)
    assert s["pt4"] / s["pt5"] == pytest.approx(r["maps"]["turbine"]["expansion_ratio"], rel=1e-12)
    assert r["maps"]["compressor"]["in_range"] and 0.0 <= r["maps"]["compressor"]["beta"] <= 1.0


def test_throttle_up_raises_speed_and_thrust():
    lo, hi = _at(turbine_inlet_temperature_K=0.99 * 1400), _at(turbine_inlet_temperature_K=1.03 * 1400)
    assert lo["shaft_speed_fraction"] < 1.0 < hi["shaft_speed_fraction"]
    assert lo["thrust_N"] < hi["thrust_N"]


def test_unmatched_point_fails_explicitly_with_no_figures():
    """The default synthetic map folds below about 98 % of design Tt4 (module docstring): far below design there
    is no matched point, and the result must say so rather than return numbers."""
    r = _at(turbine_inlet_temperature_K=0.85 * 1400)
    assert r["converged"] is False
    assert "Could not match" in r["failure_reason"]
    assert "thrust_N" not in r and "TSFC_kg_per_N_s" not in r


def test_the_synthetic_map_fold_is_where_the_docstring_says():
    """Pins the recorded finding so a change to the synthetic maps or the matcher cannot move it silently."""
    assert _at(turbine_inlet_temperature_K=0.985 * 1400)["converged"]
    assert not _at(turbine_inlet_temperature_K=0.95 * 1400)["converged"]


def test_unmodelled_design_features_refuse():
    with pytest.raises(CycleCalculationError, match="bleed or cooling"):
        prepare_design(TurbojetInput(bleed_fraction_hpc_exit=0.05).to_cycle_inputs())


def test_full_matching_route_returns_every_point():
    from app.main import map_match_turbojet_full
    out = map_match_turbojet_full(MapMatchInput(throttles_K=[1400.0, 1380.0, 1200.0]))
    assert out["requested"] == 3 and len(out["points"]) == 3
    assert [p["converged"] for p in out["points"]] == [True, True, False]
    assert out["points"][2]["failure_reason"]


def test_old_route_reports_failures_instead_of_dropping_them():
    from app.main import map_match_turbojet
    out = map_match_turbojet(MapMatchInput(throttles_K=[1400.0, 300.0]))
    assert len(out["points"]) + len(out["failed_points"]) == 2
    assert out["failed_points"] and out["failed_points"][0]["throttle_K"] == 300.0
    assert math.isfinite(out["points"][0]["thrust_kN"])
