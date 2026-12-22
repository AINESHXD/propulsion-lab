"""Build the home page's 3D script and its saved solver output.

    python teardown/build_home.py            # solve, bundle, point portal.html at the new bundle
    node teardown/home-3d/stills.cjs         # then, with the site running: the fallback stills

Three engines from the viewers' galleries are solved here by the same functions the site serves, and the results are
committed as teardown/home-3d/solved.json. The bundle goes to app/static/home with a content hash in each file name.
"""

from __future__ import annotations

import inspect
import json
import os
import pathlib
import re
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from app import main as api  # noqa: E402

SKILL = pathlib.Path(os.environ.get("TEARDOWN_DIR", pathlib.Path.home() / ".claude" / "skills" / "teardown"))
OUT = ROOT / "app" / "static" / "home"
SOLVED = HERE / "home-3d" / "solved.json"
ENGINES = {"jet": ("jetlab", "cfm56", api.simulate_turbofan), "piston": ("pistonlab", "f136", api.piston_simulate),
           "rocket": ("thrustlab", "merlin1d", api.thrust_simulate)}


def _short(v):
    """Six significant figures: more than the drawing can show, and half the bytes."""

    if isinstance(v, float):
        return float(f"{v:.6g}")
    if isinstance(v, dict):
        return {k: _short(x) for k, x in v.items()}
    return [_short(x) for x in v] if isinstance(v, list) else v


def solve() -> dict:
    out = {}
    for key, (lab, gid, fn) in ENGINES.items():
        gallery = json.loads((HERE / f"{lab}-3d" / "gallery.json").read_text(encoding="utf-8"))
        g = next(x for x in gallery if x["id"] == gid)
        body = {**g["body"], **({"include_trace": True} if key == "piston" else {})}
        model = next(iter(inspect.get_annotations(fn, eval_str=True).values()))
        out[key] = {"id": gid, "family": g.get("family"), "engine": g, "hardware": g.get("hardware", {}), "input": body,
                    "output": _short(fn(model(**body)).model_dump(mode="json"))}
    return out


def main() -> None:
    SOLVED.write_text(json.dumps(solve(), separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.js"):
        old.unlink()
    subprocess.run(["node", str(HERE / "home-3d" / "build.mjs"), str(SKILL), str(OUT)], check=True)
    entry = next(OUT.glob("home-*.js")).name
    page = ROOT / "app" / "static" / "portal.html"
    html, n = re.subn(r"/lab/home/home-\w+\.js", f"/lab/home/{entry}", page.read_text(encoding="utf-8"))
    if n != 1:
        raise RuntimeError("portal.html does not name the home bundle once")
    page.write_text(html, encoding="utf-8", newline="\n")
    for f in sorted(OUT.glob("*.js")):
        print(f"{f.relative_to(ROOT)}  {f.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
