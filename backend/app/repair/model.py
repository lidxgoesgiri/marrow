from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.audit.model import ConceptStatus, RescuedToken, SignedAuditEnvelope

# Dates far outside a school career would overflow when review days are added.
StudyDay = Annotated[date, Field(ge=date(2020, 1, 1), le=date(2100, 12, 31))]


class RepairAnswer(BaseModel):
    concept_id: str = Field(max_length=64)
    answer_text: str = Field(max_length=1000)


class RepairRequest(BaseModel):
    envelope: SignedAuditEnvelope
    responses: list[RepairAnswer] = Field(min_length=1, max_length=8)
    base_date_iso: StudyDay | None = Field(
        default=None,
        description="The learner's local study day; review dates count from it. Defaults to today (UTC).",
    )


class RepairOutcome(BaseModel):
    concept_id: str
    label: str
    repaired: bool
    status_before: ConceptStatus
    status_after: ConceptStatus
    matched_terms: list[str]
    missing_terms: list[str]
    rescued_tokens: list[RescuedToken]
    feedback: str


class SpacedReviewItem(BaseModel):
    concept_id: str
    label: str
    prompt: str
    interval_days: Literal[3, 7]
    due_date: str = Field(description="YYYY-MM-DD")


class RepairResponse(BaseModel):
    envelope: SignedAuditEnvelope
    initial_score: int
    updated_score: int
    score_gain: int
    repaired_ids: list[str]
    concept_outcomes: list[RepairOutcome]
    spaced_reviews: list[SpacedReviewItem]
