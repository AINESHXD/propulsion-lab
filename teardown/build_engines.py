"""Write app/static/ds/engines.json: every named engine a laboratory can open, with its complete solver input.

    python teardown/build_engines.py

The galleries of the 3D viewers and the ThrustLab presets are the source; the input is written out with the solver's defaults
filled in, so a link that opens an engine gives the same answer as the home page, the 3D viewer and the API.
tests/test_engines.py solves each one and compares.
"""

from __future__ import annotations

import inspect
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from app import main as api  # noqa: E402

OUT = HERE.parent / "app" / "static" / "ds" / "engines.json"


def _full(fn, body: dict) -> dict:
    model = next(iter(inspect.get_annotations(fn, eval_str=True).values()))
    return model(**{k: v for k, v in body.items() if k in model.model_fields}).model_dump(mode="json")


def _published(lab: str, id: str) -> list[str]:
    """The quantities the engine's reference note marks as published; every other figure is an estimate or a default."""

    f = HERE.parent / "refs" / f"{lab}-{id}.md"
    if not f.exists():
        return []
    return [m[0].strip() for m in re.findall(r"^\| ([^|]+?) \| ([^|]+?) \| (published[^|]*) \|$", f.read_text(encoding="utf-8"), re.M)]


def build() -> dict:
    def gallery(lab: str) -> list[dict]:
        return json.loads((HERE / f"{lab}-3d" / "gallery.json").read_text(encoding="utf-8"))

    jets = {g["id"]: {"name": g["name"], "about": g["sub"], "family": g["family"], "input": _full(getattr(api, f"simulate_{g['family']}"), g["body"]),
                      "published": _published("jet", g["id"]), "hardware": {k: v for k, v in g["hardware"].items() if k != "note"}} for g in gallery("jetlab")}
    pistons = {g["id"]: {"name": g["name"], "about": g["car"], "family": g["body"]["fuel"], "input": {**_full(api.piston_simulate, g["body"]), "include_trace": True},
                         "published": _published("piston", g["id"])} for g in gallery("pistonlab")}
    rockets = {g["id"]: {"name": g["name"], "about": g["sub"], "family": "liquid"} for g in gallery("thrustlab")}
    for kind in ("solid", "hybrid", "electric"):
        for p in getattr(api, f"thrust_{kind}_presets")():
            rockets[p["id"]] = {"name": p["name"], "about": {"solid": "Solid motor", "hybrid": "Hybrid motor", "electric": "Electric thruster"}[kind], "family": kind}
    return {"propulsion": jets, "piston": pistons, "thrust": rockets}


if __name__ == "__main__":
    OUT.write_text(json.dumps(build(), separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(OUT.stat().st_size // 1024, "KB")
