"""The home page: its 3D models are posed from what the solvers really return, and it is whole without them."""

from __future__ import annotations

import importlib.util
import json
import math
import re
from pathlib import Path

import pytest

from app.main import STATIC_PATH

ROOT = STATIC_PATH.parent.parent
HTML = (STATIC_PATH / "portal.html").read_text(encoding="utf-8")
SCENES = ("jet", "piston", "rocket")


def _solve() -> dict:
    spec = importlib.util.spec_from_file_location("build_home", ROOT / "teardown" / "build_home.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.solve()


def _same(a, b, where: str) -> None:
    if isinstance(a, dict):
        assert set(a) == set(b), where
        for k in a:
            _same(a[k], b[k], f"{where}.{k}")
    elif isinstance(a, list):
        assert len(a) == len(b), where
        for i, (x, y) in enumerate(zip(a, b)):
            _same(x, y, f"{where}[{i}]")
    elif isinstance(a, float) or isinstance(b, float):
        assert math.isclose(a, b, rel_tol=1e-4, abs_tol=1e-9), f"{where}: saved {a}, solver {b}"
    else:
        assert a == b, where


def test_saved_solver_output_is_what_the_solvers_return_now() -> None:
    saved = json.loads((ROOT / "teardown" / "home-3d" / "solved.json").read_text(encoding="utf-8"))
    _same(saved, json.loads(json.dumps(_solve())), "solved")


def test_the_page_names_a_bundle_that_exists_and_is_complete() -> None:
    home = STATIC_PATH / "home"
    entry = re.search(r"/lab/home/(home-\w+\.js)", HTML).group(1)
    todo, seen = [entry], set()
    while todo:
        name = todo.pop()
        if name in seen:
            continue
        seen.add(name)
        todo += re.findall(r'"\./([\w-]+\.js)"', (home / name).read_text(encoding="utf-8"))
    assert seen == {f.name for f in home.glob("*.js")}


@pytest.mark.parametrize("scene", SCENES)
def test_each_engine_has_a_light_still_for_devices_without_3d(scene: str) -> None:
    assert f'data-scene="{scene}"' in HTML
    for kind in ("wide", "tall", "entry-wide", "entry-tall"):
        assert f"/lab/home/{scene}-{kind}.webp" in HTML
        assert 5_000 < (STATIC_PATH / "home" / f"{scene}-{kind}.webp").stat().st_size < 120_000


def _module():
    spec = importlib.util.spec_from_file_location("build_home", ROOT / "teardown" / "build_home.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_every_number_on_the_page_is_the_solvers_own() -> None:
    mod = _module()
    for key, text in mod.words(mod.solve()).items():
        assert f"<!--{key}-->{text}<!--/{key}-->" in HTML, key


def test_the_story_is_whole_without_3d() -> None:
    story = HTML.split('data-scene="story"')[1].split("</section>")[0]
    for i in range(1, 5):
        assert f'data-ch="{i}"' in story
        for kind in ("wide", "tall"):
            assert f"/lab/home/story-{i}-{kind}.webp" in story
            assert 5_000 < (STATIC_PATH / "home" / f"story-{i}-{kind}.webp").stat().st_size < 120_000
    assert 'href="#labs"' in story and 'id="labs"' in HTML


def test_the_page_says_what_has_not_been_checked() -> None:
    proof = HTML.split("<!--proof-->")[1].split("<!--/proof-->")[0]
    assert "No measured engine yet" in proof and "in development" in proof


def test_the_entry_offers_all_three_labs() -> None:
    entry = HTML.split('data-scene="entry"')[1].split("</section>")[0]
    for href, scene in (("/lab/", "jet"), ("/piston/", "piston"), ("/thrust/", "rocket")):
        assert f'href="{href}" data-show="{scene}"' in entry
    assert "Rockets, in development" in entry


def test_3d_is_skipped_for_reduced_motion_and_data_saving() -> None:
    assert "prefers-reduced-motion: reduce" in HTML and "saveData" in HTML


def test_thrustlab_is_offered_as_unfinished_and_models_as_representative() -> None:
    rocket = HTML.split('data-scene="rocket"')[1].split("</section>")[0]
    assert "In development" in rocket and "illustration" in rocket
    assert HTML.count("geometry is representative") == 3
