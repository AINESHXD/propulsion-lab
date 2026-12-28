"""Agreement statistics for any comparison of predictions with references, under one set of names.

Every page, export and test that quotes an error uses this module, so a figure cannot carry two names or two values.

    error                     e  = predicted - reference            in the quantity's own units
    percentage error          pe = 100 e / |reference|              undefined when the reference is close to zero
    MSPE                      mean of pe, sign kept: the bias. Errors of opposite sign cancel.
    MAPE                      mean of |pe|: the typical size of the error. Never negative, never below |MSPE|.
    MdAPE                     median of |pe|
    MaxAPE                    largest |pe|
    mean error, MAE, RMSE     the same ideas in the quantity's own units

"MSPE" here is the mean SIGNED percentage error. Some texts use the letters for the mean squared one, so the words are
always written out beside them. Nothing is rounded here: rounding is for display.
"""

from __future__ import annotations

import math
import random
from collections.abc import Callable, Sequence
from functools import lru_cache
from typing import Any

BOOTSTRAP_ITERATIONS = 4000
BOOTSTRAP_SEED = 20260315
CONFIDENCE_LEVEL = 0.95

NAMES: dict[str, dict[str, str]] = {
    "mspe": {"short": "MSPE", "name": "Mean signed percentage error", "unit": "%",
             "means": "The bias. Positive: the model reads high on average. Errors of opposite sign cancel, so it can be near zero while single errors are large."},
    "mape": {"short": "MAPE", "name": "Mean absolute percentage error", "unit": "%",
             "means": "The typical size of an error, ignoring its sign. It is never smaller than the size of the bias."},
    "mdape": {"short": "MdAPE", "name": "Median absolute percentage error", "unit": "%",
              "means": "Half of the cases have a smaller error than this, half a larger one. One bad case barely moves it."},
    "maxape": {"short": "MaxAPE", "name": "Maximum absolute percentage error", "unit": "%",
               "means": "The single worst case in the set. It depends on one point and grows as cases are added."},
    "iqr": {"short": "IQR", "name": "Interquartile range of the signed percentage error", "unit": "points",
            "means": "The width of the middle half of the errors: how spread out they are around the bias."},
    "mean_error": {"short": "ME", "name": "Mean error", "unit": "", "means": "The bias in the quantity's own units."},
    "mae": {"short": "MAE", "name": "Mean absolute error", "unit": "", "means": "The typical size of an error in the quantity's own units."},
    "rmse": {"short": "RMSE", "name": "Root mean square error", "unit": "",
             "means": "Like the mean absolute error, but large errors count for more."},
    "rank_correlation": {"short": "Spearman rho", "name": "Rank correlation", "unit": "",
                         "means": "Whether the model puts the cases in the same order as the references. 1 is the same order, 0 is no relation. A constant offset does not change it."},
}
PERCENT_KEYS = ("mspe", "mape", "mdape", "maxape")
INTERVALS = ("mspe", "mape", "mdape", "rank_correlation")


def ranks(values: Sequence[float]) -> list[float]:
    """Ranks from zero, with tied values sharing their average rank."""

    order = sorted(range(len(values)), key=lambda i: values[i])
    out = [0.0] * len(values)
    start = 0
    while start < len(order):
        end = start
        while end + 1 < len(order) and values[order[end + 1]] == values[order[start]]:
            end += 1
        for position in range(start, end + 1):
            out[order[position]] = (start + end) / 2.0
        start = end + 1
    return out


def spearman(xs: Sequence[float], ys: Sequence[float]) -> float:
    """Rank correlation as Pearson's r on midranks, valid with ties (which resampling always creates)."""

    rx, ry = ranks(xs), ranks(ys)
    n = len(rx)
    if n < 2:
        return float("nan")
    mx, my = sum(rx) / n, sum(ry) / n
    cov = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    vx, vy = sum((a - mx) ** 2 for a in rx), sum((b - my) ** 2 for b in ry)
    return float("nan") if vx <= 0 or vy <= 0 else cov / math.sqrt(vx * vy)


def quantile(sorted_values: Sequence[float], q: float) -> float:
    """Quantile of an already sorted list, linear between order statistics (Hyndman and Fan type 7, as NumPy)."""

    if not sorted_values:
        return float("nan")
    position = q * (len(sorted_values) - 1)
    low = math.floor(position)
    high = min(low + 1, len(sorted_values) - 1)
    return sorted_values[low] + (sorted_values[high] - sorted_values[low]) * (position - low)


def _mean(values: Sequence[float]) -> float:
    return sum(values) / len(values) if values else float("nan")


def percentage_error(reference: float, predicted: float, near_zero: float = 0.0) -> float | None:
    """100 (predicted - reference) / |reference|, or None where the reference is too close to zero to divide by."""

    if not (math.isfinite(reference) and math.isfinite(predicted)) or abs(reference) <= near_zero:
        return None
    return 100.0 * (predicted - reference) / abs(reference)


def _point(pairs: Sequence[tuple[float, float]], near_zero: float = 0.0) -> dict[str, float]:
    """Every point statistic for one set of (reference, predicted) pairs. Each bootstrap draw goes through here too."""

    pes = sorted(p for p in (percentage_error(r, q, near_zero) for r, q in pairs) if p is not None)
    ape = sorted(abs(p) for p in pes)
    errors = [q - r for r, q in pairs]
    return {
        "mspe": _mean(pes), "mape": _mean(ape), "mdape": quantile(ape, 0.5), "maxape": ape[-1] if ape else float("nan"),
        "iqr": quantile(pes, 0.75) - quantile(pes, 0.25),
        "mean_error": _mean(errors), "mae": _mean([abs(e) for e in errors]),
        "rmse": math.sqrt(_mean([e * e for e in errors])) if errors else float("nan"),
        "rank_correlation": spearman([r for r, _ in pairs], [q for _, q in pairs]),
    }


def _bootstrap(n: int, statistic: Callable[[list[int]], dict[str, float]], keys: Sequence[str]) -> dict[str, tuple[float, float]]:
    """Percentile intervals from resampling n cases with replacement, with a fixed seed so they never move between runs."""

    rng = random.Random(BOOTSTRAP_SEED)
    draws: dict[str, list[float]] = {k: [] for k in keys}
    for _ in range(BOOTSTRAP_ITERATIONS):
        stats = statistic([rng.randrange(n) for _ in range(n)])
        for k in keys:
            if not math.isnan(stats[k]):  # a draw with no spread has no rank correlation; it adds nothing
                draws[k].append(stats[k])
    tail = (1.0 - CONFIDENCE_LEVEL) / 2.0
    return {k: (quantile(v, tail), quantile(v, 1.0 - tail)) for k, v in ((k, sorted(v)) for k, v in draws.items())}


@lru_cache(maxsize=16)
def intervals(pairs: tuple[tuple[float, float], ...], near_zero: float = 0.0) -> dict[str, tuple[float, float]]:
    """Intervals for one set. They describe the choice of cases only: an error every case shares is invisible here."""

    if len(pairs) < 8:  # too few cases for a resampled range to mean anything
        return {}
    return _bootstrap(len(pairs), lambda draw: _point([pairs[i] for i in draw], near_zero), INTERVALS)


def agreement(cases: Sequence[dict[str, Any]], *, near_zero: float = 0.0, with_intervals: bool = True) -> dict[str, Any]:
    """Statistics for a list of cases, with the count of every case that was attempted.

    A case is {id, name, reference, predicted} or {id, name, reference, failed: reason} or {id, name, excluded: reason}.
    Failed and excluded cases are counted and named, never dropped quietly.
    """

    failed = [{"id": c["id"], "name": c["name"], "reason": c["failed"]} for c in cases if c.get("failed")]
    excluded = [{"id": c["id"], "name": c["name"], "reason": c["excluded"]} for c in cases if c.get("excluded")]
    ok = [c for c in cases if not c.get("failed") and not c.get("excluded")]
    pairs = tuple((float(c["reference"]), float(c["predicted"])) for c in ok)
    pes = [percentage_error(r, q, near_zero) for r, q in pairs]
    no_percent = [{"id": c["id"], "name": c["name"], "reason": "reference too close to zero for a percentage"} for c, p in zip(ok, pes) if p is None]
    known = sorted(p for p in pes if p is not None)
    q1, q3 = quantile(known, 0.25), quantile(known, 0.75)
    outliers = [{"id": c["id"], "name": c["name"], "percent": p} for c, p in zip(ok, pes)
                if p is not None and len(known) >= 8 and (p < q1 - 1.5 * (q3 - q1) or p > q3 + 1.5 * (q3 - q1))]
    return {
        **_point(pairs, near_zero),
        "quantiles": {f"p{round(q * 100):02d}": quantile(known, q) for q in (0.05, 0.25, 0.5, 0.75, 0.95)},
        "over": sum(1 for r, q in pairs if q > r), "under": sum(1 for r, q in pairs if q < r),
        "attempted": len(cases), "evaluated": len(ok), "failed": failed, "excluded": excluded, "no_percentage": no_percent,
        "outliers": outliers,
        "intervals": {k: list(v) for k, v in intervals(pairs, near_zero).items()} if with_intervals else {},
        "confidence_level": CONFIDENCE_LEVEL, "bootstrap_iterations": BOOTSTRAP_ITERATIONS,
    }


@lru_cache(maxsize=8)
def paired(first: tuple[tuple[float, float], ...], second: tuple[tuple[float, float], ...]) -> dict[str, Any]:
    """Two models on the same cases: the change in absolute percentage error, case by case, then its mean and interval."""

    if len(first) != len(second) or any(a[0] != b[0] for a, b in zip(first, second)):
        raise ValueError("A paired comparison needs the same cases, with the same references, in the same order.")
    change = [abs(percentage_error(*b) or 0.0) - abs(percentage_error(*a) or 0.0) for a, b in zip(first, second)]
    n = len(change)
    ci = _bootstrap(n, lambda draw: {"d": _mean([change[i] for i in draw])}, ("d",))["d"] if n >= 8 else None
    better = sum(1 for d in change if d < 0)
    worse = sum(1 for d in change if d > 0)
    # exact two-sided sign test: how often would a fair coin split the cases at least this unevenly?
    m, k = better + worse, max(better, worse)
    p = min(1.0, 2.0 * sum(math.comb(m, i) for i in range(k, m + 1)) / 2**m) if m else 1.0
    return {"cases": n, "improved": better, "worsened": worse, "unchanged": n - m, "mean_change_points": _mean(change),
            "mean_change_interval": list(ci) if ci else None, "sign_test_p": p, "change_points": change}
