"""Burned-gas dissociation for PistonLab at Level 2 (roadmap P2-10).

PistonLab's charge properties (`thermo.py`) are frozen: air plus the stoichiometric products of its gasoline, blended by
mass. Above about 2000 K real burned gas dissociates (CO, H2, OH, H, O, NO), absorbing energy and adding moles. The
table built by `scripts/build_piston_dissociation.py` (Cantera, GRI-Mech 3.0, TP equilibrium) gives the difference
between equilibrium and frozen gas at the same element mix, temperature and pressure:

    u = u_frozen(T, c) + du(T, p, c)          R = R_frozen(c) + dR(T, p, c)

with c the products' mass share, as in `thermo.py`. Only differences are tabulated, so the frozen model's datum and
the Wiebe heat release are untouched. Interpolation is trilinear in (c, T, ln p). Below 900 K the correction is taken
as zero (under 0.02 % of the sensible energy there, checked when the table is built); above 3500 K or outside the
tabulated pressures the call raises, never clamps.
"""

from __future__ import annotations

import bisect
import json
import math
from functools import lru_cache
from pathlib import Path

from app.engine_core.thermo.properties import ThermoRangeError

_PATH = Path(__file__).resolve().parent / "data" / "dissociation.json"


@lru_cache(maxsize=1)
def table() -> dict:
    d = json.loads(_PATH.read_text())
    d["lnp"] = [math.log(p) for p in d["p_Pa"]]
    return d


def _bracket(xs: list[float], x: float, what: str) -> tuple[int, float]:
    if not xs[0] <= x <= xs[-1]:
        raise ThermoRangeError(f"dissociation table: {what} {x:.6g} outside {xs[0]:.6g} to {xs[-1]:.6g}.")
    i = min(max(bisect.bisect_right(xs, x) - 1, 0), len(xs) - 2)
    return i, (x - xs[i]) / (xs[i + 1] - xs[i])


def correction(T: float, p: float, c: float) -> tuple[float, float]:
    """(du J/kg, dR J/(kg K)) at temperature T, pressure p, products mass share c."""
    d = table()
    if T < d["T_K"][0]:
        return 0.0, 0.0
    ic, fc = _bracket(d["c"], min(max(c, 0.0), 1.0), "products share")
    it, ft = _bracket(d["T_K"], T, "temperature (K)")
    ip, fp = _bracket(d["lnp"], math.log(p), "ln pressure (Pa)")
    out = []
    for key in ("du_J_kg", "dR_J_kgK"):
        a = d[key]
        v = 0.0
        for dc, wc in ((0, 1 - fc), (1, fc)):
            if wc == 0.0:
                continue
            for dt, wt in ((0, 1 - ft), (1, ft)):
                if wt == 0.0:
                    continue
                row = a[ic + dc][it + dt]
                v += wc * wt * ((1 - fp) * row[ip] + fp * row[ip + 1])
        out.append(v)
    return out[0], out[1]


__all__ = ["correction", "table"]
