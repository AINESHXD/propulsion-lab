"""Level 1 gas-path components shared by the turbojet and the turbofan (roadmap P2-2).

Each component is the Level 0 definition (`turbojet.py`, `turbofan.py`, `secondary_air.py`) done on the
variable-property model in `properties.py`:

* `compress`: isentropic step on entropy, then the isentropic efficiency on the enthalpy rise;
* `solve_far`: sensible-enthalpy combustor balance about 298.15 K with the user's LHV, by bisection;
* `secondary_air`: HPC-exit customer bleed and HP-turbine cooling air, as `secondary_air.py` defines them.
  Bleed leaves the engine at compressor-exit conditions. Cooling air bypasses the combustor and mixes with
  the combustion gas at the turbine inlet at constant pressure. The mixing is exact on this property model:
  lean, frozen complete-combustion products mixed with air are the products of the same fuel in the larger
  air flow (the element totals are identical and complete lean combustion is linear in the fuel), and the
  mixed absolute enthalpy is the mass-weighted sum. Level 0's constant-cp mixing formula is replaced by that
  enthalpy sum; nothing else changes;
* `turbine`: the enthalpy drop the shaft demands, its isentropic counterpart through the efficiency, and the
  exit pressure on the isentropic;
* `nozzle`: convergent, with the nozzle efficiency on the ideal kinetic energy, as Level 0 does.

No component clamps. A demand outside the fitted property range becomes `CycleCalculationError` naming the
component.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from app.engine_core.thermo import properties as tp
from app.engine_core.types import CycleCalculationError

RESIDUAL_TOL = 1e-6
MAX_BLEED, MAX_COOLING, MAX_SECONDARY = 0.25, 0.30, 0.95      # the Level 0 limits, secondary_air.py


def station(n: int, name: str, mix: tp.Mixture, Tt: float, pt: float, **static: float) -> dict[str, Any]:
    d = {
        "station": n, "name": name, "composition": mix.label,
        "stagnation_temperature_K": Tt, "stagnation_pressure_Pa": pt,
        "h_J_per_kg": mix.h(Tt), "s_J_per_kg_K": mix.s(Tt, pt),
        "cp_J_per_kg_K": mix.cp(Tt), "gamma": mix.gamma(Tt), "R_J_per_kg_K": mix.R,
    }
    d.update(static)
    return d


def elements(moles: dict[str, float]) -> dict[str, float]:
    db = tp.species_db()
    out: dict[str, float] = {}
    for k, n in moles.items():
        for el, c in db[k].composition.items():
            out[el] = out.get(el, 0.0) + c * n
    return out


def compress(a: tp.Mixture, Tt_in: float, pt_in: float, pr: float, eta: float) -> tuple[float, float, float]:
    """Exit (Tt, pt) and specific work for a compressor or fan of pressure ratio pr."""
    pt_out = pt_in * pr
    T_s = a.isentropic_T(Tt_in, pt_in, pt_out)
    h_in = a.h(Tt_in)
    h_out = h_in + (a.h(T_s) - h_in) / eta
    return a.T_from_h(h_out, guess=T_s), pt_out, h_out - h_in


def solve_far(air: tp.Mixture, Tt3: float, Tt4: float, eta_b: float, lhv: float) -> tuple[float, int]:
    """Bisection on the sensible-enthalpy combustor balance; g(f) is strictly decreasing in f."""
    T0 = tp.T_REF
    dha = air.h(Tt3) - air.h(T0)

    def g(f: float) -> float:
        p = tp.products(f)
        return eta_b * f * lhv + dha - (1.0 + f) * (p.h(Tt4) - p.h(T0))

    lo, hi = 0.0, tp.stoichiometric_far() * (1 - 1e-9)
    if g(lo) >= 0:
        raise CycleCalculationError("Turbine inlet temperature must exceed compressor exit temperature.")
    if g(hi) < 0:
        raise CycleCalculationError(
            f"Turbine inlet temperature {Tt4:.0f} K needs more fuel than a stoichiometric mixture holds; "
            "the lean frozen-products model cannot reach it.")
    for i in range(200):
        mid = 0.5 * (lo + hi)
        if g(mid) < 0:
            lo = mid
        else:
            hi = mid
        if hi - lo < 1e-14:
            return 0.5 * (lo + hi), i + 1
    raise CycleCalculationError("Combustor fuel-air ratio did not converge.")


@dataclass(frozen=True)
class SecondaryAir:
    """Flows per kg of compressor-exit (reference) air, and the turbine-inlet gas after the cooling mix."""

    bleed: float            # kg leaving overboard
    cooling: float          # kg routed round the combustor
    combustor_air: float    # kg through the combustor
    fuel: float             # kg fuel burnt (f times combustor air)
    turbine_flow: float     # kg gas entering the HP turbine
    gas: tp.Mixture         # turbine-inlet composition
    Tt41: float             # turbine-inlet stagnation temperature after mixing
    h41: float              # its absolute enthalpy, J/kg


def secondary_air(a: tp.Mixture, f: float, Tt3: float, Tt4: float, bleed: float, cooling: float) -> SecondaryAir:
    if not 0.0 <= bleed <= MAX_BLEED:
        raise CycleCalculationError(f"Bleed fraction must be in [0, {MAX_BLEED}].")
    if not 0.0 <= cooling <= MAX_COOLING:
        raise CycleCalculationError(f"Cooling fraction must be in [0, {MAX_COOLING}].")
    if bleed + cooling >= MAX_SECONDARY:
        raise CycleCalculationError("Total bleed + cooling fraction must be < 0.95 to leave a viable combustor flow.")
    m_comb = 1.0 - bleed - cooling
    hot = m_comb * (1.0 + f)
    m_t = hot + cooling
    hot_gas = tp.products(f)
    if cooling == 0.0:
        return SecondaryAir(bleed, 0.0, m_comb, f * m_comb, m_t, hot_gas, Tt4, hot_gas.h(Tt4))
    gas = tp.products(f * m_comb / (m_comb + cooling))       # same elements as products(f) + cooling air
    h41 = (hot * hot_gas.h(Tt4) + cooling * a.h(Tt3)) / m_t
    Tt41 = gas.T_from_h(h41, guess=Tt4 - cooling / m_t * (Tt4 - Tt3))
    return SecondaryAir(bleed, cooling, m_comb, f * m_comb, m_t, gas, Tt41, h41)


def turbine(g: tp.Mixture, h_in: float, T_in: float, p_in: float, dh: float, eta: float,
            label: str) -> tuple[float, float, float]:
    """Exit (h, Tt, pt) after an actual enthalpy drop dh at isentropic efficiency eta."""
    h_out = h_in - dh
    try:
        T_out = g.T_from_h(h_out, guess=max(T_in - dh / g.cp(T_in), 250.0))
        T_out_s = g.T_from_h(h_in - dh / eta, guess=T_out)
    except tp.ThermoRangeError as exc:
        raise CycleCalculationError(f"{label}: the work demanded exceeds what the gas can deliver ({exc}).") from exc
    return h_out, T_out, g.isentropic_p(T_in, p_in, T_out_s)


def critical_T(mix: tp.Mixture, Tt: float) -> float:
    """Static temperature at which isentropic flow from Tt reaches M = 1: 2(h(Tt) - h(T)) = gamma R T."""
    lo, hi = 0.5 * Tt, Tt
    for _ in range(200):
        mid = 0.5 * (lo + hi)
        if 2.0 * (mix.h(Tt) - mix.h(mid)) > mix.gamma(mid) * mix.R * mid:
            lo = mid           # too much expansion: already supersonic
        else:
            hi = mid
        if hi - lo < 1e-10 * Tt:
            break
    return 0.5 * (lo + hi)


def nozzle(mix: tp.Mixture, Tt: float, pt: float, p0: float, eta_n: float, m_exit: float, name: str) -> dict[str, Any]:
    """Convergent nozzle, the Level 0 convention: nozzle efficiency on the ideal kinetic energy."""
    if pt <= p0:
        raise CycleCalculationError(f"{name}: inlet stagnation pressure must exceed ambient pressure.")
    ht = mix.h(Tt)
    T_star = critical_T(mix, Tt)
    p_star = mix.isentropic_p(Tt, pt, T_star)
    choked = p_star > p0
    pe = p_star if choked else p0
    Te_s = T_star if choked else mix.isentropic_T(Tt, pt, pe)
    Ve = math.sqrt(eta_n) * math.sqrt(2.0 * (ht - mix.h(Te_s)))
    Te = mix.T_from_h(ht - 0.5 * Ve * Ve, guess=Te_s)
    rho = pe / (mix.R * Te)
    Ae = m_exit / (rho * Ve)
    return {"Ve": Ve, "Te": Te, "pe": pe, "Ae": Ae, "choked": choked, "Me": Ve / mix.sound_speed(Te),
            "pressure_thrust_N": (pe - p0) * Ae}


def element_residual(a: tp.Mixture, fuel_per_air: float, out: list[tuple[tp.Mixture, float]]) -> float:
    """Relative element imbalance: 1 kg air plus fuel in, against the listed (mixture, kg) streams out."""
    db = tp.species_db()
    e_in = elements({**{k: x / a.molar_mass for k, x in a.X.items()}, tp.FUEL: fuel_per_air / db[tp.FUEL].molar_mass})
    moles: dict[str, float] = {}
    for mix, m in out:
        for k, y in mix.Y.items():
            moles[k] = moles.get(k, 0.0) + y * m / db[k].molar_mass
    e_out = elements(moles)
    return max(abs(e_in[k] - e_out.get(k, 0.0)) / e_in[k] for k in e_in)
