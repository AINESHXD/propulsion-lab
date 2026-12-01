"""The ThrustLab HTTP surface: /thrust/simulate, /thrust/sweep, /thrust/propellants, /thrust/presets and the console page.

Handlers are called directly, as in the rest of the suite. The presets are run exactly as the console runs them (the
display keys stripped, the rest posted as a ThrustSimulateInput), so a gallery entry the API would reject fails here.
"""

from __future__ import annotations

import re

import pytest
from pydantic import ValidationError

from app.main import STATIC_PATH, thrust_lab, thrust_presets, thrust_propellants, thrust_simulate, thrust_sweep
from app.schemas_rocket import ALTITUDES_KM, ThrustSimulateInput, ThrustSweepInput

DISPLAY_KEYS = {"id", "name", "vehicle", "published_isp_vacuum_s", "published_isp_sea_level_s"}


def _inputs(engine: dict) -> ThrustSimulateInput:
    return ThrustSimulateInput(**{k: v for k, v in engine.items() if k not in DISPLAY_KEYS})


def test_catalogue_lists_pairs_ranges_and_cycles():
    cat = thrust_propellants()
    ids = {p["id"] for p in cat["pairs"]}
    assert {"LOX/LH2", "LOX/RP1", "LOX/LCH4"} <= ids and len(ids) == 7
    assert len(cat["cycles"]) == 6
    for p in cat["pairs"]:
        lo, hi = p["mixture_ratio"]
        assert 0 < lo < hi and p["oxidiser"] and p["fuel"]
    lo, hi = cat["chamber_pressure_MPa"]
    assert lo <= 0.5 and hi >= 30


def test_every_preset_is_valid_and_within_three_percent():
    presets = thrust_presets()
    assert len(presets) == 7 and len({e["id"] for e in presets}) == 7
    pairs = {p["id"] for p in thrust_propellants()["pairs"]}
    for e in presets:
        assert e["propellants"] in pairs
        r = thrust_simulate(_inputs(e))
        assert r.cycle is not None and r.cycle_error is None, e["id"]
        assert abs(r.isp_vacuum_s / e["published_isp_vacuum_s"] - 1) <= 0.03, e["id"]


def test_simulate_figures_are_consistent():
    r = thrust_simulate(ThrustSimulateInput())  # Merlin 1D defaults, sized at sea level
    assert r.thrust_sea_level_N == pytest.approx(845e3, rel=0.03)
    assert r.isp_vacuum_s > r.isp_sea_level_s > 0
    assert r.isp_here_s == pytest.approx(r.isp_sea_level_s)
    assert [p.altitude_m for p in r.altitude_curve] == [km * 1000.0 for km in ALTITUDES_KM]
    isp = [p.isp_s for p in r.altitude_curve]
    assert isp == sorted(isp) and isp[-1] == pytest.approx(r.isp_vacuum_s, rel=1e-3)
    # the engine figure includes the dumped gas-generator flow, so it sits below the chamber's own Isp
    assert r.mass_flow_kg_s > r.chamber["mass_flow_kg_s"]
    assert r.isp_vacuum_s < r.chamber["isp_vacuum_s"]


def test_altitude_moves_the_here_figures_only():
    ground = thrust_simulate(ThrustSimulateInput())
    high = thrust_simulate(ThrustSimulateInput(altitude_m=30_000))
    assert high.isp_here_s > ground.isp_here_s
    assert high.isp_vacuum_s == pytest.approx(ground.isp_vacuum_s)
    assert high.ambient_pressure_Pa < ground.ambient_pressure_Pa


def test_infeasible_cycle_reports_instead_of_failing():
    r = thrust_simulate(ThrustSimulateInput(propellants="LOX/LH2", mixture_ratio=5.88, chamber_pressure_Pa=30e6,
                                            area_ratio=285, cycle="expander", thrust_N=110e3, thrust_at="vacuum"))
    assert r.cycle is None and "cannot reach" in r.cycle_error
    assert r.isp_vacuum_s > 400  # the chamber and nozzle are still rated


def test_throat_diameter_overrides_thrust():
    p = ThrustSimulateInput(throat_diameter_m=0.2)
    assert p.thrust_N is None
    assert thrust_simulate(p).chamber["throat_diameter_m"] == pytest.approx(0.2)


@pytest.mark.parametrize("bad", [
    {"propellants": "LOX/unobtainium"},
    {"chamber_pressure_Pa": 50e6},
    {"area_ratio": 1.0},
    {"signal": {}},  # unknown keys are refused (the console once posted its abort signal)
])
def test_bad_inputs_are_refused(bad):
    with pytest.raises(ValidationError):
        ThrustSimulateInput(**bad)


def test_sweep_marks_out_of_range_points():
    s = thrust_sweep(ThrustSweepInput(parameter="mixture_ratio", values=[1.0, 2.0, 2.5, 3.0]))
    assert [p.ok for p in s.points] == [False, True, True, True]
    assert "outside the tabulated range" in s.points[0].error
    vac = [p.isp_vacuum_s for p in s.points[1:]]
    assert all(v > 250 for v in vac)


def test_console_page_is_served_and_wired():
    resp = thrust_lab()
    html = (STATIC_PATH / "thrust" / "index.html").read_text(encoding="utf-8")
    assert str(resp.path).endswith("index.html")
    assert '<meta name="robots" content="noindex"' in html  # until launch (THRUSTLAB_PLAN.md, phase 6)
    for ref in re.findall(r'(?:href|src)="/lab/(thrust/[^"?]+)', html):
        assert (STATIC_PATH / ref).is_file(), ref
    ids = set()
    for js in ("thrust.js", "solid.js", "hybrid.js", "electric.js"):
        ids |= set(re.findall(r'\$\("([A-Za-z0-9]+)"\)', (STATIC_PATH / "thrust" / js).read_text(encoding="utf-8")))
    missing = {i for i in ids if f'id="{i}"' not in html}
    assert not missing, missing
