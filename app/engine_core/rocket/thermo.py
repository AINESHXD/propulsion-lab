"""Propellant chemistry for ThrustLab, read from the tables scripts/build_rocket_tables.py writes with Cantera.

A table row is one propellant pair, mixture ratio (O/F) and chamber pressure: the equilibrium chamber state, and the
gas along a shifting-equilibrium isentropic expansion at fixed exit-to-chamber pressure ratios (temperature, mean
molar mass and enthalpy drop). Lookups interpolate linearly in O/F and in the logarithm of chamber pressure.
"""

from __future__ import annotations

import gzip
import json
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np

from app.engine_core.types import CycleCalculationError

R_UNIVERSAL = 8.314462618  # J/(mol K)
TABLES = Path(__file__).resolve().parent / "data" / "liquid_tables.json.gz"


@lru_cache(maxsize=1)
def tables() -> dict:
    with gzip.open(TABLES, "rt", encoding="utf-8") as fh:
        return json.load(fh)


def pairs() -> list[str]:
    return list(tables()["pairs"])


def reactant(key: str) -> dict:
    return tables()["reactants"][key]


@dataclass(frozen=True, slots=True)
class Expansion:
    """Chamber state and the gas along the expansion, at the pressure ratios ``pr`` (exit over chamber)."""

    pc_Pa: float
    T_chamber_K: float
    M_chamber: float  # kg/kmol
    gamma_chamber: float  # frozen cp/cv in the chamber
    pr: np.ndarray
    T: np.ndarray
    M: np.ndarray
    dh: np.ndarray  # enthalpy drop from the chamber, J/kg

    @property
    def pressure(self) -> np.ndarray:
        return self.pr * self.pc_Pa

    @property
    def density(self) -> np.ndarray:
        return self.pressure * (self.M / 1000.0) / (R_UNIVERSAL * self.T)

    @property
    def velocity(self) -> np.ndarray:
        return np.sqrt(2.0 * self.dh)


def _bracket(xs: list[float], x: float, what: str) -> tuple[int, float]:
    if not xs[0] - 1e-9 <= x <= xs[-1] + 1e-9:
        raise CycleCalculationError(f"{what} {x:g} is outside the tabulated range {xs[0]:g} to {xs[-1]:g}.")
    i = min(max(0, int(np.searchsorted(xs, x) - 1)), len(xs) - 2)
    return i, (x - xs[i]) / (xs[i + 1] - xs[i])


def expansion(pair: str, of: float, pc_Pa: float, frozen: bool = False) -> Expansion:
    """Interpolated chamber and expansion for a propellant pair at mixture ratio ``of`` and chamber pressure.

    ``frozen=True`` gives the frozen-composition expansion (the lower chemistry limit) instead of shifting equilibrium."""

    t = tables()
    if pair not in t["pairs"]:
        raise CycleCalculationError(f"Unknown propellant pair {pair!r}; choose one of {', '.join(t['pairs'])}.")
    p = t["pairs"][pair]
    i, u = _bracket(p["of"], of, f"{pair} mixture ratio O/F")
    lpc = [math.log(x) for x in t["pc_MPa"]]
    j, v = _bracket(lpc, math.log(pc_Pa / 1e6), "Chamber pressure (ln MPa)")

    def corner(a: int, b: int) -> tuple[np.ndarray, np.ndarray]:
        c = p["grid"][a][b]
        ch = c["chamber"]
        if frozen:
            if "frz" not in c:
                raise CycleCalculationError("These propellant tables have no frozen expansion; rebuild them.")
            f = np.array(c["frz"], dtype=float)
            ex = np.column_stack([f[:, 0], np.full(len(f), ch["M"]), f[:, 1]])
        else:
            ex = np.array(c["exp"], dtype=float)
        return np.array([ch["T"], ch["M"], ch["gamma"]]), ex

    (c00, e00), (c01, e01), (c10, e10), (c11, e11) = corner(i, j), corner(i, j + 1), corner(i + 1, j), corner(i + 1, j + 1)
    w = [(1 - u) * (1 - v), (1 - u) * v, u * (1 - v), u * v]
    ch = w[0] * c00 + w[1] * c01 + w[2] * c10 + w[3] * c11
    ex = w[0] * e00 + w[1] * e01 + w[2] * e10 + w[3] * e11
    return Expansion(pc_Pa, ch[0], ch[1], ch[2], np.array(t["pr"], dtype=float), ex[:, 0], ex[:, 1], ex[:, 2])
