"""Response models for the certified-engine validation report.

The report is computed server-side from the same solver the console calls, so
the page can never quietly drift from the physics it claims to be reporting on.
"""

from __future__ import annotations

from pydantic import BaseModel, Field


class ValidationCaseOutput(BaseModel):
    """One certified engine, and how far the solver is from it."""

    icao_uid: str = Field(..., description="ICAO engine UID. Check any figure against the databank.")
    name: str
    manufacturer: str
    bypass_ratio: float = Field(..., description="Published.")
    overall_pressure_ratio: float = Field(..., description="Published.")
    turbine_inlet_temperature_K: float = Field(
        ..., description="Assumed from published pressure ratio, not databank data."
    )
    reference_tsfc_kg_per_N_s: float = Field(
        ..., description="Certified: takeoff fuel flow divided by rated sea-level-static thrust."
    )
    predicted_tsfc_kg_per_N_s: float = Field(..., description="PropulsionLab, at the shared assumption set.")
    error_percent: float = Field(..., description="Signed: positive means the solver over-predicts fuel burn.")


class ValidationSummaryOutput(BaseModel):
    """Headline agreement, including the parts that do not flatter the model."""

    count: int
    over_count: int = Field(0, description="Engines whose predicted TSFC exceeds the certified figure.")
    mean_signed_error_percent: float
    mean_absolute_error_percent: float
    median_absolute_error_percent: float
    worst_absolute_error_percent: float
    rank_correlation: float = Field(
        ...,
        description=(
            "Spearman rank correlation against certified TSFC. This is the trend "
            "question (whether the solver orders real engines the way "
            "certification does) and it survives a systematic offset."
        ),
    )

    confidence_level: float = Field(
        ..., description="Coverage of every interval below. 0.95 means a 95% interval."
    )
    bootstrap_iterations: int = Field(
        ..., description="Resamples behind each interval. The seed is fixed, so these figures do not move between runs."
    )
    mean_signed_error_percent_interval: tuple[float, float] = Field(
        ...,
        description=(
            "Percentile interval on the bias. An interval clear of zero means the "
            "offset is a property of the model, not of which engines happen to be "
            "certified."
        ),
    )
    mean_absolute_error_percent_interval: tuple[float, float]
    rank_correlation_interval: tuple[float, float] = Field(
        ...,
        description=(
            "Percentile interval on the trend. Wide, because ranking 26 engines is "
            "a weaker claim than a single correlation figure makes it sound."
        ),
    )


class ValidationReportOutput(BaseModel):
    """The full report: what was compared, against what, and how it went."""

    summary: ValidationSummaryOutput
    cases: list[ValidationCaseOutput]
    fidelity_level: int = Field(0, description="0: constant-cp solver (the console's). 1: variable-property solver.")
    assumptions: dict[str, float] = Field(
        ..., description="Applied identically to every engine. Never fitted per engine."
    )
    validated_quantity: str
    not_validated: str
    primary_source: str
    intermediary_source: str
    source_note: str


class CompareCase(BaseModel):
    name: str = Field(default="", max_length=120)
    reference: float = Field(description="The measured or published value.", allow_inf_nan=False)
    predicted: float = Field(description="What the model gives at the same condition, in the same unit.", allow_inf_nan=False)


class CompareInput(BaseModel):
    """Pairs of values to compare. Nothing is stored."""

    cases: list[CompareCase] = Field(min_length=1, max_length=5000)
    near_zero: float = Field(default=0.0, ge=0, description="A percentage is not quoted for a reference no larger than this.")
