"""What a laboratory sends to have a report written: the inputs to solve, and what the reader recorded."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

Finite = Field(..., allow_inf_nan=False)


class ReportQuantity(BaseModel):
    id: str = Field(max_length=40)
    label: str = Field(max_length=80)
    value: float = Finite
    unit: str = Field("", max_length=20)


class ReportRun(BaseModel):
    id: str = Field(max_length=24)
    name: str = Field(max_length=80)
    engine: str = Field("", max_length=120)
    fidelity: str = Field("", max_length=160)
    solver: str = Field("", max_length=30)
    notes: str = Field("", max_length=2000)
    results: list[ReportQuantity] = Field(max_length=40)
    changed: list[tuple[str, str, str]] = Field([], max_length=12)


class ReportReference(BaseModel):
    quantity: str = Field(max_length=40)
    label: str = Field(max_length=80)
    value: float = Finite
    unit: str = Field("", max_length=20)
    plus: float | None = Field(None, gt=0, allow_inf_nan=False)
    kind: Literal["Measured", "Published reference", "Estimated"]
    source: str = Field(min_length=1, max_length=500)
    condition: str = Field("", max_length=300)


class ReportStudy(BaseModel):
    title: str = Field("", max_length=120)
    author: str = Field("", max_length=120)
    question: str = Field("", max_length=12000)
    assumptions: str = Field("", max_length=12000)
    notes: str = Field("", max_length=12000)
    conclusions: str = Field("", max_length=12000)
    runs: list[ReportRun] = Field([], max_length=60)
    references: list[ReportReference] = Field([], max_length=200)
    base: str | None = Field(None, max_length=24)


class ReportInput(BaseModel):
    route: str = Field(max_length=80, description="The route that solves this engine, for example /simulate/turbofan.")
    input: dict[str, Any] = Field(description="The body for that route.")
    engine: str = Field("Engine", max_length=120)
    study: ReportStudy = ReportStudy()
