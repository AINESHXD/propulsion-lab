"""The engines a link can open: ds/engines.json has to match the galleries, and its input has to give the gallery's answer."""

from __future__ import annotations

import inspect
import json
from pathlib import Path

import pytest

from app import main as api
from teardown import build_engines

ROOT = Path(__file__).resolve().parent.parent
ENGINES = json.loads((ROOT / "app" / "static" / "ds" / "engines.json").read_text(encoding="utf-8"))


def _solve(fn, body: dict) -> dict:
    model = next(iter(inspect.get_annotations(fn, eval_str=True).values()))
    return fn(model(**{k: v for k, v in body.items() if k in model.model_fields})).model_dump()


def _gallery(lab: str) -> list[dict]:
    return json.loads((ROOT / "teardown" / f"{lab}-3d" / "gallery.json").read_text(encoding="utf-8"))


def test_the_file_is_what_the_builder_writes() -> None:
    assert ENGINES == json.loads(json.dumps(build_engines.build()))


def test_ids_are_unique_across_the_laboratories() -> None:
    ids = [i for lab in ENGINES.values() for i in lab]
    assert len(ids) == len(set(ids))


@pytest.mark.parametrize("g", _gallery("jetlab"), ids=lambda g: g["id"])
def test_a_jet_opens_with_the_same_answer_as_the_3d_viewer(g: dict) -> None:
    fn = getattr(api, f"simulate_{g['family']}")
    assert _solve(fn, ENGINES["propulsion"][g["id"]]["input"])["thrust_N"] == _solve(fn, g["body"])["thrust_N"]


@pytest.mark.parametrize("g", _gallery("pistonlab"), ids=lambda g: g["id"])
def test_a_piston_engine_opens_with_the_same_answer_as_the_3d_viewer(g: dict) -> None:
    assert _solve(api.piston_simulate, ENGINES["piston"][g["id"]]["input"])["brake_power_W"] == _solve(api.piston_simulate, g["body"])["brake_power_W"]


def test_every_rocket_is_a_preset_the_laboratory_has() -> None:
    have = {p["id"] for f in (api.thrust_presets, api.thrust_solid_presets, api.thrust_hybrid_presets, api.thrust_electric_presets) for p in f()}
    assert set(ENGINES["thrust"]) <= have


def test_the_engine_script_comes_before_the_laboratory_it_opens() -> None:
    # Loaded later, the laboratory would solve its own starting engine first and the link would be lost.
    for page, own in (("index.html", "app.js"), ("piston/index.html", "piston.js"), ("thrust/index.html", "thrust/thrust.js")):
        html = (ROOT / "app" / "static" / page).read_text(encoding="utf-8")
        assert html.index("ds/engines.js") < html.rindex(own)
