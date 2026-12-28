"""The home page: every number and film on it comes from the solvers, and it stays light."""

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
CLIPS = ("hero-wide", "hero-tall", "gas", "piston", "flow")
MB = 1024 * 1024


def _module():
    spec = importlib.util.spec_from_file_location("build_home", ROOT / "teardown" / "build_home.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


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
    _same(saved, json.loads(json.dumps(_module().solve())), "solved")


def test_every_number_on_the_page_is_the_solvers_own() -> None:
    mod = _module()
    for key, text in mod.words(mod.solve()).items():
        assert f"<!--{key}-->{text}<!--/{key}-->" in HTML, key


def test_the_charts_follow_the_stations_the_film_shows() -> None:
    """film.json says where each station falls across the film; its states must be the solver's, in order along the engine."""
    filmed = json.loads((ROOT / "teardown" / "home-3d" / "film.json").read_text(encoding="utf-8"))
    table = _module().solve()["jet"]["output"]["station_table"]
    solved = {(round(t["stagnation_temperature_K"], 2), round(t["stagnation_pressure_Pa"], -1)) for t in table.values()}
    xs = [s["x"] for s in filmed]
    assert xs == sorted(xs) and 0 < xs[0] and xs[-1] < 1
    for s in filmed:
        assert (round(s["Tt"], 2), round(s["Pt"], -1)) in solved, s["id"]


@pytest.mark.parametrize("clip", CLIPS)
def test_each_film_is_light_playable_and_has_its_first_frame_as_a_picture(clip: str) -> None:
    home = STATIC_PATH / "home"
    film = (home / f"{clip}.mp4").read_bytes()
    assert film[4:8] == b"ftyp" and b"avc1" in film[:2000]
    assert film.index(b"moov") < film.index(b"mdat"), "the index must come first, or playback waits for the whole file"
    assert len(film) < 5.2 * MB
    assert 5_000 < (home / f"{clip}.webp").stat().st_size < 80_000
    assert f"/lab/home/{clip}.webp?v=" in HTML


def test_the_page_runs_no_3d() -> None:
    assert not re.search(r"webgl|three\.js|<canvas|\.getContext", HTML, re.I)
    assert len(HTML.encode()) < 60_000


def test_every_picture_and_film_named_anywhere_exists_and_none_is_left_over() -> None:
    """The 3D viewers and the workspaces borrow pictures from this folder for their loading covers."""
    named = {f"{c}.{e}" for c in CLIPS for e in ("mp4", "webp")}
    for f in STATIC_PATH.rglob("*"):
        if f.suffix in {".html", ".js", ".css"}:
            named |= set(re.findall(r"/lab/home/([\w-]+\.\w+)", f.read_text(encoding="utf-8", errors="ignore")))
    assert named == {f.name for f in (STATIC_PATH / "home").iterdir()}


def test_versioned_films_are_cached_for_good() -> None:
    source = (ROOT / "app" / "main.py").read_text(encoding="utf-8")
    assert '"mp4"' in source.split('request.url.query.startswith("v=")')[1].split("immutable")[0]
    assert all("?v=" in u for u in re.findall(r"/lab/home/[^\"`\s]+", HTML))


def test_the_page_says_what_has_not_been_checked() -> None:
    assert "No measured engine yet" in HTML and "In development" in HTML
    assert "drawn, not solved" in HTML and HTML.count("geometry is representative") == 2


def test_the_entry_offers_all_three_labs() -> None:
    entry = HTML.split('data-scene="entry"')[1].split("</section>")[0]
    for href in ("/lab/", "/piston/", "/thrust/"):
        assert f'href="{href}"' in entry
    assert "Rockets, in development" in entry


def test_motion_can_be_stopped_and_starts_stopped_when_asked() -> None:
    assert "prefers-reduced-motion: reduce" in HTML and "saveData" in HTML and "Pause motion" in HTML


def test_thrustlab_is_offered_as_unfinished() -> None:
    rocket = HTML.split('data-scene="rocket"')[1].split("</section>")[0]
    assert "In development" in rocket and "still being extended" in rocket and "inviscid" in rocket
