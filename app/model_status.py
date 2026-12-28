"""Shared result envelope for every DAS LABS solver route (roadmap P1-4).

Each single-point result carries a ``model_status`` block saying which rung of
the fidelity ladder produced it (docs/platform/PHYSICS_GAPS.md) and whether the
result is valid. ``valid`` is False only for a stated, checkable reason: the
model was run outside what it can represent (a separated nozzle, a temperature
past a property fit, a split that did not close, propellant ratios outside the
tables). Ordinary operating limits (knock, smoke, surge margin) stay warnings:
the model is still describing them correctly.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

FIDELITY_LABELS = {
    0: "Level 0: constant properties, ideal components",
    1: "Level 1: variable properties or equilibrium tables",
    2: "Level 2: equilibrium products with loss models",
    3: "Level 3: resolved flow or chemistry",
}


class ModelStatus(BaseModel):
    division: str
    model: str
    fidelity_level: int = Field(ge=0, le=3)
    fidelity_label: str
    valid: bool = True
    invalid_reason: str | None = None
    validation: str = Field(
        description="What this model has been compared with, and how it came out (docs/platform/VALIDATION_PLAN.md). "
        "A fitted figure is not a validation and is said to be one.")


VALIDATION = {
    "turbofan": ("Sea-level static TSFC compared with 26 turbofans (ICAO Aircraft Engine Emissions Databank) under one "
                 "fixed assumption set: about 13% high on average at Level 0, about 3% with the Level 1 property "
                 "model on the same assumptions."),
    "uncompared": "Not yet compared with measured data.",
    "liquid": ("Vacuum Isp compared with 7 published engines, all within 3%, with c* efficiency a typical value per "
               "propellant pair rather than a measured one."),
    "solid": ("Shuttle RSRM: burn time and peak pressure were fitted; Isp, peak thrust and propellant mass are "
              "predictions. The hobby motors are representative."),
    "hybrid": "Representative motors only; not compared with measured data.",
    "electric": ("Compared with NSTAR, NEXT, SPT-100 and PPS-5000; the ion comparisons are partly a fit, PPS-5000 "
                 "thrust comes out about a tenth low."),
    "piston": ("Compared with one measured engine, a Honda GX160 on ethanol at full throttle (Torres and others, 2024), with "
               "nothing adjusted: fuel consumption reads about 13% high and torque about 43% high."),
}


def sweep_status(points: list[ModelStatus], refused: int, *, division: str, model: str, level: int,
                 validation: str) -> ModelStatus:
    """The envelope of a sweep: the model and level of its points, and invalid if any computed point is.

    Points the solver refused are listed with their reasons by each route and are not counted as invalid; a
    computed point outside what the model represents is, and the count and the first reason are given."""
    n = len(points) + refused
    if points:
        level = max(p.fidelity_level for p in points)
        model = points[0].model
    bad = [p for p in points if not p.valid]
    desc = f"{model}; sweep of {n} point{'s' if n != 1 else ''}" + (f", {refused} refused" if refused else "")
    reason = (f"{len(bad)} of {len(points)} computed points are outside what the model represents; first: "
              f"{bad[0].invalid_reason}" if bad else None)
    return ModelStatus(division=division, model=desc, fidelity_level=level, fidelity_label=FIDELITY_LABELS[level],
                       valid=reason is None, invalid_reason=reason,
                       validation=points[0].validation if points else VALIDATION[validation])


def status(division: str, model: str, level: int, *, validation: str,
           invalid_reason: str | None = None) -> ModelStatus:
    return ModelStatus(division=division, model=model, fidelity_level=level, fidelity_label=FIDELITY_LABELS[level],
                       valid=invalid_reason is None, invalid_reason=invalid_reason,
                       validation=VALIDATION[validation])
