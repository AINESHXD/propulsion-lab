"""One property interface for the three divisions (roadmap P2-8).

Each division grew its own gas properties: PropulsionLab Level 0 uses constant cp (`constants.py`), Level 1 the NASA
7-coefficient mixtures (`thermo/properties.py`), PistonLab its cp polynomials fitted to Cantera (`piston/thermo.py`),
and ThrustLab equilibrium expansion tables (`rocket/thermo.py`, an expansion result rather than a property model, so
it is not wrapped here). This module states what a gas model must provide and adapts the three property models to it,
so a consumer can take any of them and the tests can hold all of them to the same identities.

A `GasModel` gives, per unit mass: R; cp(T); h(T) on the model's own datum; s0(T), the entropy at the reference
pressure up to a constant; gamma(T); T_from_h; and isentropic_T. Datums differ between models (NASA-7 enthalpy is
absolute, formation included; PistonLab's is sensible from 298.15 K; Level 0 is cp T), so compare differences of h and
s0, never their values. Every model raises outside its valid temperature range; none clamps.
"""

from __future__ import annotations

import math
from typing import Protocol, runtime_checkable

from app.engine_core.thermo.properties import Mixture, ThermoRangeError


@runtime_checkable
class GasModel(Protocol):
    R: float
    label: str
    level: int

    def cp(self, T: float) -> float: ...
    def h(self, T: float) -> float: ...
    def s0(self, T: float) -> float: ...
    def gamma(self, T: float) -> float: ...
    def T_from_h(self, h: float, guess: float = 800.0) -> float: ...
    def isentropic_T(self, T1: float, p1: float, p2: float) -> float: ...


class ConstantCpGas:
    """Level 0: calorically perfect gas, h = cp T, s0 = cp ln T."""

    level = 0

    def __init__(self, cp: float, R: float, label: str = "constant cp", T_min: float = 1.0, T_max: float = 1e5):
        if cp <= R:
            raise ValueError("cp must exceed R.")
        self._cp, self.R, self.label, self.T_min, self.T_max = cp, R, label, T_min, T_max

    def _check(self, T: float) -> None:
        if not self.T_min <= T <= self.T_max:
            raise ThermoRangeError(f"{self.label}: T = {T:.6g} K outside {self.T_min:g} to {self.T_max:g} K.")

    def cp(self, T: float) -> float:
        self._check(T)
        return self._cp

    def h(self, T: float) -> float:
        self._check(T)
        return self._cp * T

    def s0(self, T: float) -> float:
        self._check(T)
        return self._cp * math.log(T)

    def gamma(self, T: float) -> float:
        self._check(T)
        return self._cp / (self._cp - self.R)

    def T_from_h(self, h: float, guess: float = 800.0) -> float:
        T = h / self._cp
        self._check(T)
        return T

    def isentropic_T(self, T1: float, p1: float, p2: float) -> float:
        T = T1 * (p2 / p1) ** (self.R / self._cp)
        self._check(T)
        return T


class Nasa7Gas:
    """Level 1: a frozen NASA-7 mixture (`thermo.properties.Mixture`), which already raises outside its range."""

    level = 1

    def __init__(self, mixture: Mixture):
        self.m = mixture
        self.R = mixture.R
        self.label = mixture.label or "NASA-7 mixture"

    def cp(self, T: float) -> float:
        return self.m.cp(T)

    def h(self, T: float) -> float:
        return self.m.h(T)

    def s0(self, T: float) -> float:
        return self.m.s0(T)

    def gamma(self, T: float) -> float:
        return self.m.gamma(T)

    def T_from_h(self, h: float, guess: float = 800.0) -> float:
        return self.m.T_from_h(h, guess)

    def isentropic_T(self, T1: float, p1: float, p2: float) -> float:
        return self.m.isentropic_T(T1, p1, p2)


class PistonChargeGas:
    """PistonLab's charge (`piston/thermo.py`): air and stoichiometric gasoline products blended by burned mass.

    The piston module clamps temperatures into its fitted window inside the crank-angle march; this adapter raises
    instead, as the interface requires."""

    level = 1

    def __init__(self, burned_fraction: float = 0.0):
        from app.engine_core.piston import thermo as pt

        if not 0.0 <= burned_fraction <= 1.0:
            raise ValueError("burned_fraction must lie in [0, 1].")
        self._pt, self.x = pt, burned_fraction
        self.R = pt.mixture_gas_constant(burned_fraction)
        self.label = f"PistonLab charge, burned fraction {burned_fraction:g}"

    def _check(self, T: float) -> None:
        if not self._pt.VALID_MIN_K <= T <= self._pt.VALID_MAX_K:
            raise ThermoRangeError(f"{self.label}: T = {T:.6g} K outside the fitted {self._pt.VALID_MIN_K:g} to "
                                   f"{self._pt.VALID_MAX_K:g} K.")

    def cp(self, T: float) -> float:
        self._check(T)
        return self._pt.cp_J_per_kg_K(T, self.x)

    def h(self, T: float) -> float:
        self._check(T)
        return self._pt.internal_energy_J_per_kg(T, self.x) + self.R * T

    def s0(self, T: float) -> float:
        self._check(T)
        return self._pt.entropy_function_J_per_kg_K(T, self.x)

    def gamma(self, T: float) -> float:
        self._check(T)
        return self._pt.gamma(T, self.x)

    def T_from_h(self, h: float, guess: float = 800.0) -> float:
        lo, hi = self._pt.VALID_MIN_K, self._pt.VALID_MAX_K
        if not self.h(lo) <= h <= self.h(hi):
            raise ThermoRangeError(f"{self.label}: h = {h:.6g} needs a temperature outside {lo:g} to {hi:g} K.")
        T = min(max(guess, lo), hi)
        for _ in range(60):
            dT = (self.h(T) - h) / self.cp(T)
            T = min(max(T - dT, lo), hi)
            if abs(dT) < 1e-9 * T:
                return T
        raise ArithmeticError("PistonLab charge: h inversion did not converge.")

    def isentropic_T(self, T1: float, p1: float, p2: float) -> float:
        self._check(T1)
        T = self._pt.isentropic_temperature_K(T1, p1, p2, self.x)
        self._check(T)
        if self._pt.at_range_limit(T):
            raise ThermoRangeError(f"{self.label}: isentropic end state at the fitted range limit.")
        return T


__all__ = ["GasModel", "ConstantCpGas", "Nasa7Gas", "PistonChargeGas"]
