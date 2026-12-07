"""Pydantic v2 request and response schemas for the EF Lab V3.0 API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


SourceKind = Literal[
    "demo_showcase",
    "ai_policy_20230713",
    "esg_guide_20240412",
    "filing_text_sample",
    "custom",
]
MarketMode = Literal["demo", "akshare", "local"]
ModelKind = Literal["market", "market_adjusted", "industry", "ff3", "ff5", "carhart"]


class StudyRunRequest(BaseModel):
    source: SourceKind = "demo_showcase"
    title: str | None = None
    events: list[dict[str, Any]] | None = None
    factors: list[dict[str, Any]] | None = None
    market_mode: MarketMode = "demo"
    model: ModelKind = "market"
    benchmark: str = "000300"
    adjust: str = "qfq"
    estimation_window: tuple[int, int] = (-250, -31)
    path_window: tuple[int, int] = (-10, 10)
    regression_window: tuple[int, int] = (-1, 1)
    event_windows: list[tuple[int, int]] = Field(
        default_factory=lambda: [(-1, 1), (-3, 3), (-5, 5)]
    )
    anticipation_window: tuple[int, int] | None = (-10, -6)
    run_placebo: bool = True
    placebo_draws: int = Field(default=100, ge=0, le=500)
    winsorize: float = Field(default=0.0, ge=0.0, lt=0.2)
    market_lags: int = Field(default=0, ge=0, le=1)
    drop_event_day_limit: bool = False
    include_peer_count: bool = False
    two_way_cluster: bool = True
    industries: list[str] | None = None
    event_types: list[str] | None = None
    covariates: list[str] | None = None
    seed: int = 20240101

    @field_validator("benchmark")
    @classmethod
    def _clean_benchmark(cls, value: str) -> str:
        text = str(value or "000300").strip()
        return text or "000300"


class AuditRequest(BaseModel):
    events: list[dict[str, Any]] = Field(default_factory=list)


class RobustnessRequest(BaseModel):
    include_ch3: bool = True
    include_industry: bool = True


class PlaceboRequest(BaseModel):
    draws: int = Field(default=100, ge=20, le=500)
