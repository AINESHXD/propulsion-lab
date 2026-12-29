"""The engineering report: it opens as a PDF, prints the solver's own numbers, and refuses what it cannot solve."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import zlib
from pathlib import Path

import pytest
from fastapi import HTTPException

from app import main as api
from app import study_report

ROOT = Path(__file__).resolve().parent.parent
ENGINES = json.loads((ROOT / "app" / "static" / "ds" / "engines.json").read_text(encoding="utf-8"))


def _text(pdf: bytes) -> str:
    out = b"\n".join(zlib.decompress(m) for m in re.findall(rb"/FlateDecode >>\nstream\n(.*?)\nendstream", pdf, re.S))
    return " ".join(re.findall(r"\(((?:\\.|[^\\)])*)\) Tj", out.decode("cp1252")))


def _rocket(fn_presets, schema) -> dict:
    return {k: v for k, v in fn_presets()[0].items() if k in schema.model_fields}


CASES = [
    ("propulsion", "/simulate/turbofan", ENGINES["propulsion"]["cfm56"]["input"]),
    ("propulsion", "/simulate/turbojet", ENGINES["propulsion"]["j85"]["input"]),
    ("propulsion", "/simulate/scramjet", ENGINES["propulsion"]["scramjet"]["input"]),
    ("piston", "/piston/simulate", ENGINES["piston"]["f136"]["input"]),
    ("thrust", "/thrust/simulate", _rocket(api.thrust_presets, api.ThrustSimulateInput)),
    ("thrust", "/thrust/solid", _rocket(api.thrust_solid_presets, api.ThrustSolidInput)),
    ("thrust", "/thrust/hybrid", _rocket(api.thrust_hybrid_presets, api.ThrustHybridInput)),
    ("thrust", "/thrust/electric", _rocket(api.thrust_electric_presets, api.ThrustElectricInput)),
]


def _make(lab: str, route: str, body: dict, **study) -> bytes:
    return api.study_report(lab, api.ReportInput(route=route, input=body, engine="Test engine", study=study)).body


@pytest.mark.parametrize(("lab", "route", "body"), CASES, ids=[c[1] for c in CASES])
def test_every_family_has_a_report(lab: str, route: str, body: dict) -> None:
    pdf = _make(lab, route, body)
    assert pdf.startswith(b"%PDF-1.7") and pdf.rstrip().endswith(b"%%EOF")
    # every entry of the cross-reference table points at the object it names
    at = int(re.search(rb"startxref\n(\d+)", pdf)[1])
    for i, m in enumerate(re.finditer(rb"(\d{10}) 00000 n", pdf[at:]), 1):
        assert pdf[int(m[1]):].startswith(b"%d 0 obj" % i)
    text = _text(pdf)
    for must in ("Summary", "Inputs", "Results", "Limits", "How to repeat this", "Figure 1.", "Table 1."):
        assert must in text
    assert not re.search(r"\b(nan|inf|None)\b", text)


def test_the_printed_result_is_the_solvers() -> None:
    lab, route, body = CASES[0]
    r = api.simulate_turbofan(api.TurbofanInput(**body))
    assert study_report.sig(r.thrust_N / 1e3) in _text(_make(lab, route, body))


def test_what_the_reader_recorded_is_printed_and_empty_sections_are_not() -> None:
    lab, route, body = CASES[0]
    q = [{"id": "tsfc", "label": "TSFC", "value": 80.0, "unit": "kg/(kN h)"}]
    run = {"engine": "x", "fidelity": "Level 0", "solver": "0.2.0", "results": q}
    text = _text(_make(lab, route, body, question="Why?", runs=[{**run, "id": "a", "name": "Baseline"}, {**run, "id": "b", "name": "Second", "results": [{**q[0], "value": 88.0}]}],
                       references=[{"quantity": "tsfc", "label": "TSFC", "value": 80.0, "unit": "", "kind": "Measured", "source": "Some report, table 2"}]))
    assert "+10.00 %" in text and "Some report, table 2" in text and "Why?" in text
    assert "Conclusions" not in text
    assert "Comparison with reference values" not in _text(_make(lab, route, body))


def test_a_solver_of_another_laboratory_is_refused() -> None:
    with pytest.raises(HTTPException) as e:
        _make("piston", "/simulate/turbofan", {})
    assert e.value.status_code == 400


def test_an_input_outside_its_range_writes_no_report() -> None:
    with pytest.raises(HTTPException) as e:
        _make("propulsion", "/simulate/turbofan", {**CASES[0][2], "bypass_ratio": -4})
    assert e.value.status_code == 422


def test_a_model_out_of_its_range_says_so_first() -> None:
    lab, route, body = CASES[4]  # an RS-25 at sea level: the flow separates
    assert "Outside what the model covers" in _text(_make(lab, route, body))


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_the_report_and_the_source_cards_name_the_same_kind_of_number() -> None:
    js = "global.window={};require(process.argv[1]);const o={};for(const [l,i] of JSON.parse(process.argv[2]))o[i]=window.DASProvenance.of(l,i).kind;console.log(JSON.stringify(o))"
    fam = {"propulsion": "propulsion", "piston": "piston"}
    ids = [(fam.get(f, "thrust"), q[0]) for f, qs in study_report.QUANTITIES.items() for q in qs]
    got = json.loads(subprocess.run(["node", "-e", js, str(ROOT / "app" / "static" / "ds" / "provenance.js"), json.dumps(ids)], capture_output=True, text=True, check=True, timeout=60).stdout)
    assert got == {q[0]: q[5] for qs in study_report.QUANTITIES.values() for q in qs}


def test_a_report_only_quotes_comparisons_made_with_its_own_kind_of_engine() -> None:
    from pathlib import Path

    src = (Path(__file__).resolve().parent.parent / "app" / "study_report.py").read_text(encoding="utf-8")
    assert '"liquid": "rocket-isp"' in src
    from app import benchmarks

    ids = {r["id"] for r in benchmarks.saved()["records"]}
    for start in ("jet-tsfc", "rocket-isp", "piston", "rocket-other"):
        assert any(i.startswith(start) for i in ids), start


def test_large_values_are_printed_in_full_and_segments_have_units() -> None:
    from app.study_report import sig, split_unit

    assert sig(1.177079e9) == "1,177,100,000"
    assert split_unit("outer_diameter") == ("outer diameter", "m")
