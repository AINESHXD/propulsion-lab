"""Write the home page's numbers, and the saved solver output its clips are filmed from.

    python teardown/build_home.py            # solve, save solved.json, fill portal.html
    node teardown/home-3d/film.cjs           # film the clips (needs a graphics card and Edge or Chrome); then run the first again

The three engines are solved here by the same functions the site serves. The home page itself has no 3D: it plays video of
the viewers' models, and its charts are drawn from the numbers this file writes into it. tests/test_home.py checks them.
"""

from __future__ import annotations

import inspect
import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from app import main as api  # noqa: E402
from app import benchmarks  # noqa: E402

PAGE = ROOT / "app" / "static" / "portal.html"
SOLVED = HERE / "home-3d" / "solved.json"
FILMED = HERE / "home-3d" / "film.json"
ENGINES = {"jet": ("jetlab", "cfm56", api.simulate_turbofan), "piston": ("pistonlab", "f136", api.piston_simulate),
           "rocket": ("thrustlab", "merlin1d", api.thrust_simulate)}


# where the film puts each solved station: its number in the solver, and the part between it and the next one
PLACES = {"Inlet": (0, "Inlet"), "Fan face": (2, "Fan"), "Core inlet": (13, "Compressor"), "Compressor exit": (3, "Combustor"), "Turbine inlet": (4, "HP turbine"),
          "LP turbine inlet": (45, "LP turbine"), "Turbine exit": (5, "Nozzle"), "Core nozzle exit": (9, "")}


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


def _percent(x: float) -> str:
    return f"{x:+.1f}%".replace("-", "\u2212")


def words(solved: dict) -> dict[str, str]:
    """Everything on the page that a solver produced. tests/test_home.py checks it against the solvers."""

    # the jet: the solved stations, and where the gas clip shows each of them
    table = solved["jet"]["output"]["station_table"].values()

    def number(s: dict) -> int:
        """The solver's station with this state. Where two share one, the names decide: the inlet and the fan face are 0 and 2."""
        same = [t["station"] for t in table if abs(t["stagnation_temperature_K"] - s["Tt"]) < 0.01 and abs(t["stagnation_pressure_Pa"] / s["Pt"] - 1) < 1e-4]
        return next((n for n in same if n == PLACES[s["label"]][0]), same[0])

    stations = [{"name": s["label"], "part": PLACES[s["label"]][1], "n": number(s), "x": s["x"], "T": round(s["Tt"], 1), "p": round(s["Pt"] / 1e5, 3)}
                for s in json.loads(FILMED.read_text(encoding="utf-8"))]
    # the piston engine: pressure against volume for the closed part of the cycle, every third degree
    trace = solved["piston"]["output"]["trace"]
    loop = [[round(p["theta_deg"], 1), round(p["volume_m3"] * 1e6, 1), round(p["pressure_Pa"] / 1e5, 2)] for p in trace[::2]]
    # the rocket: specific impulse on the way up
    climb = [[p["altitude_m"] / 1000, round(p["isp_s"], 1)] for p in solved["rocket"]["output"]["altitude_curve"] if p["altitude_m"] <= 40_000]
    # the comparisons come from the validation page's own records, so the two pages cannot quote different figures
    levels = [benchmarks.find(f"jet-tsfc-l{level}") for level in (0, 1)]
    jets = [[a["name"], round(a["percent"], 1), round(b["percent"], 1)] for a, b in zip(*(r["cases"] for r in levels))]
    rockets = [[c["name"], round(c["percent"], 1)] for c in benchmarks.find("rocket-isp-vacuum")["cases"]]
    data = {"stations": stations, "loop": loop, "climb": climb, "jets": jets, "rockets": rockets}
    rows = "".join(f"<tr><th scope=\"row\">{s['name']}</th><td>{s['T']:,.0f} K</td><td>{s['p']:.2f} bar</td></tr>" for s in stations)
    mean = [r["statistics"]["mape"] for r in levels]
    fuel, torque = (benchmarks.find(f"piston-gx160-{q}")["statistics"] for q in ("bsfc", "torque"))
    errors = [e for _, e in rockets]
    return {
        "data": f'<script type="application/json" id="data">{json.dumps(data, separators=(",", ":"))}</script>',
        "stations": f"<div class=\"away\"><table><caption>Total temperature and pressure at each solved station</caption><tbody>{rows}</tbody></table></div>",
        "jets": f"<b>{mean[0]:.0f}%</b> mean absolute percentage error with constant gas properties, <b>{mean[1]:.0f}%</b> with variable ones, over {len(jets)} certified turbofans.",
        "rockets": f"<b>{_percent(min(errors))} to {_percent(max(errors))}</b> on published vacuum specific impulse, over {len(rockets)} liquid engines.",
        "pistons": f"One engine so far, a Honda GX160 on ethanol at {fuel['evaluated']} measured points: fuel consumption reads <b>{fuel['mspe']:.0f}%</b> "
                   f"high on average and torque <b>{torque['mspe']:.0f}%</b> high. Nothing was adjusted to improve either.",
    }


def main() -> None:
    solved = solve()
    SOLVED.write_text(json.dumps(solved, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    html = PAGE.read_text(encoding="utf-8")
    for key, text in words(solved).items():
        html, n = re.subn(rf"<!--{key}-->.*?<!--/{key}-->", lambda _: f"<!--{key}-->{text}<!--/{key}-->", html, flags=re.S)
        if n != 1:
            raise RuntimeError(f"portal.html has no place for {key}")
    PAGE.write_text(html, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
