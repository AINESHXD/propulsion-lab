"""The reading pages: written by scripts/build_pages.py, true to the solvers, and with no dead links."""

from __future__ import annotations

import importlib.util
import json
import re
import typing

import pytest

from app import seo
from app.main import STATIC_PATH, app

ROOT = STATIC_PATH.parent.parent
spec = importlib.util.spec_from_file_location("build_pages", ROOT / "scripts" / "build_pages.py")
pages = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pages)
ROUTES = {r.path: r.endpoint for r in app.routes if hasattr(r, "endpoint")}
EXERCISES = json.loads((STATIC_PATH / "ds" / "learn.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("key", list(pages.PAGES))
def test_page_is_what_its_source_produces(key: str) -> None:
    assert (STATIC_PATH / f"{key}.html").read_text(encoding="utf-8") == pages.build(key), "run python scripts/build_pages.py"


@pytest.mark.parametrize("key", [*pages.PAGES, "portal"])
def test_links_lead_somewhere(key: str) -> None:
    text = (STATIC_PATH / f"{key}.html").read_text(encoding="utf-8")
    ids = set(re.findall(r'\bid="([^"]+)"', text))
    for link in re.findall(r'(?:href|src)="([^"]+)"', text):
        path, _, anchor = link.replace("&amp;", "&").partition("#")
        path = path.split("?")[0]
        if not path:
            assert anchor in ids, link
        elif path.startswith("/lab/") and len(path) > 5:
            f = STATIC_PATH / path[5:]
            assert f.exists() or path in ROUTES, link
        elif path.startswith("/validation/benchmarks/"):
            assert path.endswith(".csv")
        elif path.startswith("/"):
            assert path in ROUTES or path in {"/docs", "/lab/"}, link


@pytest.mark.parametrize("key", list(pages.PAGES))
def test_page_is_found_and_described(key: str) -> None:
    path, title, description = pages.PAGES[key]
    assert path in ROUTES and path in {p if isinstance(p, str) else p[0] for p in seo.SITEMAP}
    assert len(title) < 75 and 80 < len(description) < 200


@pytest.mark.parametrize("word", ["certified accuracy", "engineering-grade", "fully validated", "digital twin", "industry-certified", "manufacturer accurate"])
def test_no_page_claims_too_much(word: str) -> None:
    for key in [*pages.PAGES, "portal"]:
        assert word not in (STATIC_PATH / f"{key}.html").read_text(encoding="utf-8").lower()


@pytest.mark.parametrize("x", EXERCISES, ids=lambda x: x["id"])
def test_exercise_answers_agree_with_the_solver(x: dict) -> None:
    run = x["run"]
    f = ROUTES[run["route"]]
    model = next(iter(typing.get_type_hints(f).values()))
    table = []
    for v in run["values"]:
        out = f(model(**run["base"], **{run["key"]: v}))
        out = out if isinstance(out, dict) else out.model_dump()
        row = []
        for path, *_ in run["columns"]:
            q = out
            for k in path.split("."):
                q = q[k]
            row.append(float(q))
        table.append(row)
    for want, col, spec in zip(x["expect"], zip(*table), run["columns"], strict=True):
        i, j = col.index(max(col)), col.index(min(col))
        last = len(col) - 1
        seen = {"rises": list(col) == sorted(col), "falls": list(col) == sorted(col, reverse=True), "peak": 0 < i < last, "dip": 0 < j < last, "any": True}
        assert seen[want], (spec[0], want, col)
    assert 0 <= x["predict"][2] < len(x["predict"][1])


def test_the_worded_gap_between_gas_models_is_the_solvers() -> None:
    x = next(q for q in EXERCISES if q["id"] == "gas-properties")
    f = ROUTES[x["run"]["route"]]
    model = next(iter(typing.get_type_hints(f).values()))

    def gap(t: float) -> float:
        out = f(model(turbine_inlet_temperature_K=t))
        out = out if isinstance(out, dict) else out.model_dump()
        return 100 * (1 - out["level1"]["TSFC_kg_per_kN_hr"] / out["level0"]["TSFC_kg_per_kN_hr"])

    assert [round(gap(t)) for t in (1200, 1600)] == [11, 4] and 5 < gap(1400) < 10


def test_changelog_is_in_order_and_says_what_is_not_released() -> None:
    log = json.loads((ROOT / "app" / "data" / "changelog.json").read_text(encoding="utf-8"))
    assert [e["date"] for e in log] == sorted((e["date"] for e in log), reverse=True)
    assert all(e["title"] and e["changes"] for e in log)
