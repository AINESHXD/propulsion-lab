"""Hybrid rocket motors (app/engine_core/rocket/hybrid.py) and their API: the regression law, the O/F shift that
follows from it, mass conservation, and the pressure-flow balance."""

from __future__ import annotations

import math

import pytest

from app.engine_core.rocket.hybrid import FUELS, cstar_ideal, hybrid_motor
from app.main import thrust_hybrid, thrust_hybrid_fuels, thrust_hybrid_presets
from app.schemas_rocket import ThrustHybridInput

PAR = dict(pair="N2O/PARAFFIN", ox_mass_flow_kg_s=1.2, ox_mass_kg=8.0, port_diameter_m=0.055, grain_outer_diameter_m=0.11,
           grain_length_m=0.32, throat_diameter_m=0.026, area_ratio=5.0)
HTPB = dict(pair="N2O/HTPB", ox_mass_flow_kg_s=27.0, ox_mass_kg=2160.0, port_diameter_m=0.29, grain_outer_diameter_m=0.6,
            grain_length_m=3.3, throat_diameter_m=0.11, area_ratio=20.0)


def test_regression_follows_the_flux_law():
    m = hybrid_motor(**PAR)
    for q in m["curve"]:
        G = PAR["ox_mass_flow_kg_s"] / (math.pi * (q["port_diameter_m"] / 2) ** 2)
        assert q["regression_rate_m_s"] == pytest.approx(FUELS["N2O/PARAFFIN"].a * G ** 0.5, rel=1e-9)


def test_mixture_ratio_shift_follows_the_exponent():
    # fuel flow goes as D^(1-2n): constant for paraffin (n = 0.5), rising (O/F falling) for HTPB (n < 0.5)
    p = hybrid_motor(**PAR)
    assert p["final_mixture_ratio"] == pytest.approx(p["initial_mixture_ratio"], rel=1e-6)
    h = hybrid_motor(**HTPB)
    assert h["final_mixture_ratio"] < h["initial_mixture_ratio"]


def test_fuel_burned_matches_the_port_growth():
    m = hybrid_motor(**PAR)
    D0, D1 = PAR["port_diameter_m"], m["final_port_diameter_m"]
    vol = math.pi / 4 * (D1 * D1 - D0 * D0) * PAR["grain_length_m"]
    assert m["fuel_burned_kg"] == pytest.approx(FUELS["N2O/PARAFFIN"].density * vol, rel=0.03)


def test_pressure_balances_the_throat_flow():
    m = hybrid_motor(**PAR)
    q = m["curve"][len(m["curve"]) // 2]
    mdot = PAR["ox_mass_flow_kg_s"] + q["fuel_mass_flow_kg_s"]
    At = math.pi * PAR["throat_diameter_m"] ** 2 / 4
    cs = 0.92 * cstar_ideal("N2O/PARAFFIN", q["mixture_ratio"], q["chamber_pressure_Pa"])
    assert q["chamber_pressure_Pa"] == pytest.approx(mdot * cs / At, rel=2e-3)


def test_api():
    assert {f["id"] for f in thrust_hybrid_fuels()["fuels"]} == {"N2O/HTPB", "N2O/PARAFFIN"}
    for g in thrust_hybrid_presets():
        body = {k: g[k] for k in ThrustHybridInput.model_fields if k in g}
        out = thrust_hybrid(ThrustHybridInput(**body))
        assert out.total_impulse_Ns > 0 and out.isp_s > 150 and not out.warnings
    with pytest.raises(ValueError):
        ThrustHybridInput(ox_mass_flow_kg_s=1, ox_mass_kg=5, port_diameter_m=0.2, grain_outer_diameter_m=0.1, grain_length_m=0.3, throat_diameter_m=0.02)
