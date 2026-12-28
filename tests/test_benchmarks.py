"""The saved benchmark results are the solvers' own, and every statistic means what its name says."""

from __future__ import annotations

import json
import math

import numpy as np
import pytest

from app import benchmarks as B
from app.engine_core import accuracy as A
from app.engine_core import validation as V

SAVED = B.saved()


def _same(a, b, where: str) -> None:
    if isinstance(a, dict):
        assert set(a) == set(b), where
        for k in a:
            _same(a[k], b[k], f"{where}.{k}")
    elif isinstance(a, list):
        assert len(a) == len(b), where
        for i, (x, y) in enumerate(zip(a, b)):
            _same(x, y, f"{where}[{i}]")
    elif isinstance(a, (int, float)) and not isinstance(a, bool) and isinstance(b, (int, float)):
        assert math.isclose(a, b, rel_tol=1e-6, abs_tol=1e-9), f"{where}: saved {a}, solver {b}"
    else:
        assert a == b, where


@pytest.mark.parametrize("group", list(B.BUILDERS))
def test_saved_results_are_what_the_solvers_return_now(group: str) -> None:
    for rec in B.BUILDERS[group]():
        rec = json.loads(json.dumps(rec))
        _same(next(r for r in SAVED["records"] if r["id"] == rec["id"]), rec, rec["id"])


def test_the_paired_comparison_is_current() -> None:
    _same(SAVED["paired_jets"], json.loads(json.dumps(B.paired_jets())), "paired")


# --- the statistics, against NumPy and by hand ---------------------------------------------------------------------
REF, PRED = [10.0, 20.0, 40.0, 50.0], [11.0, 18.0, 44.0, 50.0]
CASES = [{"id": str(i), "name": str(i), "reference": r, "predicted": p} for i, (r, p) in enumerate(zip(REF, PRED))]


def test_signed_and_absolute_errors_are_not_confused() -> None:
    a = A.agreement(CASES)
    assert a["mspe"] == pytest.approx((10 - 10 + 10 + 0) / 4)
    assert a["mape"] == pytest.approx((10 + 10 + 10 + 0) / 4)
    assert a["maxape"] == pytest.approx(10)
    assert a["mdape"] == pytest.approx(np.median([10, 10, 10, 0]))
    assert a["mean_error"] == pytest.approx(np.mean(np.subtract(PRED, REF)))
    assert a["mae"] == pytest.approx(np.mean(np.abs(np.subtract(PRED, REF))))
    assert a["rmse"] == pytest.approx(np.sqrt(np.mean(np.subtract(PRED, REF) ** 2)))
    assert (a["over"], a["under"]) == (2, 1)


def test_the_median_of_an_even_set_is_the_average_of_the_middle_two() -> None:
    cases = [{"id": str(i), "name": "", "reference": 100.0, "predicted": 100.0 + e} for i, e in enumerate((1, 2, 4, 9))]
    assert A.agreement(cases)["mdape"] == pytest.approx(3.0)


@pytest.mark.parametrize("q", [0.0, 0.05, 0.25, 0.5, 0.9, 1.0])
def test_quantiles_match_numpy(q: float) -> None:
    v = sorted([3.0, 1.0, 4.0, 1.5, 9.0, 2.6])
    assert A.quantile(v, q) == pytest.approx(np.quantile(v, q))


def test_a_reference_near_zero_gets_no_percentage_but_still_counts() -> None:
    a = A.agreement([*CASES, {"id": "z", "name": "zero", "reference": 0.0, "predicted": 0.5}], near_zero=1e-9)
    assert a["evaluated"] == 5 and [n["id"] for n in a["no_percentage"]] == ["z"]
    assert a["mape"] == pytest.approx(7.5) and math.isfinite(a["mae"])


def test_failed_and_excluded_cases_are_named() -> None:
    a = A.agreement([*CASES, {"id": "f", "name": "f", "reference": 1.0, "failed": "no solution"}, {"id": "x", "name": "x", "excluded": "no reference"}])
    assert (a["attempted"], a["evaluated"]) == (6, 4)
    assert a["failed"][0]["reason"] == "no solution" and a["excluded"][0]["reason"] == "no reference"


def test_the_paired_comparison_needs_the_same_cases() -> None:
    with pytest.raises(ValueError):
        A.paired(((1.0, 2.0),), ((1.5, 2.0),))


# --- the records -----------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("rec", SAVED["records"], ids=lambda r: r["id"])
def test_each_record_says_what_it_is_and_what_it_is_not(rec: dict) -> None:
    assert rec["kind"] in B.KINDS and rec["lab"] in B.LABS
    if rec["kind"] == "missing":
        return
    assert rec["shows"] and rec["does_not_show"]
    text = json.dumps(rec)
    assert "NaN" not in text and "Infinity" not in text
    if rec["kind"] in ("experimental", "published"):
        assert rec["references"] and rec["reference_kind"]
        assert all("predicted" in c or c.get("failed") or c.get("excluded") for c in rec["cases"])
    assert B.as_csv(rec).startswith("# Title")


def test_fitted_figures_never_reach_a_comparison() -> None:
    fitted = {c["id"] for r in SAVED["records"] if r["kind"] == "calibration" for c in r["cases"]}
    assert fitted and not fitted & {c["id"] for r in SAVED["records"] if r["kind"] != "calibration" for c in r["cases"]}


def test_the_piston_data_is_consistent_with_itself() -> None:
    """Power and specific consumption are arithmetic on torque, speed and fuel flow, which catches a mistyped value."""
    for r in B.gx160_data()["rows"]:
        assert 2 * math.pi * r["rpm"] * r["torque_Nm"] / 60e3 == pytest.approx(r["power_kW"], abs=0.006)
        assert 3600 * r["fuel_g_s"] / r["power_kW"] == pytest.approx(r["bsfc_g_kWh"], abs=1.5)


def test_the_library_is_solved_at_the_certified_condition() -> None:
    """Certification is static. Until 28 December 2026 every engine was solved at Mach 0.05; the study keeps that case."""
    assert V.SEA_LEVEL_STATIC == {"altitude_m": 0.0, "mach": 0.0}
    old = next(r for r in V.condition_study(0) if r["id"] == "mach")
    assert old["mspe"] == pytest.approx(19.19, abs=0.01)


def test_the_references_are_complete_and_honest_about_what_was_read() -> None:
    for r in B.references()["references"]:
        assert r["status"] in ("read", "record", "named") and r["used_for"] and r["used_in"]
        assert r["status"] == "named" or r.get("url", "").startswith("https://")
        assert (r["classification"] == "Unverified") == (r["status"] == "named")
        for f in r["used_in"]:
            assert (B.DATA.parent.parent / f).exists(), f
