"""Build the ThrustLab 3D motors page (solid, hybrid, electric) with the teardown skill and drop it into the site.

    python teardown/build_thrustlab_motors_3d.py

Needs Node and the teardown skill (github.com/elvarofficial/teardown) installed at
~/.claude/skills/teardown, or TEARDOWN_DIR pointing at it. The output is one
self-contained HTML file (three.js inlined), committed as
app/static/thrust/3d/motors/index.html so the site itself stays buildless.
"""

from __future__ import annotations

import json
import os
import pathlib
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(HERE))
import page_assets  # noqa: E402
from app import seo  # noqa: E402

SKILL = pathlib.Path(os.environ.get("TEARDOWN_DIR", pathlib.Path.home() / ".claude" / "skills" / "teardown"))
OUT = ROOT / "app" / "static" / "thrust" / "3d" / "motors" / "index.html"
TITLE = 'ThrustLab 3D motors: solid, hybrid and electric thrusters in cutaway | DAS LABS'
DESCRIPTION = 'Interactive 3D solid rocket motors, hybrid motors and electric thrusters: the grain burns back along the ThrustLab solver\'s burn, the hybrid port opens with the solved regression, and the plume follows the solved thrust.'
NOSCRIPT = seo.noscript('Rocket motors in 3D', 'Cutaway 3D models of solid and hybrid rocket motors and Hall and gridded ion thrusters, posed from the ThrustLab solvers.',
                        [(n, None) for n in ('Shuttle SRB (RSRM)', '54 mm APCP', '38 mm KNSU', 'N2O / HTPB hybrid', 'N2O / paraffin hybrid', 'NSTAR', 'NEXT', 'SPT-100', 'PPS-5000')])


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["node", str(SKILL / "sims" / "build.mjs"), str(HERE / "thrustlab-motors-3d")], cwd=tmp, check=True)
        html = (pathlib.Path(tmp) / "teardown-out" / "dist" / "thrustlab-motors-3d.html").read_text(encoding="utf-8")
    head = seo.head_tags('/thrust/3d/motors/', TITLE, DESCRIPTION, 'pistonlab-3d.jpg', indent="",
                         jsonld=seo.web_app('ThrustLab 3D motors', '/thrust/3d/motors/'))
    # in development: out of search until launch (THRUSTLAB_PLAN.md, phase 6)
    head += '\n<meta name="robots" content="noindex">'
    head += '\n<link rel="icon" href="/lab/favicon.ico">'
    html = html.replace("<body>", "<body>\n" + NOSCRIPT, 1)
    html = page_assets.cover(html, "/lab/assets/motors-3d.webp?v=1", "A solid rocket motor cut open", "ThrustLab", "/thrust/")
    html = html.replace("<title>thrustlab-motors-3d</title>", head, 1)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    html = page_assets.finish(html)
    OUT.write_text(html, encoding="utf-8", newline="\n")
    print(f"{OUT.relative_to(ROOT)}  {len(html) // 1024} KB")


if __name__ == "__main__":
    main()
