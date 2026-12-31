"""The lit engine cutaway shows the solved cycle, not an effect.

The flame is a sphere about the plug, cut by the cylinder. Its size must give
back the burned volume the solver found, and its glow must follow the solved
temperature. Both are plain functions in engine-view.js, run here under node.
"""

from __future__ import annotations

import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest

PISTON = Path(__file__).resolve().parent.parent / "app" / "static" / "piston"
VIEW = PISTON / "engine-view.js"

needs_node = pytest.mark.skipif(not shutil.which("node"), reason="needs node")


def _node(expression: str):
    js = VIEW.read_text(encoding="utf-8") + f"\nconsole.log(JSON.stringify({expression}));"
    run = subprocess.run(["node", "--input-type=module", "-"], input=js, capture_output=True, text=True, encoding="utf-8", check=True, timeout=60)
    return json.loads(run.stdout)


def _filled(r: float, h: float, n: int = 20000) -> float:
    """Fraction of a cylinder (radius 1, height h) inside a sphere at the middle
    of its top, summed slice by slice, independently of the closed form."""
    dy = h / n
    return sum(min(max(r * r - ((i + 0.5) * dy) ** 2, 0.0), 1.0) for i in range(n)) * dy / h


@needs_node
def test_flame_encloses_the_solved_burned_volume() -> None:
    cases = [(f, h) for h in (0.08, 0.21, 0.6, 1.8) for f in (0.02, 0.3, 0.7, 0.95)]
    radii = _node(f"{json.dumps(cases)}.map(([f, h]) => flameRadius(f, h))")
    for (f, h), r in zip(cases, radii):
        assert math.isclose(_filled(r, h), f, abs_tol=2e-3), (f, h, r)


@needs_node
def test_no_burned_gas_means_no_flame_and_all_burned_fills_the_chamber() -> None:
    none, full = _node("[flameRadius(0, 0.3), flameRadius(1, 0.3)]")
    assert none == 0
    assert full >= math.hypot(1, 0.3)


@needs_node
def test_glow_rises_with_temperature_and_density() -> None:
    cold, warm, hot, thin, nothing = _node("[burnedGlow(1500, 6e6), burnedGlow(2200, 6e6), burnedGlow(2700, 6e6), burnedGlow(2700, 6e5), burnedGlow(NaN, 6e6)]")
    assert 0 < cold < warm < hot
    assert thin < hot
    assert nothing == 0


def test_view_is_fed_from_the_solver_trace() -> None:
    src = (PISTON / "piston.js").read_text(encoding="utf-8")
    state = src[src.index("function engineState(") : src.index("function drawLitEngine(")]
    for quantity in ("burned_volume_fraction", "burned_temperature_K", "pressure_Pa", "temperature_K"):
        assert quantity in state
    # and the plain drawing is still there for a machine that cannot run it
    assert "if (drawLitEngine(ctx, w, h)) { drawEngineReadout(ctx, w, h); return; }" in src
    assert "drawTwoZoneCharge" in src


def test_every_uniform_is_declared_and_set() -> None:
    src = VIEW.read_text(encoding="utf-8")
    declared = {n.strip() for line in re.findall(r"uniform \w+ ([^;]+);", src) for n in line.split(",")}
    listed = set(re.findall(r'"(u[A-Z]\w*)"', src[src.index("const NAMES") : src.index("];", src.index("const NAMES"))]))
    assert declared == listed
