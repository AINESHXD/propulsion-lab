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
from app.engine_core.validation import run_all, summarise  # noqa: E402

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


def words(solved: dict) -> dict[str, str]:
    """The page's numbers, written into it from the solvers' own results. tests/test_home.py checks them."""

    t = solved["jet"]["output"]["station_table"]
    gas = {k: f"{t[k]['stagnation_temperature_K']:,.0f} K, {t[k]['stagnation_pressure_Pa'] / 1e5:.{1 if t[k]['stagnation_pressure_Pa'] > 1e6 else 2}f} bar" for k in ("13", "3", "4", "5")}
    marks = [("fan", "Fan exit", "13"), ("compressor", "Compressor exit", "3"), ("combustor", "Turbine inlet", "4"), ("turbine", "LP turbine exit", "5")]
    lis = "".join(f'<li data-at="{at}"><b>{name}</b><span>{gas[k]}</span></li>' for at, name, k in marks)
    hot = (f"Air reaches the combustor at {gas['3'].replace(', ', ' and ')}. Fuel takes it to {t['4']['stagnation_temperature_K']:,.0f} K, "
           "and the high-pressure turbine behind it drives the compressor through the shaft they share.")
    jets = [summarise(run_all(level)) for level in (0, 1)]
    rockets = []
    for e in api.thrust_presets():
        pub = e.get("published_isp_vacuum_s")
        if pub:
            r = api.thrust_simulate(api.ThrustSimulateInput(**{k: v for k, v in e.items() if k in api.ThrustSimulateInput.model_fields}))
            rockets.append((r.isp_vacuum_s / pub - 1) * 100)
    signed = lambda x: f"{x:+.1f}%".replace("-", "\u2212")  # noqa: E731
    row = "<tr><th scope=\"row\">{}</th><td>{}</td><td>{}</td></tr>".format
    proof = ("<table class=\"proof\"><caption>What has been compared with published figures so far, and how far off it was. Nothing is tuned to an individual engine to improve these.</caption>"
             "<thead><tr><th scope=\"col\">Laboratory</th><th scope=\"col\">Compared with</th><th scope=\"col\">Result</th></tr></thead><tbody>"
             + row("PropulsionLab", f"Take-off fuel consumption of {jets[0]['count']} certified turbofans", f"Mean absolute error {jets[0]['mean_absolute_error_percent']:.0f}% with constant gas properties, {jets[1]['mean_absolute_error_percent']:.0f}% with variable ones. <a href=\"/validation/\">Every case</a>")
             + row("PistonLab", "No measured engine yet", "Checked for energy balance and convergence only")
             + row("ThrustLab, in development", f"Published vacuum specific impulse of {len(rockets)} liquid engines", f"Errors from {signed(min(rockets))} to {signed(max(rockets))}. <a href=\"/thrust/#validation\">Every engine</a>")
             + "</tbody></table>")
    return {"gas": f'<ul class="marks">{lis}</ul>', "hot": f"<p>{hot}</p>", "proof": proof}


def main() -> None:
    solved = solve()
    SOLVED.write_text(json.dumps(solved, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.js"):
        old.unlink()
    subprocess.run(["node", str(HERE / "home-3d" / "build.mjs"), str(SKILL), str(OUT)], check=True)
    entry = next(OUT.glob("home-*.js")).name
    page = ROOT / "app" / "static" / "portal.html"
    html, n = re.subn(r"/lab/home/home-\w+\.js", f"/lab/home/{entry}", page.read_text(encoding="utf-8"))
    if n != 1:
        raise RuntimeError("portal.html does not name the home bundle once")
    for key, text in words(solved).items():
        html, n = re.subn(rf"<!--{key}-->.*?<!--/{key}-->", lambda _: f"<!--{key}-->{text}<!--/{key}-->", html, flags=re.S)
        if n != 1:
            raise RuntimeError(f"portal.html has no place for {key}")
    page.write_text(html, encoding="utf-8", newline="\n")
    for f in sorted(OUT.glob("*.js")):
        print(f"{f.relative_to(ROOT)}  {f.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
