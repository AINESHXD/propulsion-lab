"""Solid rocket motor ballistics (app/engine_core/rocket/solid.py) and its API.

The Shuttle RSRM is checked against its published figures. Its bores and segment inhibitors were fitted within the
real layout to its burn time and peak pressure, so the independent checks are the delivered Isp, peak thrust,
propellant mass and impulse. The rest checks the physics the march rests on.
"""

from __future__ import annotations

import math

import pytest

from app.engine_core.rocket.gallery import SOLID_MOTORS
from app.engine_core.rocket.solid import PROPELLANTS, Segment, impulse_class, solid_motor, thrust_coefficient
from app.main import thrust_solid, thrust_solid_presets, thrust_solid_propellants
from app.schemas_rocket import ThrustSolidInput

_RSRM = next(g for g in SOLID_MOTORS if g["id"] == "rsrm")


def _run(g, **kw):
    return solid_motor(g["propellant"], [Segment(**s) for s in g["segments"]], g["throat_diameter_m"], g["area_ratio"],
                       divergence=g.get("divergence"), **kw)


@pytest.mark.parametrize("key,tol", [("burn_time_s", 0.03), ("peak_pressure_Pa", 0.05), ("propellant_mass_kg", 0.03),
                                     ("peak_thrust_N", 0.05), ("total_impulse_vacuum_Ns", 0.05)])
def test_rsrm_matches_published(key, tol):
    m = _run(_RSRM)
    assert m[key] == pytest.approx(_RSRM["published"][key], rel=tol)


def test_rsrm_isp():
    m = _run(_RSRM)
    assert m["isp_vacuum_s"] == pytest.approx(268.6, rel=0.02)
    assert m["isp_s"] == pytest.approx(242.0, rel=0.03)


def test_pressure_follows_the_mass_balance():
    # Pc = (rho r_ref p_ref^-n c* Kn)^(1/(1-n)): doubling Kn raises Pc by 2^(1/(1-n))
    seg = lambda: [Segment("endburner", 0.05, 0.1)]  # noqa: E731
    a = solid_motor("APCP", seg(), 0.01, 5)["peak_pressure_Pa"]
    b = solid_motor("APCP", seg(), 0.01 / math.sqrt(2), 5)["peak_pressure_Pa"]
    assert b / a == pytest.approx(2 ** (1 / (1 - PROPELLANTS["APCP"].n)), rel=1e-6)


def test_end_burner_is_neutral_and_burns_its_length():
    m = solid_motor("KNSU", [Segment("endburner", 0.03, 0.05)], 0.005, 4)
    ps = [p["chamber_pressure_Pa"] for p in m["curve"] if p["thrust_N"] > 0]
    assert max(ps) == pytest.approx(min(ps), rel=1e-9)
    r = PROPELLANTS["KNSU"].r_ref * (ps[0] / PROPELLANTS["KNSU"].p_ref) ** PROPELLANTS["KNSU"].n
    assert m["burn_time_s"] == pytest.approx(0.05 / r, rel=1e-3)


def test_star_burns_back_to_a_circle():
    # a star's port area at zero web is the star; once burned to the valley web it covers the whole circle
    s = Segment("star", 0.2, 1.0, points=6, star_outer=0.07, star_inner=0.03, inhibit_ends=True)
    ws, area, _ = s._star()
    assert area[0] < area[-1] <= math.pi * 0.1 ** 2 * 1.01
    assert s.burning_area(0.0) > 2 * math.pi * 0.03 * 1.0   # a star has more perimeter than its valley circle
    assert s.burning_area(s.web()) == 0.0


def test_cf_and_impulse_class():
    cf, pr = thrust_coefficient(1.2, 1.0, 5e6, 0.0)
    assert pr == pytest.approx((2 / 2.2) ** (1.2 / 0.2), rel=1e-6)
    assert impulse_class(2.0) == "A" and impulse_class(1200) == "J" and impulse_class(291) == "H"


def test_api_presets_solve_and_bad_grains_are_refused():
    assert {p["id"] for p in thrust_solid_presets()} == {"rsrm", "apcp54", "knsu38"}
    assert {p["id"] for p in thrust_solid_propellants()["propellants"]} == {"PBAN", "APCP", "KNSU"}
    for g in thrust_solid_presets():
        out = thrust_solid(ThrustSolidInput(propellant=g["propellant"], segments=g["segments"], throat_diameter_m=g["throat_diameter_m"],
                                            area_ratio=g["area_ratio"], divergence=g.get("divergence")))
        assert out.burn_time_s > 0 and out.total_impulse_Ns > 0 and len(out.curve) > 10
    with pytest.raises(ValueError):
        ThrustSolidInput(segments=[dict(kind="bates", outer_diameter=0.05, length=0.1, core_diameter=0.06)], throat_diameter_m=0.01)
    with pytest.raises(ValueError):
        ThrustSolidInput(segments=[dict(kind="bates", outer_diameter=0.05, length=0.1, core_diameter=0.02)], throat_diameter_m=0.06)
