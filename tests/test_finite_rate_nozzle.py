"""Level 2 finite-rate nozzle estimate for the gallery engines (roadmap P2-5)."""

import json
from pathlib import Path

import pytest

from app.engine_core.rocket.gallery import ENGINES
from app.engine_core.rocket.liquid import finite_rate_estimate
from app.schemas_rocket import ThrustSimulateInput, run_thrust_simulation

TABLE = json.loads((Path(__file__).resolve().parents[1] / "app/engine_core/rocket/data/finite_rate.json").read_text())


def _run(e, **kw):
    return run_thrust_simulation(ThrustSimulateInput(
        propellants=e["propellants"], mixture_ratio=e["mixture_ratio"], chamber_pressure_Pa=e["chamber_pressure_Pa"],
        area_ratio=e["area_ratio"], cycle=e["cycle"], thrust_N=e["thrust_N"], thrust_at=e["thrust_at"], **kw))


@pytest.mark.parametrize("e", ENGINES, ids=[e["id"] for e in ENGINES])
def test_build_checks_hold(e):
    """The checks the build asserted, re-read from the stored table: between the bounds; faster rates move towards
    shifting; zero rates reproduce flow frozen at the start state; the start point barely matters."""
    r = TABLE["engines"][e["id"]]
    assert r["isp_vac_frozen_s"] < r["isp_vac_finite_rate_15deg_s"] <= r["isp_vac_shifting_s"] + 1e-6
    assert 0 < r["phi_30deg"] <= r["phi_15deg"] <= 1.0 + 1e-6            # faster expansion freezes earlier
    assert r["check_fast_rates_x30_phi"] >= r["phi_15deg"] - 1e-3
    assert r["check_slow_rates_isp_s"] == pytest.approx(r["frozen_from_start_isp_s"], rel=1e-3)
    assert r["check_start_1p3_phi"] == pytest.approx(r["phi_15deg"], abs=5e-3)


@pytest.mark.parametrize("e", ENGINES, ids=[e["id"] for e in ENGINES])
def test_route_reports_estimate_between_this_models_bounds(e):
    c = _run(e).chamber
    f = c["finite_rate"]
    assert f["available"] and f["engine"] == e["id"]
    lo, hi = f["isp_vacuum_s_range"]
    assert c["isp_vacuum_frozen_s"] < lo <= hi <= c["isp_vacuum_s"]


def test_low_pressure_high_expansion_freezes_most():
    """RL10B-2 (4.4 MPa, area ratio 280) departs furthest from shifting equilibrium; the high-pressure engines stay
    within a few per cent of it."""
    phis = {k: v["phi_15deg"] for k, v in TABLE["engines"].items()}
    assert min(phis, key=phis.get) == "rl10b2"
    assert all(v > 0.97 for k, v in phis.items() if k != "rl10b2")


def test_console_slider_rounding_still_matches():
    e = ENGINES[0]
    assert finite_rate_estimate(e["propellants"], e["mixture_ratio"], e["chamber_pressure_Pa"] * 1.002,
                                e["area_ratio"] * 0.997, 430.0, 450.0)["available"] is True


def test_other_operating_points_get_no_estimate():
    e = ENGINES[0]
    assert finite_rate_estimate(e["propellants"], e["mixture_ratio"] + 0.1, e["chamber_pressure_Pa"],
                                e["area_ratio"], 430.0, 450.0)["available"] is False
