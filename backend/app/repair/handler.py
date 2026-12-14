from datetime import UTC, datetime

from fastapi import APIRouter, Depends

from app.audit.envelope import seal, unseal
from app.platform.problems import problem_responses
from app.platform.ratelimit import limit
from app.repair.model import RepairRequest, RepairResponse
from app.repair.service import apply_repairs, spaced_reviews

router = APIRouter(tags=["repair"])


@router.post(
    "/audits/repair",
    response_model=RepairResponse,
    summary="Check micro-repair answers for blind spots and schedule spaced review",
    dependencies=[Depends(limit("repair", 60))],
    responses=problem_responses(401, 422, 429),
)
def repair(request: RepairRequest) -> RepairResponse:
    repaired, outcomes = apply_repairs(unseal(request.envelope), request.responses)
    return RepairResponse(
        envelope=seal(repaired, expires_at=request.envelope.expires_at),
        initial_score=repaired.report.meaning_score,
        updated_score=repaired.repair.updated_score,
        score_gain=repaired.repair.score_gain,
        repaired_ids=repaired.repair.repaired_ids,
        concept_outcomes=outcomes,
        spaced_reviews=spaced_reviews(repaired, request.base_date_iso or datetime.now(UTC).date()),
    )
