"""Build the ThrustLab 3D page with the teardown skill and drop it into the site.

    python teardown/build_thrustlab_3d.py

Needs Node and the teardown skill (github.com/elvarofficial/teardown) installed at
~/.claude/skills/teardown, or TEARDOWN_DIR pointing at it. The output is one
self-contained HTML file (three.js inlined), committed as
app/static/thrust/3d/index.html so the site itself stays buildless.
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
OUT = ROOT / "app" / "static" / "thrust" / "3d" / "index.html"
TITLE = 'ThrustLab 3D: interactive rocket engine cutaways, from Merlin and F-1 to RS-25 and Raptor | DAS LABS'
DESCRIPTION = 'Free interactive 3D rocket engines: Merlin 1D, F-1, RS-25, RD-180, Raptor 2, RL10 and Vulcain 2 in cutaway, sized and driven by the ThrustLab solver, with turbopumps, injectors and the plume.'
GALLERY = json.loads((HERE / 'thrustlab-3d' / "gallery.json").read_text(encoding="utf-8"))
NOSCRIPT = seo.noscript('Rocket engines in 3D', 'Cutaway 3D models of real liquid rocket engines that run in your browser. The ThrustLab solver sizes the throat and bell and balances the turbopumps for each engine cycle; the pumps turn at their own speeds, the gas moves at the solved velocities, and the plume follows the exit and outside pressures.',
                        [(g["name"], None) for g in GALLERY])


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["node", str(SKILL / "sims" / "build.mjs"), str(HERE / "thrustlab-3d")], cwd=tmp, check=True)
        html = (pathlib.Path(tmp) / "teardown-out" / "dist" / "thrustlab-3d.html").read_text(encoding="utf-8")
    head = seo.head_tags('/thrust/3d/', TITLE, DESCRIPTION, 'pistonlab-3d.jpg', indent="",
                         jsonld=seo.web_app('ThrustLab 3D', '/thrust/3d/'))
    # in development: out of search until launch (THRUSTLAB_PLAN.md, phase 6)
    head += '\n<meta name="robots" content="noindex">'
    head += '\n<link rel="icon" href="/lab/favicon.ico">'
    html = html.replace("<body>", "<body>\n" + NOSCRIPT, 1)
    html = page_assets.cover(html, "/lab/home/rocket-wide.webp?v=3", "A liquid rocket engine", "ThrustLab", "/thrust/")
    html = html.replace("<title>thrustlab-3d</title>", head, 1)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    html = page_assets.finish(html)
    OUT.write_text(html, encoding="utf-8", newline="\n")
    print(f"{OUT.relative_to(ROOT)}  {len(html) // 1024} KB")


if __name__ == "__main__":
    main()
