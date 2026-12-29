"""The validation page and the report endpoint behind it.

The page's entire worth is that it publishes disagreement it did not have to
publish. These tests defend that specifically: the figures must be computed
server-side from the live solver rather than baked into the HTML, the page must
state what it does *not* validate, and it must not quietly become a marketing
page if the numbers get worse.
"""

from __future__ import annotations

from pathlib import Path

from app import benchmarks
from app.main import validation_page, validation_report

_ROOT = Path(__file__).resolve().parent.parent
_STATIC = _ROOT / "app" / "static"
_PAGE = (_STATIC / "validation.html").read_text(encoding="utf-8")


# --------------------------------------------------------------------------- #
# routing
# --------------------------------------------------------------------------- #
def test_the_page_is_served_at_a_clean_url() -> None:
    response = validation_page()
    assert Path(response.path).name == "validation.html"
    assert Path(response.path).exists()


def test_the_report_is_reachable_and_complete() -> None:
    report = validation_report()
    assert report.summary.count >= 20
    assert len(report.cases) == report.summary.count
    for case in report.cases:
        assert case.icao_uid
        assert case.reference_tsfc_kg_per_N_s > 0
        assert case.predicted_tsfc_kg_per_N_s > 0


# --------------------------------------------------------------------------- #
# the page must not be able to drift from the solver
# --------------------------------------------------------------------------- #
_SCRIPT = (_STATIC / "ds" / "validation.js").read_text(encoding="utf-8")


def test_the_figures_are_fetched_not_hard_coded() -> None:
    # Numbers typed into the page would go stale the first time the solver changed.
    assert "/validation/benchmarks" in _SCRIPT
    for level in (0, 1):
        for case in validation_report(level).cases:
            for text in (_PAGE, _SCRIPT):
                assert f"{case.error_percent:.1f}%" not in text


def test_the_page_carries_no_physics_of_its_own() -> None:
    for banned in ("enthalpy", "isentropic", "pressure_ratio *"):
        assert banned not in _SCRIPT


# --------------------------------------------------------------------------- #
# honesty surface
# --------------------------------------------------------------------------- #
def test_the_page_says_what_it_does_not_validate() -> None:
    report = validation_report()
    assert "mass flow" in report.not_validated
    assert "circular" in report.not_validated
    assert "not_validated" in _SCRIPT and "does_not_show" in _SCRIPT


def test_errors_carry_their_proper_names() -> None:
    # A signed mean and an absolute mean are different claims, and percentages are not kilograms.
    for name in ("Mean signed percentage error", "Mean absolute percentage error", "RMSE"):
        assert name in _SCRIPT or name in _PAGE or name in (_ROOT / "app" / "data" / "benchmarks.json").read_text(encoding="utf-8")


def test_the_page_credits_its_sources() -> None:
    assert "references" in _SCRIPT
    ids = {r["id"] for r in benchmarks.references()["references"]}
    assert {"icao-edb", "sun2020"} <= ids


def test_the_direction_of_the_error_is_what_the_text_says() -> None:
    # The copy says fuel consumption reads high on average at both levels. If that ever flips, the copy is wrong.
    for level in (0, 1):
        assert validation_report(level).summary.mean_signed_error_percent > 0
