"""The solvers' answers, frozen before the visualisation upgrade.

That programme changes how results are drawn, never what they are. This solves every engine in the three viewers'
galleries and every solid, hybrid and electric preset, and compares each number with the copy taken before the work
began. A deliberate physics change regenerates the file in its own commit:

    python tests/test_solver_freeze.py

The sentence saying what each model has been compared with is not an answer, and is left out of the comparison.
"""

from __future__ import annotations

import gzip
import inspect
import json
import math
from pathlib import Path

import pytest

from app import main as api

ROOT = Path(__file__).resolve().parent.parent
FROZEN = Path(__file__).resolve().parent / "fixtures" / "solver_freeze.json.gz"
REL_TOL = 1e-9


def _call(fn, body: dict):
    model = next(iter(inspect.get_annotations(fn, eval_str=True).values()))
    out = fn(model(**body))
    return json.loads(json.dumps(out.model_dump(mode="json") if hasattr(out, "model_dump") else out))


def cases() -> dict:
    """name -> (function, inputs)"""

    out = {}
    for lab in ("jetlab", "pistonlab", "thrustlab"):
        for g in json.loads((ROOT / "teardown" / f"{lab}-3d" / "gallery.json").read_text(encoding="utf-8")):
            fn = (getattr(api, f"simulate_{g['family']}") if lab == "jetlab"
                  else api.piston_simulate if lab == "pistonlab" else api.thrust_simulate)
            out[f"{lab}/{g['id']}"] = (fn, g["body"])
    for kind in ("solid", "hybrid", "electric"):
        fn = getattr(api, f"thrust_{kind}")
        model = next(iter(inspect.get_annotations(fn, eval_str=True).values()))
        for g in getattr(api, f"thrust_{kind}_presets")():
            out[f"thrustlab/{kind}/{g['id']}"] = (fn, {k: v for k, v in g.items() if k in model.model_fields})
    return out


CASES = cases()


@pytest.fixture(scope="module")
def frozen() -> dict:
    return json.loads(gzip.decompress(FROZEN.read_bytes()))


def _diff(a, b, where: str) -> list[str]:
    if isinstance(a, dict) and isinstance(b, dict):
        return [f"{where}: {set(a) ^ set(b)}"] * (set(a) != set(b)) + [d for k in (a.keys() & b.keys()) - {"validation"} for d in _diff(a[k], b[k], f"{where}.{k}")]
    if isinstance(a, list) and isinstance(b, list):
        return [f"{where}: length"] if len(a) != len(b) else [d for i, (x, y) in enumerate(zip(a, b)) for d in _diff(x, y, f"{where}[{i}]")]
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool):
        return [] if math.isclose(a, b, rel_tol=REL_TOL, abs_tol=1e-12) else [f"{where}: was {a}, now {b}"]
    return [] if a == b else [f"{where}: was {a!r}, now {b!r}"]


@pytest.mark.parametrize("name", CASES)
def test_same_inputs_give_the_same_answer_as_before(name: str, frozen: dict) -> None:
    fn, body = CASES[name]
    assert frozen[name]["input"] == body
    assert _diff(frozen[name]["output"], _call(fn, body), name)[:5] == []


if __name__ == "__main__":
    FROZEN.parent.mkdir(exist_ok=True)
    data = {n: {"input": b, "output": _call(f, b)} for n, (f, b) in CASES.items()}
    FROZEN.write_bytes(gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0))
    print(len(data), "engines", FROZEN.stat().st_size // 1024, "KB")
