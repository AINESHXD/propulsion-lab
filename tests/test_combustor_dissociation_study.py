"""Gap 4 study (scripts/study_combustor_dissociation.py): stored results are self-consistent."""

import json
from pathlib import Path

ROWS = json.loads((Path(__file__).resolve().parents[1] / "docs/platform/data/combustor_dissociation.json")
                  .read_text())["rows"]


def test_level1_matches_cantera_frozen():
    """Same frozen products on two independent implementations of the NASA polynomials."""
    assert all(abs(r["frozen_check_percent"]) < 0.01 for r in ROWS)


def test_dissociation_small_at_gas_turbine_temperatures_and_growing():
    for p in {r["p_bar"] for r in ROWS}:
        rs = sorted((r for r in ROWS if r["p_bar"] == p), key=lambda r: r["Tt4_K"])
        d = [r["dissociation_percent"] for r in rs]
        assert all(b > a for a, b in zip(d, d[1:]))
        assert all(r["dissociation_percent"] < 0.2 for r in rs if r["Tt4_K"] <= 1800)
        # equilibrium NO adds to it: an upper bound
        assert all(r["dissociation_and_equilibrium_no_percent"] > r["dissociation_percent"] for r in rs)
    # lower pressure dissociates more (Le Chatelier)
    at = {r["p_bar"]: r["dissociation_percent"] for r in ROWS if r["Tt4_K"] == 2300}
    assert at[10.0] > at[30.0]
