"""What the laboratories lean on besides their own scripts: the engine stills, the sections and the table tools."""

import json
from pathlib import Path

import pytest

STATIC = Path(__file__).resolve().parent.parent / "app" / "static"
ENGINES = json.loads((STATIC / "ds" / "engines.json").read_text(encoding="utf-8"))
LABS = {"propulsion": "index.html", "piston": "piston/index.html", "thrust": "thrust/index.html"}


def test_every_engine_has_its_own_still_for_a_browser_without_3d() -> None:
    ids = {i for lab in ENGINES.values() for i in lab}
    stills = {p.stem: p.stat().st_size for p in (STATIC / "previews").glob("*.webp")}
    assert set(stills) == ids
    assert max(stills.values()) < 90_000
    assert not list((STATIC / "previews").glob("*.png"))


def test_every_jet_carries_the_hardware_its_section_is_drawn_from() -> None:
    for name, e in ENGINES["propulsion"].items():
        assert e["hardware"], name
        if e["family"] in ("turbofan", "turbojet"):
            assert {"hpc", "hpt"} <= set(e["hardware"]), name


def test_the_section_says_it_is_representative_and_not_to_scale() -> None:
    assert "Representative geometry, not to scale." in (STATIC / "app.js").read_text(encoding="utf-8")
    assert "representative geometry" in (STATIC / "ds" / "schematic.js").read_text(encoding="utf-8")


@pytest.mark.parametrize("lab", LABS)
def test_each_laboratory_loads_the_shared_tools_after_its_workspace(lab: str) -> None:
    html = (STATIC / LABS[lab]).read_text(encoding="utf-8")
    order = [html.index(f"/lab/ds/{f}") for f in ("engines.js", "workspace.js", f"lab-{lab}.js", "tables.js")]
    assert order == sorted(order)


def test_a_flow_that_is_still_starting_quotes_no_thrust() -> None:
    for f in ("thrust.js", "nozzle-cfd.js"):
        js = (STATIC / "thrust" / f).read_text(encoding="utf-8")
        assert js.count('!steady ? "not steady yet"') == 2, f


def test_a_drawn_plume_is_never_called_solved() -> None:
    html = (STATIC / "thrust" / "index.html").read_text(encoding="utf-8")
    assert '<h2 id="flowHead">Exhaust plume, drawn</h2>' in html
    assert "An illustration: the nozzle follows the solved dimensions" in html


def test_no_script_reads_the_oldest_of_several_visibility_notices() -> None:
    """They arrive in batches on a busy page, and only the last one is true now: the live flow never started otherwise."""
    for f in ("thrust/cfd.js", "thrust/plume.js", "thrust/thrust.js", "piston/piston.js"):
        js = (STATIC / f).read_text(encoding="utf-8")
        assert "en[0].isIntersecting" not in js and "entries[0].isIntersecting" not in js, f
