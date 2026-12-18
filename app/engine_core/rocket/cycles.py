"""Liquid rocket engine cycles: how the propellants get to chamber pressure, and what that costs (ThrustLab).

Every pumped cycle balances power on each shaft: the turbine's output equals the pumps' demand.

* Pump power  P = mdot * dp / (rho * eta_pump), raising the propellant from tank pressure to its discharge pressure:
  chamber pressure plus the injector drop, plus the cooling-jacket drop on the coolant (fuel) side, multiplied in
  closed cycles by the turbine pressure ratio, since the turbine sits between the pump and the chamber.
* Turbine power  P = mdot_t * cp * T_in * eta_t * (1 - PR^-((gamma-1)/gamma)).

Open cycle (gas generator): a small flow is burnt at a turbine-safe temperature, drives the turbine and is dumped
through its own small nozzle at low specific impulse. Its flow follows from the power balance, and it lowers the
whole engine's specific impulse below the main chamber's.

Closed cycles (staged combustion, full-flow staged combustion, expander): the turbine flow goes on into the chamber,
so nothing is wasted, but the pumps must reach the turbine inlet pressure. The turbine pressure ratio is solved from
the balance; if no ratio balances, the chamber pressure is beyond what the cycle can reach (an expander's ceiling,
set by the heat the cooling jacket picks up).

Turbine gas (roadmap P2-4). Where equilibrium is a fair model of preburner gas, oxygen-rich gas for every pair and
hydrogen-rich LOX/LH2 gas, the mixture ratio, cp, gamma and molar mass at the turbine inlet temperature come from
equilibrium tables (scripts/build_turbine_gas.py, data/turbine_gas.json), so changing the temperature changes the
mixture ratio and gas with it. Fuel-rich RP-1, hydrazine and methane gas run far from equilibrium in real hardware
(soot, frozen decomposition, unburnt methane); for those the representative values below are kept and labelled as
such in the result ("turbine_gas_source"). They are typical values, not traced to a read source.
"""

from __future__ import annotations

import math

import json
from functools import lru_cache
from pathlib import Path

from app.engine_core.rocket.liquid import G0, P_SEA_LEVEL, liquid_performance
from app.engine_core.rocket.thermo import reactant, tables
from app.engine_core.types import CycleCalculationError

CYCLES = ("pressure_fed", "gas_generator", "staged_fuel_rich", "staged_ox_rich", "full_flow", "expander")

# Turbine drive gas by propellant pair and side: inlet temperature K, cp J/(kg K), gamma, and the preburner or gas
# generator mixture ratio (O/F) that gives that temperature. "expander" is the fuel itself, heated in the jacket.
TURBINE_GAS = {
    ("LOX/RP1", "fuel"): dict(T=1000.0, cp=2200.0, gamma=1.12, of=0.33),
    ("LOX/RP1", "ox"): dict(T=780.0, cp=1100.0, gamma=1.30, of=55.0),
    ("LOX/LH2", "fuel"): dict(T=950.0, cp=8100.0, gamma=1.37, of=0.9),
    ("LOX/LH2", "ox"): dict(T=800.0, cp=1150.0, gamma=1.32, of=60.0),
    ("LOX/LCH4", "fuel"): dict(T=950.0, cp=3400.0, gamma=1.20, of=0.3),
    ("LOX/LCH4", "ox"): dict(T=780.0, cp=1150.0, gamma=1.30, of=45.0),
    ("NTO/MMH", "fuel"): dict(T=900.0, cp=2600.0, gamma=1.22, of=0.2),
    ("NTO/UDMH", "fuel"): dict(T=900.0, cp=2600.0, gamma=1.22, of=0.2),
    ("NTO/UDMH", "ox"): dict(T=750.0, cp=1100.0, gamma=1.28, of=40.0),
    ("LOX/LH2", "expander"): dict(T=250.0, cp=14_300.0, gamma=1.40, of=0.0),
    ("LOX/LCH4", "expander"): dict(T=450.0, cp=2500.0, gamma=1.30, of=0.0),
}


@lru_cache(maxsize=1)
def _equilibrium_tables() -> dict:
    path = Path(__file__).resolve().parent / "data" / "turbine_gas.json"
    return json.loads(path.read_text(encoding="utf-8"))


def _gas(pair: str, side: str, T: float | None = None) -> dict:
    """Turbine drive gas at inlet temperature T (default: the pair's design value)."""

    g = TURBINE_GAS.get((pair, side))
    if g is None:
        raise CycleCalculationError(f"No {side.replace('_', ' ')} turbine gas data for {pair}; choose another cycle.")
    g = dict(g)
    T = g["T"] if T is None else T
    tab = _equilibrium_tables()["gases"].get(f"{pair}|{side}")
    if tab is None:
        g["T"] = T
        g["source"] = ("representative values (equilibrium is not a fair model of this gas); the mixture ratio and "
                       "properties do not follow the temperature" if side != "expander" else "heated fuel, representative")
        return g
    Ts = _equilibrium_tables()["T_K"]
    if not Ts[0] <= T <= Ts[-1]:
        raise CycleCalculationError(
            f"Turbine inlet temperature {T:.0f} K is outside the equilibrium turbine-gas table ({Ts[0]:.0f} to "
            f"{Ts[-1]:.0f} K) for {pair} {side}-rich gas.")
    i = min(len(Ts) - 2, max(0, int((T - Ts[0]) // (Ts[1] - Ts[0]))))
    w = (T - Ts[i]) / (Ts[i + 1] - Ts[i])
    r0, r1 = tab["rows"][i], tab["rows"][i + 1]
    return {"T": T, **{k: r0[k] + w * (r1[k] - r0[k]) for k in ("of", "cp", "gamma", "M")},
            "source": "equilibrium (adiabatic preburner at this temperature)"}


def _turbine_work(g: dict, pr: float, eta_t: float) -> float:
    """Specific turbine work, J/kg, at inlet temperature g['T'] and pressure ratio pr."""

    k = (g["gamma"] - 1.0) / g["gamma"]
    return g["cp"] * g["T"] * eta_t * (1.0 - pr ** -k)


def _solve_pr(balance, what: str) -> float:
    """Smallest turbine pressure ratio at which balance(pr) = turbine power - pump power reaches zero."""

    prs = [1.0 + 0.02 * i for i in range(1, 50)] + [2.0 + 0.25 * i for i in range(1, 49)]
    prev = prs[0]
    if balance(prev) >= 0:
        return prev
    for pr in prs[1:]:
        if balance(pr) >= 0:
            lo, hi = prev, pr
            for _ in range(60):
                mid = 0.5 * (lo + hi)
                lo, hi = (lo, mid) if balance(mid) >= 0 else (mid, hi)
            return hi
        prev = pr
    raise CycleCalculationError(
        f"The {what} cannot reach this chamber pressure: no turbine pressure ratio up to 14 balances the pumps. "
        "Lower the chamber pressure, or raise the turbine inlet temperature or efficiencies.")


def engine_cycle(
    perf: dict,
    cycle: str,
    *,
    eta_pump: float = 0.70,
    eta_turbine: float | None = None,
    injector_dp_fraction: float = 0.20,
    cooling_dp_fraction: float = 0.15,
    tank_pressure_Pa: float = 0.3e6,
    gg_turbine_pressure_ratio: float = 20.0,
    gg_dump_pressure_ratio: float = 10.0,
    turbine_inlet_K: float | None = None,
) -> dict:
    """Pumps, turbines and the engine-level totals for a chamber already rated by liquid_performance."""

    if cycle not in CYCLES:
        raise CycleCalculationError(f"Unknown cycle {cycle!r}; choose one of {', '.join(CYCLES)}.")
    pair = perf["propellants"]
    pc = perf["chamber_pressure_Pa"]
    mo, mf = perf["oxidiser_flow_kg_s"], perf["fuel_flow_kg_s"]
    p = tables()["pairs"][pair]
    rho_o, rho_f = reactant(p["ox"])["rho"], reactant(p["fuel"])["rho"]
    eta_t = eta_turbine if eta_turbine is not None else (0.60 if cycle == "gas_generator" else 0.75)
    p_inj = pc * (1.0 + injector_dp_fraction)
    cool = pc * cooling_dp_fraction

    def pump_power(m: float, rho: float, p_out: float) -> float:
        return m * max(0.0, p_out - tank_pressure_Pa) / (rho * eta_pump)

    def gas(side: str) -> dict:
        return _gas(pair, side, turbine_inlet_K if side != "expander" else None)

    out: dict = {"cycle": cycle, "pump_efficiency": eta_pump, "turbine_efficiency": eta_t if cycle != "pressure_fed" else None}
    m_dump = 0.0
    v_dump = 0.0
    m_o_gg = m_f_gg = 0.0

    if cycle == "pressure_fed":
        out |= {"tank_pressure_ox_Pa": p_inj, "tank_pressure_fuel_Pa": p_inj + cool,
                "pump_power_ox_W": 0.0, "pump_power_fuel_W": 0.0, "turbines": []}
        if p_inj + cool > 3.5e6:
            out["warning"] = "Tank pressure above 3.5 MPa: tanks this strong are usually too heavy for a pressure-fed stage."

    elif cycle == "gas_generator":
        g = gas("fuel")
        po_out, pf_out = p_inj, p_inj + cool
        # pump energy per kg of each propellant, then the generator's own flow at its mixture ratio
        eo = (po_out - tank_pressure_Pa) / (rho_o * eta_pump)
        ef = (pf_out - tank_pressure_Pa) / (rho_f * eta_pump)
        e_gg = (g["of"] * eo + ef) / (1.0 + g["of"])
        w = _turbine_work(g, gg_turbine_pressure_ratio, eta_t)
        if w <= e_gg:
            raise CycleCalculationError("The gas generator's turbine cannot even drive its own propellant: raise its temperature or efficiency.")
        P_main = mo * eo + mf * ef
        m_dump = P_main / (w - e_gg)
        k = (g["gamma"] - 1.0) / g["gamma"]
        T_out = g["T"] - w / g["cp"]
        v_dump = math.sqrt(2.0 * g["cp"] * T_out * (1.0 - gg_dump_pressure_ratio ** -k))
        m_o_gg, m_f_gg = m_dump * g["of"] / (1 + g["of"]), m_dump / (1 + g["of"])
        out |= {"pump_power_ox_W": (mo + m_o_gg) * eo, "pump_power_fuel_W": (mf + m_f_gg) * ef,
                "pump_discharge_ox_Pa": po_out, "pump_discharge_fuel_Pa": pf_out,
                "gas_generator_flow_kg_s": m_dump, "gas_generator_fraction": m_dump / (mo + mf + m_dump),
                "gas_generator_mixture_ratio": g["of"], "dump_isp_s": v_dump / G0, "turbine_gas_source": g["source"],
                "turbines": [{"drives": "both pumps", "flow_kg_s": m_dump, "inlet_K": g["T"], "pressure_ratio": gg_turbine_pressure_ratio,
                              "power_W": m_dump * w, "gas_source": g["source"]}]}

    else:
        # closed cycles: the turbine flow continues to the chamber; the pumps it drives must reach its inlet pressure
        def balance_for(side: str, drives: str):
            g = gas(side)
            if side == "fuel":
                m_t = mf * (1.0 + g["of"])
            elif side == "ox":
                m_t = mo * (1.0 + 1.0 / g["of"])
            else:  # expander: the fuel, heated in the cooling jacket
                m_t = mf

            def pumps(pr: float) -> tuple[float, float, float, float]:
                # Only the propellant that flows through the turbine must reach its inlet pressure (times pr). The
                # other one goes straight to the injector, except the small share it sends to the preburner, which a
                # kick stage raises to preburner pressure.
                po_hi, pf_hi = p_inj * pr, (p_inj + cool) * pr
                if side == "expander":  # fuel: pump, then the cooling jacket, then the turbine, then the injector
                    pf_out = p_inj * pr + cool
                    return 0.0 if drives == "fuel" else pump_power(mo, rho_o, p_inj), pump_power(mf, rho_f, pf_out), p_inj, pf_out
                if side == "fuel":
                    m_x = m_t - mf  # oxygen into the fuel-rich preburner
                    Pf = pump_power(mf, rho_f, pf_hi)
                    Po = pump_power(mo - m_x, rho_o, p_inj) + pump_power(m_x, rho_o, po_hi)
                    po_out, pf_out = p_inj, pf_hi
                else:
                    m_x = m_t - mo  # fuel into the oxygen-rich preburner
                    Po = pump_power(mo, rho_o, po_hi)
                    Pf = pump_power(mf - m_x, rho_f, p_inj + cool) + pump_power(m_x, rho_f, po_hi)
                    po_out, pf_out = po_hi, p_inj + cool
                return (Po if drives in ("both", "ox") else 0.0), (Pf if drives in ("both", "fuel") else 0.0), po_out, pf_out

            def f(pr: float) -> float:
                Po, Pf, _, _ = pumps(pr)
                return m_t * _turbine_work(g, pr, eta_t) - (Po + Pf)

            return g, m_t, pumps, f

        plan = {"staged_fuel_rich": [("fuel", "both")], "staged_ox_rich": [("ox", "both")],
                "full_flow": [("fuel", "fuel"), ("ox", "ox")], "expander": [("expander", "both")]}[cycle]
        turbines = []
        Po_tot = Pf_tot = 0.0
        po_d, pf_d = p_inj, p_inj + cool
        for side, drives in plan:
            g, m_t, pumps, f = balance_for(side, drives)
            pr = _solve_pr(f, {"expander": "expander cycle", "fuel": "fuel-rich turbine", "ox": "oxygen-rich turbine"}[side])
            Po, Pf, po_out, pf_out = pumps(pr)
            Po_tot += Po
            Pf_tot += Pf
            po_d = po_out if drives in ("both", "ox") else po_d
            pf_d = pf_out if drives in ("both", "fuel") else pf_d
            turbines.append({"drives": {"both": "both pumps", "fuel": "fuel pump", "ox": "oxidiser pump"}[drives],
                             "gas": side, "flow_kg_s": m_t, "inlet_K": g["T"], "pressure_ratio": pr, "power_W": Po + Pf,
                             "preburner_mixture_ratio": g["of"] or None, "gas_source": g["source"]})
        out |= {"pump_power_ox_W": Po_tot, "pump_power_fuel_W": Pf_tot, "pump_discharge_ox_Pa": po_d,
                "pump_discharge_fuel_Pa": pf_d, "turbines": turbines}

    # engine totals: the chamber plus any dumped turbine exhaust
    m_eng = mo + mf + m_dump
    F_vac = perf["thrust_vacuum_N"] + m_dump * v_dump
    F_sl = perf["thrust_sea_level_N"] + m_dump * v_dump
    out |= {
        "engine_mass_flow_kg_s": m_eng,
        "engine_mixture_ratio": (mo + m_o_gg) / (mf + m_f_gg),
        "engine_thrust_vacuum_N": F_vac,
        "engine_thrust_sea_level_N": F_sl,
        "engine_isp_vacuum_s": F_vac / m_eng / G0,
        "engine_isp_sea_level_s": F_sl / m_eng / G0,
    }
    return out


def liquid_engine(pair: str, of: float, pc_Pa: float, area_ratio: float, cycle: str, *,
                  cycle_options: dict | None = None, **performance) -> dict:
    """Chamber and nozzle (liquid_performance) together with the engine cycle (engine_cycle)."""

    perf = liquid_performance(pair, of, pc_Pa, area_ratio, **performance)
    return {"chamber": perf, "cycle": engine_cycle(perf, cycle, **(cycle_options or {}))}


__all__ = ["CYCLES", "TURBINE_GAS", "engine_cycle", "liquid_engine", "P_SEA_LEVEL"]
