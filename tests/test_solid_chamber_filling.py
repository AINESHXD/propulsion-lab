"""Solid motor chamber filling: ignition, burn and tail-off from the chamber mass balance (roadmap P2-6)."""

import math

import pytest

from app.engine_core.rocket.gallery import SOLID_MOTORS
from app.engine_core.rocket.solid import PROPELLANTS, Segment, solid_motor
from app.engine_core.rocket.solid_transient import chamber_filling, free_volume_initial


def _motor(mid):
    m = next(x for x in SOLID_MOTORS if x["id"] == mid)
    segs = [Segment(**s) for s in m["segments"]]
    hd, div = m.get("half_angle_deg", 15.0), m.get("divergence")
    lam = div if div is not None else 0.5 * (1 + math.cos(math.radians(hd)))
    q = solid_motor(m["propellant"], segs, m["throat_diameter_m"], m["area_ratio"], half_angle_deg=hd, divergence=div)
    r = chamber_filling(m["propellant"], segs, m["throat_diameter_m"], m["area_ratio"],
                        nozzle_factor=lam * PROPELLANTS[m["propellant"]].eta_cf)
    return m, segs, q, r


@pytest.mark.parametrize("mid", [m["id"] for m in SOLID_MOTORS])
def test_mass_is_conserved_and_the_burn_matches_quasi_steady(mid):
    m, segs, q, r = _motor(mid)
    assert r["solved"], r.get("failure_reason")
    assert abs(r["mass_balance_error"]) < 1e-3          # propellant + initial gas = expelled + gas left
    assert r["total_impulse_Ns"] == pytest.approx(q["total_impulse_Ns"], rel=0.01)
    assert r["web_burnout_time_s"] == pytest.approx(q["burn_time_s"], rel=0.02)
    assert r["curve"][0]["chamber_pressure_Pa"] == pytest.approx(101325.0)      # starts at ambient, not at Pc
    assert r["curve"][-1]["chamber_pressure_Pa"] < 1.03 * 101325.0               # and blows down to it


@pytest.mark.parametrize("mid", [m["id"] for m in SOLID_MOTORS])
def test_plateau_carries_the_gas_density_correction(mid):
    """Where the burn is near steady, the ODE's pressure sits below the quasi-steady one by the factor
    (1 - rho_gas/rho_p)^(1/(1-n)), the chamber-storage term the quasi-steady equation drops. Checked at the
    quasi-steady peak, where dpc/dt is small."""
    m, segs, q, r = _motor(mid)
    P = PROPELLANTS[m["propellant"]]
    g = P.gamma
    gam = math.sqrt(g) * (2 / (g + 1)) ** ((g + 1) / (2 * (g - 1)))
    RT = (P.cstar * P.eta_cstar * gam) ** 2 / g
    pk = q["peak_pressure_Pa"]
    expected = pk * (1 - pk / RT / P.density) ** (1 / (1 - P.n))
    assert r["peak_pressure_Pa"] == pytest.approx(expected, rel=2e-3)


def test_tail_off_follows_the_choked_blowdown_time_constant():
    """While choked, the isothermal blowdown is exponential with tau = V c* / (RT At)."""
    m, segs, q, r = _motor("rsrm")
    P = PROPELLANTS[m["propellant"]]
    g = P.gamma
    cs = P.cstar * P.eta_cstar
    RT = (cs * math.sqrt(g) * (2 / (g + 1)) ** ((g + 1) / (2 * (g - 1)))) ** 2 / g
    tau = r["final_free_volume_m3"] * cs / (RT * math.pi * m["throat_diameter_m"] ** 2 / 4)
    tail = [c for c in r["curve"] if c["phase"] == "tail-off" and c["chamber_pressure_Pa"] > 5 * 101325]
    a, b = tail[0], tail[-1]
    assert (b["time_s"] - a["time_s"]) / math.log(a["chamber_pressure_Pa"] / b["chamber_pressure_Pa"]) == pytest.approx(tau, rel=1e-3)


def test_end_burner_without_free_volume_is_refused_not_guessed():
    seg = Segment(kind="endburner", outer_diameter=0.05, length=0.1)
    assert free_volume_initial([seg]) == pytest.approx(0.0, abs=1e-15)
    r = chamber_filling("KNSU", [seg], 0.01, 4.0, nozzle_factor=0.9)
    assert r["solved"] is False and "free volume" in r["failure_reason"]
    assert chamber_filling("KNSU", [seg], 0.01, 4.0, nozzle_factor=0.9, extra_free_volume_m3=2e-5)["solved"]


def test_route_carries_the_transient_block():
    from app.schemas_rocket import ThrustSolidInput, run_solid
    m = next(x for x in SOLID_MOTORS if x["id"] == "knsu38")
    out = run_solid(ThrustSolidInput(propellant=m["propellant"], segments=m["segments"],
                                     throat_diameter_m=m["throat_diameter_m"], area_ratio=m["area_ratio"]))
    assert out.transient["solved"] and out.transient["tail_off_s"] > 0


# ------------------------------------------------------------------ erosive burning check (Rogers 2005 criteria)

from app.engine_core.rocket.solid import LB_S_IN2, PSI, erosive_burning_check  # noqa: E402


def _pt(mdot, pc_psia, w=0.0, t=0.0):
    return {"time_s": t, "web_m": w, "mass_flow_kg_s": mdot, "chamber_pressure_Pa": pc_psia * PSI}


def test_core_mass_flux_is_flow_over_aft_port_area():
    seg = Segment(kind="bates", outer_diameter=0.1, length=0.2, core_diameter=0.04)
    Ap = math.pi * 0.02 ** 2
    G = 0.9   # lb/s-in^2
    out = erosive_burning_check([_pt(G * LB_S_IN2 * Ap, 500.0)], [seg])
    assert out["worst"]["core_mass_flux_lb_s_in2"] == pytest.approx(G, rel=1e-12)
    assert out["verdict"] == "non-erosive" and out["burn_rate_augmented"] is False


@pytest.mark.parametrize("psia, G, verdict", [
    (500.0, 1.5, "erosive, within the maximum recommended"),        # limit 1.0, maximum 2.0
    (500.0, 2.1, "beyond the maximum recommended erosivity"),
    (900.0, 1.7, "non-erosive"),                                    # limit 1.75 from 800 psia
    (1500.0, 2.0, "non-erosive"),                                   # limit 2.0 from 1400 psia
    (1500.0, 3.1, "beyond the maximum recommended erosivity"),      # maximum 3.0 from 800 psia
])
def test_rogers_criteria_steps(psia, G, verdict):
    seg = Segment(kind="tube", outer_diameter=0.1, length=0.2, core_diameter=0.04)
    out = erosive_burning_check([_pt(G * LB_S_IN2 * math.pi * 0.02 ** 2, psia)], [seg])
    assert out["verdict"] == verdict


def test_end_burner_has_no_core_flow_to_check():
    out = erosive_burning_check([_pt(1.0, 500.0)], [Segment(kind="endburner", outer_diameter=0.05, length=0.1)])
    assert out["applicable"] is False
