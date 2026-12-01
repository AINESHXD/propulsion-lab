"""Electric thrusters (app/engine_core/rocket/electric.py): the published operating points, the physics of the ion
speed and the thrust-per-power law, and the API."""

from __future__ import annotations

import math

import pytest

from app.engine_core.rocket.electric import AMU, E, G0, mission, thruster
from app.engine_core.rocket.gallery import ELECTRIC_THRUSTERS
from app.main import thrust_electric, thrust_electric_presets
from app.schemas_rocket import ThrustElectricInput


@pytest.mark.parametrize("g", ELECTRIC_THRUSTERS, ids=[g["id"] for g in ELECTRIC_THRUSTERS])
def test_published_operating_points(g):
    r = thruster(g["kind"], g["propellant"], g["voltage_V"], g["current_A"])
    tol_T = 0.12 if g["id"] == "pps5000" else 0.05   # the newer PPS-5000 beats the typical-efficiency model
    assert r["thrust_N"] == pytest.approx(g["published"]["thrust_N"], rel=tol_T)
    assert r["isp_s"] == pytest.approx(g["published"]["isp_s"], rel=0.05)
    assert r["power_W"] == pytest.approx(g["published"]["power_W"], rel=0.05)


def test_ion_speed_and_thrust_per_power():
    r = thruster("ion", "Xe", 1000.0, 1.0)
    assert r["ion_velocity_m_s"] == pytest.approx(math.sqrt(2 * E * 1000 / (131.293 * AMU)), rel=1e-12)
    # T / P = 2 eta / (g0 Isp)
    assert r["thrust_per_power_mN_kW"] / 1e6 == pytest.approx(2 * r["efficiency"] / (G0 * r["isp_s"]), rel=1e-9)


def test_lighter_ions_trade_thrust_for_isp():
    xe, kr, ar = (thruster("hall", p, 300.0, 4.5) for p in ("Xe", "Kr", "Ar"))
    assert xe["isp_s"] < kr["isp_s"] < ar["isp_s"]
    assert xe["thrust_per_power_mN_kW"] > kr["thrust_per_power_mN_kW"] > ar["thrust_per_power_mN_kW"]


def test_rocket_equation():
    m = mission(0.1, 3e-6, 3000.0, 1000.0, 400.0)
    assert m["delta_v_m_s"] == pytest.approx(3000 * G0 * math.log(1400 / 1000), rel=1e-12)
    assert m["firing_time_s"] == pytest.approx(400 / 3e-6, rel=1e-12)


def test_api():
    for g in thrust_electric_presets():
        out = thrust_electric(ThrustElectricInput(kind=g["kind"], propellant=g["propellant"], voltage_V=g["voltage_V"], current_A=g["current_A"]))
        assert out.thrust_N > 0 and len(out.sweep) == 25 and out.delta_v_m_s > 0


def test_beam_figures_for_the_plume_simulation():
    """plume.js starts its beam from these: beam current, ion mass flow, and the neutral flow left over."""
    from app.engine_core.rocket.electric import AMU, E, thruster

    ion = thruster("ion", "Xe", 1100.0, 1.76)
    assert ion["beam_current_A"] == 1.76
    assert abs(ion["ion_mass_flow_kg_s"] - 1.76 * 131.293 * AMU / E) < 1e-12
    assert ion["mass_flow_kg_s"] > ion["ion_mass_flow_kg_s"]
    assert abs(ion["thrust_N"] - ion["thrust_factor"] * ion["ion_mass_flow_kg_s"] * ion["ion_velocity_m_s"]) < 1e-9
    hall = thruster("hall", "Kr", 300.0, 4.5)
    assert abs(hall["beam_current_A"] - 0.76 * 4.5) < 1e-12
    assert hall["ion_mass_amu"] == 83.798


def test_page_loads_the_plume_simulation():
    from pathlib import Path

    html = Path("app/static/thrust/index.html").read_text(encoding="utf-8")
    assert "/lab/thrust/plume.js" in html and 'id="ePlume"' in html
    js = Path("app/static/thrust/plume.js").read_text(encoding="utf-8")
    assert "window.PlumeSim" in js
