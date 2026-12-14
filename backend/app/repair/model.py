from typing import Literal

from pydantic import BaseModel, Field

from app.audit.model import ConceptStatus, RescuedToken, SignedAuditEnvelope


class RepairAnswer(BaseModel):
    concept_id: str = Field(max_length=64)
    answer_text: str = Field(max_length=1000)


class RepairRequest(BaseModel):
    envelope: SignedAuditEnvelope
    responses: list[RepairAnswer] = Field(min_length=1, max_length=8)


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
