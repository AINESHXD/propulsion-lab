"""Variable-property ideal-gas thermodynamics from NASA 7-coefficient polynomials.

This is the property layer of the Level 1 cycle: temperature-dependent cp, h and s for each species, and for
frozen-composition mixtures of them. It needs no Cantera; the coefficients ship in `data/nasa7_species.json`
(built by `scripts/build_nasa7_species.py`, source McBride, Gordon and Reno, NASA TM-4513, 1993).

Scope, stated plainly
---------------------
* **Ideal gas.** p = rho R T holds; cp, h and s depend on temperature only (plus the pressure term in s).
  This is *not* a real-gas model: no compressibility factor, no departure functions. At the pressures
  and temperatures of a gas turbine the ideal-gas error is well under 1 % (the gases are far above their
  critical temperatures), which is why variable-cp ideal gas is the standard performance model.
* **Frozen composition.** A mixture keeps its species fractions through compression and expansion; no
  dissociation or recombination. Combustion products are taken as complete combustion of the fuel
  (CO2 and H2O, excess O2), which is accurate for lean gas-turbine mixtures below about 2000 K.
* **Validity.** Each species is valid over its tabulated temperature range (200 to 6000 K for the air and
  product species). Outside it, the functions raise rather than extrapolate.

Definitions (per species, R_u universal gas constant):
    cp/R = a1 + a2 T + a3 T^2 + a4 T^3 + a5 T^4
    h/(R T) = a1 + a2 T/2 + a3 T^2/3 + a4 T^3/4 + a5 T^4/5 + a6/T     (absolute, includes formation)
    s0/R = a1 ln T + a2 T + a3 T^2/2 + a4 T^3/3 + a5 T^4/4 + a7         (at p0 = 1 bar)
Mixture, mass fractions Y_i, mole fractions X_i:
    cp = sum Y_i cp_i,  h = sum Y_i h_i,  s(T, p) = sum Y_i [s0_i(T) - R_i ln(X_i p / p0)]
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

R_U = 8314.462618          # J/(kmol K), CODATA 2018
P_REF = 1.0e5              # Pa, reference pressure of the polynomials
T_REF = 298.15             # K, reference temperature for heating values

_DATA = Path(__file__).resolve().parent / "data" / "nasa7_species.json"


class ThermoRangeError(ValueError):
    """A temperature outside the range a species' polynomial was fitted over."""


@dataclass(frozen=True)
class Species:
    name: str
    molar_mass: float                    # kg/kmol
    t_ranges: tuple[float, ...]          # (Tmin, Tmid, Tmax) or (Tmin, Tmax)
    coeffs: tuple[tuple[float, ...], ...]
    composition: dict
    note: str

    def _a(self, T: float) -> tuple[float, ...]:
        lo, hi = self.t_ranges[0], self.t_ranges[-1]
        if not lo - 1e-9 <= T <= hi + 1e-9:
            raise ThermoRangeError(f"{self.name}: {T:.1f} K is outside its fitted range {lo:g} to {hi:g} K.")
        if len(self.t_ranges) == 2 or T <= self.t_ranges[1]:
            return self.coeffs[0]
        return self.coeffs[1]

    @property
    def R(self) -> float:
        return R_U / self.molar_mass

    def cp(self, T: float) -> float:
        a = self._a(T)
        return self.R * (a[0] + T * (a[1] + T * (a[2] + T * (a[3] + T * a[4]))))

    def h(self, T: float) -> float:
        a = self._a(T)
        return self.R * T * (a[0] + T * (a[1] / 2 + T * (a[2] / 3 + T * (a[3] / 4 + T * a[4] / 5))) + a[5] / T)

    def s0(self, T: float) -> float:
        a = self._a(T)
        return self.R * (a[0] * math.log(T) + T * (a[1] + T * (a[2] / 2 + T * (a[3] / 3 + T * a[4] / 4))) + a[6])


@lru_cache(maxsize=1)
def species_db() -> dict[str, Species]:
    doc = json.loads(_DATA.read_text(encoding="utf-8"))
    out = {}
    for name, d in doc["species"].items():
        out[name] = Species(name, d["molar_mass_kg_per_kmol"], tuple(d["temperature_ranges_K"]),
                            tuple(tuple(c) for c in d["coefficients"]), d["composition"], d.get("note", ""))
    return out


class Mixture:
    """A frozen-composition ideal-gas mixture, given by mass fractions."""

    def __init__(self, mass_fractions: dict[str, float], label: str = ""):
        db = species_db()
        total = sum(mass_fractions.values())
        if total <= 0:
            raise ValueError("A mixture needs a positive amount of something.")
        self.Y = {k: v / total for k, v in mass_fractions.items() if v > 0}
        self.sp = {k: db[k] for k in self.Y}
        moles = {k: y / self.sp[k].molar_mass for k, y in self.Y.items()}
        n = sum(moles.values())
        self.X = {k: m / n for k, m in moles.items()}
        self.molar_mass = 1.0 / n                      # kg/kmol
        self.R = R_U / self.molar_mass
        self.label = label
        # entropy of mixing at fixed composition, per unit mass
        self._s_mix = -sum(self.Y[k] * self.sp[k].R * math.log(self.X[k]) for k in self.Y)

    def cp(self, T: float) -> float:
        return sum(y * self.sp[k].cp(T) for k, y in self.Y.items())

    def gamma(self, T: float) -> float:
        c = self.cp(T)
        return c / (c - self.R)

    def h(self, T: float) -> float:
        return sum(y * self.sp[k].h(T) for k, y in self.Y.items())

    def s0(self, T: float) -> float:
        """Entropy at the reference pressure, including mixing, J/(kg K)."""
        return sum(y * self.sp[k].s0(T) for k, y in self.Y.items()) + self._s_mix

    def s(self, T: float, p: float) -> float:
        return self.s0(T) - self.R * math.log(p / P_REF)

    def sound_speed(self, T: float) -> float:
        return math.sqrt(self.gamma(T) * self.R * T)

    # --- inversions (Newton on monotonic functions, cp > 0 so both are strictly increasing in T) ---
    def T_from_h(self, h: float, guess: float = 800.0) -> float:
        return self._invert(self.h, h, lambda T: self.cp(T), guess, "h")

    def T_from_s0(self, s0: float, guess: float = 800.0) -> float:
        return self._invert(self.s0, s0, lambda T: self.cp(T) / T, guess, "s0")

    def _invert(self, fn, target: float, dfn, guess: float, what: str) -> float:
        """Newton on a strictly increasing fn(T), iterates kept inside the common fitted range.

        If the root lies outside that range the call raises; it never returns a boundary value as an answer."""
        lo = max(sp.t_ranges[0] for sp in self.sp.values())
        hi = min(sp.t_ranges[-1] for sp in self.sp.values())
        if target < fn(lo) or target > fn(hi):
            raise ThermoRangeError(f"{self.label or 'mixture'}: {what} = {target:.6g} needs a temperature outside "
                                   f"the fitted range {lo:g} to {hi:g} K.")
        T = min(max(guess, lo), hi)
        for _ in range(60):
            dT = (fn(T) - target) / dfn(T)
            T = min(max(T - dT, lo), hi)
            if abs(dT) < 1e-11 * T:
                return T
        raise ArithmeticError(f"Inversion of {what} did not converge (target {target:.6g}).")

    def isentropic_T(self, T1: float, p1: float, p2: float) -> float:
        """Temperature reached by an isentropic change from (T1, p1) to p2 at fixed composition."""
        return self.T_from_s0(self.s0(T1) + self.R * math.log(p2 / p1), guess=T1 * (p2 / p1) ** 0.28)

    def isentropic_p(self, T1: float, p1: float, T2: float) -> float:
        """Pressure at T2 on the isentropic through (T1, p1)."""
        return p1 * math.exp((self.s0(T2) - self.s0(T1)) / self.R)


# --- air and combustion products -----------------------------------------------------------------------

# Dry air, mole fractions from the U.S. Standard Atmosphere 1976 (sea-level composition table); the trace
# remainder (Ne, He, Kr, ...) is lumped into argon so the fractions sum to one.
DRY_AIR_X = {"N2": 0.78084, "O2": 0.209476, "CO2": 0.000314}
DRY_AIR_X["Ar"] = 1.0 - sum(DRY_AIR_X.values())


def _mass_from_moles(moles: dict[str, float]) -> dict[str, float]:
    db = species_db()
    return {k: n * db[k].molar_mass for k, n in moles.items()}


@lru_cache(maxsize=1)
def air() -> Mixture:
    return Mixture(_mass_from_moles(DRY_AIR_X), "dry air")


FUEL = "Jet-A(g)"          # C12H23, the NASA database's kerosene surrogate


def _fuel_cx_hy(fuel: str = FUEL) -> tuple[float, float, float]:
    sp = species_db()[fuel]
    return sp.composition.get("C", 0.0), sp.composition.get("H", 0.0), sp.molar_mass


def stoichiometric_far(fuel: str = FUEL) -> float:
    x, y, mf = _fuel_cx_hy(fuel)
    a = air()
    o2_per_kg_air = a.X["O2"] / a.molar_mass                   # kmol O2 per kg air
    return (o2_per_kg_air / (x + y / 4.0)) * mf


def products(far: float, fuel: str = FUEL) -> Mixture:
    """Complete-combustion products of `far` kg of fuel per kg of air (lean only)."""
    if far < 0:
        raise ValueError("Fuel-air ratio cannot be negative.")
    a = air()
    x, y, mf = _fuel_cx_hy(fuel)
    moles = {k: xk / a.molar_mass for k, xk in a.X.items()}    # kmol per kg air
    nf = far / mf
    moles["O2"] -= (x + y / 4.0) * nf
    if moles["O2"] < -1e-15:
        raise ValueError(f"Fuel-air ratio {far:.4f} is richer than stoichiometric ({stoichiometric_far(fuel):.4f}); "
                         "the frozen complete-combustion model covers lean mixtures only.")
    moles["O2"] = max(moles["O2"], 0.0)
    moles["CO2"] = moles.get("CO2", 0.0) + x * nf
    moles["H2O"] = moles.get("H2O", 0.0) + (y / 2.0) * nf
    return Mixture(_mass_from_moles(moles), f"products, f = {far:.5f}")


def lower_heating_value(fuel: str = FUEL) -> float:
    """LHV of the fuel species at 298.15 K from the polynomials' formation enthalpies, J/kg (water as vapour).

    For Jet-A(g) this is the *gaseous* surrogate's value; liquid Jet-A is lower by its heat of vaporisation.
    Reported as a diagnostic beside the user's LHV, which is what the cycle uses for the heat release."""
    db = species_db()
    x, y, mf = _fuel_cx_hy(fuel)
    T = T_REF
    per_kmol = (db[fuel].h(T) * mf + (x + y / 4) * db["O2"].h(T) * db["O2"].molar_mass
                - x * db["CO2"].h(T) * db["CO2"].molar_mass - (y / 2) * db["H2O"].h(T) * db["H2O"].molar_mass)
    return per_kmol / mf
