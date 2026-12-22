"""The ThrustLab 3D motors page (solid, hybrid, electric) and the contract it relies on.

Built from teardown/thrustlab-motors-3d (python teardown/build_thrustlab_motors_3d.py). The page posts each preset to
its ThrustLab route with only the input fields listed in main.js, so these check that every preset solves that way
and returns the fields the page poses the model from.
"""

from __future__ import annotations

import asyncio
import re
import types
from pathlib import Path

import pytest

from app.engine_core.rocket.gallery import ELECTRIC_THRUSTERS, HYBRID_MOTORS, SOLID_MOTORS
from app.main import cache_control, thrust_3d_motors, thrust_electric, thrust_hybrid, thrust_solid
from app.schemas_rocket import ThrustElectricInput, ThrustHybridInput, ThrustSolidInput

_ROOT = Path(__file__).resolve().parent.parent
_PAGE = _ROOT / "app" / "static" / "thrust" / "3d" / "motors" / "index.html"
_MAIN = (_ROOT / "teardown" / "thrustlab-motors-3d" / "main.js").read_text(encoding="utf-8")


def _keys(kind: str) -> list[str]:
    m = re.search(rf"  {kind}: \[([^\]]*)\]", _MAIN)
    assert m, kind
    return re.findall(r"'(\w+)'", m.group(1))


def _body(preset: dict, kind: str) -> dict:
    return {k: preset[k] for k in _keys(kind) if preset.get(k) is not None}


def test_the_route_serves_the_built_page() -> None:
    assert Path(thrust_3d_motors().path) == _PAGE
    html = _PAGE.read_text(encoding="utf-8")
    assert "<title>ThrustLab 3D motors" in html
    assert '<meta name="robots" content="noindex">' in html


@pytest.mark.parametrize("path", ["/thrust/3d/motors", "/thrust/3d/motors/"])
def test_the_page_is_never_cached_stale(path: str) -> None:
    request = types.SimpleNamespace(url=types.SimpleNamespace(path=path, query=""))
    response = types.SimpleNamespace(headers={})

    async def call_next(_req):  # noqa: ANN001 - test stub
        return response

    assert asyncio.run(cache_control(request, call_next)).headers["Cache-Control"] == "no-cache, must-revalidate"


def test_the_built_page_is_self_contained_and_small() -> None:
    html = _PAGE.read_text(encoding="utf-8")
    assert len(html.encode("utf-8")) < 1_000_000
    assert 'id="cover"' in html and 'Try again' in html  # never an empty screen
    assert "<script src=" not in html
    for route in ("/presets", "/thrust/"):
        assert route in html


@pytest.mark.parametrize("motor", SOLID_MOTORS, ids=[m["id"] for m in SOLID_MOTORS])
def test_every_solid_preset_solves_with_the_fields_the_page_sends(motor: dict) -> None:
    out = thrust_solid(ThrustSolidInput(**_body(motor, "solid")))
    assert out.burn_time_s > 0 and len(out.curve) > 10
    assert all(p.web_m >= 0 for p in out.curve)
    # the page draws the grain from the preset's segments, and poses the port from the curve's burned web
    assert max(p.web_m for p in out.curve) <= max(s["outer_diameter"] / 2 for s in motor["segments"]) + 1e-9
    # the plume's shape reads the exit Mach number and gamma
    assert out.exit_mach is not None and out.exit_mach > 1.0 and 1.0 < out.gamma < 1.67


@pytest.mark.parametrize("motor", HYBRID_MOTORS, ids=[m["id"] for m in HYBRID_MOTORS])
def test_every_hybrid_preset_solves_with_the_fields_the_page_sends(motor: dict) -> None:
    out = thrust_hybrid(ThrustHybridInput(**_body(motor, "hybrid")))
    assert out.burn_time_s > 0 and len(out.curve) > 10
    ports = [p.port_diameter_m for p in out.curve]
    assert ports[0] == pytest.approx(motor["port_diameter_m"])
    assert all(b >= a - 1e-12 for a, b in zip(ports, ports[1:]))     # the port only opens
    assert max(ports) <= motor["grain_outer_diameter_m"] + 1e-9
    # the plume reshapes each instant from the solved exit pressure, exit Mach number and chamber gamma
    for p in out.curve:
        assert p.exit_mach is not None and p.exit_mach > 1.0
        assert p.chamber_gamma is not None and 1.0 < p.chamber_gamma < 1.67
        assert p.exit_pressure_Pa > 0


@pytest.mark.parametrize("thruster", ELECTRIC_THRUSTERS, ids=[t["id"] for t in ELECTRIC_THRUSTERS])
def test_every_electric_preset_solves_with_the_fields_the_page_sends(thruster: dict) -> None:
    out = thrust_electric(ThrustElectricInput(**_body(thruster, "electric")))
    assert out.kind == thruster["kind"]
    assert out.thrust_N > 0 and out.power_W > 0 and len(out.sweep) > 2
