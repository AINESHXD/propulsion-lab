"""A machine without Cantera gives the same emissions as one with it, and says what its CO is worth."""

from __future__ import annotations

import json
import math
from pathlib import Path

import pytest

from app.engine_core import emissions as em
from app.engine_core.gas_service import is_cantera_available

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "app" / "static"
CO = json.loads((ROOT / "docs" / "platform" / "data" / "co_databank.json").read_text(encoding="utf-8"))
POINTS = [(554.3, 4.68, 0.0257), (480.0, 5.0, 0.010), (620.0, 12.0, 0.016), (720.0, 20.0, 0.019), (820.0, 30.0, 0.0225),
          (955.0, 46.5, 0.0263), (310.0, 0.9, 0.031), (900.0, 30.0, 0.0424), (900.0, 30.0, 0.0428), (650.0, 9.0, 0.060)]


@pytest.fixture
def hosted(monkeypatch: pytest.MonkeyPatch) -> None:
    """The hosted site: no Cantera."""
    monkeypatch.setattr(em, "is_cantera_available", lambda: False)
    em.far_stoichiometric.cache_clear()
    yield
    em.far_stoichiometric.cache_clear()


@pytest.mark.skipif(not is_cantera_available(), reason="Cantera not installed")
@pytest.mark.parametrize("t3,p,far", POINTS)
def test_the_table_agrees_with_a_direct_solution(t3: float, p: float, far: float) -> None:
    direct = em.combustor_emissions(t3, p * em.ATM_PA, far)
    read = em.network_from_table(t3, p * em.ATM_PA, far)
    assert direct.source == "reactor-network" and read is not None
    assert read.ei_nox_g_per_kg == pytest.approx(direct.ei_nox_g_per_kg, rel=0.03)
    assert read.ei_co_g_per_kg == pytest.approx(direct.ei_co_g_per_kg, rel=0.20)
    assert read.ei_co2_g_per_kg == pytest.approx(direct.ei_co2_g_per_kg, rel=0.003)
    assert read.ei_h2o_g_per_kg == pytest.approx(direct.ei_h2o_g_per_kg, rel=0.003)
    assert read.primary_zone_temperature_K == pytest.approx(direct.primary_zone_temperature_K, rel=1e-3)
    assert read.phi_overall == pytest.approx(direct.phi_overall, rel=1e-6)
    assert direct.ei_hc_g_per_kg < 1e-9 and read.ei_hc_g_per_kg == 0.0


def test_the_hosted_site_reads_the_network(hosted: None) -> None:
    r = em.combustor_emissions(554.3, 4.68 * em.ATM_PA, 0.0257)
    assert r.source == "reactor-network-table"
    assert r.ei_co_g_per_kg < 0.2, "the old formula gave 37"
    assert any("not an estimate for an engine" in n for n in r.notes)


@pytest.mark.parametrize("change", [{"phi_primary": 0.8}, {"tau_primary_s": 0.003}, {"n_dilution": 9}, {"fuel": "C3H8"}])
def test_a_setup_the_table_does_not_hold_gives_no_co(hosted: None, change: dict) -> None:
    r = em.combustor_emissions(820.0, 30.0 * em.ATM_PA, 0.0225, **change)
    assert r.source == "correlation" and math.isfinite(r.ei_nox_g_per_kg)
    assert r.ei_co_g_per_kg is None and r.ei_hc_g_per_kg is None


def test_outside_the_table_is_not_clamped(hosted: None) -> None:
    assert em.network_from_table(820.0, 120.0 * em.ATM_PA, 0.02) is None
    assert em.network_from_table(820.0, 30.0 * em.ATM_PA, 0.0005) is None
    assert em.combustor_emissions(820.0, 120.0 * em.ATM_PA, 0.02).ei_co_g_per_kg is None


def test_the_table_was_built_at_the_current_settings() -> None:
    t = em._table()
    assert (t["fuel"], t["phi_primary"], t["tau_primary_s"], t["tau_secondary_s"], t["n_dilution"]) == (
        "CH4", em.PHI_PRIMARY_DEFAULT, em.TAU_PRIMARY_S_DEFAULT, em.TAU_SECONDARY_S_DEFAULT, em.N_DILUTION_DEFAULT)


def test_the_stated_comparison_with_certified_engines_is_the_computed_one() -> None:
    import sys
    sys.path.insert(0, str(ROOT / "scripts"))
    from study_co_emissions import study

    now = study()
    assert now == CO["comparison"]
    take_off, idle = now["take_off"], now["idle"]
    assert len(take_off["engines"]) == 26
    note = em._CO_NOTE
    assert f"{take_off['median_measured']:.1f} g/kg at take-off" in note and f"{idle['median_measured']:.0f} g/kg at idle" in note
    assert f"about {take_off['median_network']:.2f}" in note and idle["network_range"][1] < 4


def test_the_page_says_what_the_co_figure_is() -> None:
    assert "CO, ideal mixing" in (STATIC / "index.html").read_text(encoding="utf-8")
    js = (STATIC / "app.js").read_text(encoding="utf-8")
    assert "not an engine estimate" in js and "Cantera unavailable" not in js
