"""The ThrustLab 3D page and the contract it relies on.

Built from teardown/thrustlab-3d with the teardown skill (python teardown/build_thrustlab_3d.py), so these check what
ships rather than run a browser: that it is served and never cached stale, small enough for link previews, kept out of
search until launch, and that every gallery engine is one of ThrustLab's validated engines and solves through the
endpoint the page calls, with the cycle the 3D layout draws.
"""

from __future__ import annotations

import asyncio
import json
import types
from pathlib import Path

import pytest

from app.engine_core.rocket.gallery import ENGINES
from app.main import cache_control, thrust_3d, thrust_simulate
from app.schemas_rocket import ThrustSimulateInput

_ROOT = Path(__file__).resolve().parent.parent
_PAGE = _ROOT / "app" / "static" / "thrust" / "3d" / "index.html"
_GALLERY = json.loads((_ROOT / "teardown" / "thrustlab-3d" / "gallery.json").read_text(encoding="utf-8"))
_ENGINES = {e["id"]: e for e in ENGINES}
_FAMILY = {"gas_generator": {"gas_generator"}, "staged": {"staged_fuel_rich", "staged_ox_rich"}, "full_flow": {"full_flow"}, "expander": {"expander"}}


def test_the_route_serves_the_built_page() -> None:
    assert Path(thrust_3d().path) == _PAGE
    html = _PAGE.read_text(encoding="utf-8")
    assert "<title>ThrustLab 3D" in html
    assert '<meta name="robots" content="noindex">' in html  # until launch (THRUSTLAB_PLAN.md, phase 6)


@pytest.mark.parametrize("path", ["/thrust/3d", "/thrust/3d/"])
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
    assert "/thrust/simulate" in html


def test_the_gallery_is_thrustlabs_validated_set() -> None:
    assert {g["id"] for g in _GALLERY} == set(_ENGINES)


@pytest.mark.parametrize("engine", _GALLERY, ids=[g["id"] for g in _GALLERY])
def test_every_engine_matches_the_console_and_solves_with_its_cycle(engine: dict) -> None:
    ref = _ENGINES[engine["id"]]
    body = engine["body"]
    for k in ("propellants", "mixture_ratio", "chamber_pressure_Pa", "area_ratio", "cycle", "thrust_N", "thrust_at"):
        assert body[k] == ref[k], k
    assert body["cycle"] in _FAMILY[engine["family"]]
    out = thrust_simulate(ThrustSimulateInput(**body))
    assert out.cycle is not None and out.cycle_error is None
    hw = engine["hardware"]
    assert hw["turbopumps"] and all(t["rpm"] > 0 for t in hw["turbopumps"])
    pumps = {p for t in hw["turbopumps"] for p in t["pumps"]}
    assert pumps == {"ox", "fuel"}
    assert len(out.cycle["turbines"]) == (2 if body["cycle"] == "full_flow" else 1)
    if body["cycle"].startswith("staged") or body["cycle"] == "full_flow":
        assert hw.get("preburners")
