from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field

from app.audit.envelope import unseal
from app.audit.model import SignedAuditEnvelope
from app.export.html_proof import RecallSource, build_proof_html
from app.export.ics_builder import build_review_ics
from app.platform.problems import problem_responses
from app.platform.ratelimit import limit
from app.repair.model import StudyDay

router = APIRouter(tags=["export"], dependencies=[Depends(limit("export", 30))])


class ProofRequest(BaseModel):
    recall_source: RecallSource | None = Field(
        default=None, description="Origin of the initial answer as reported by the client."
    )
    envelope: SignedAuditEnvelope
    learner_alias: str | None = Field(
        default=None, max_length=40, description="Optional, never stored."
    )
    base_date_iso: StudyDay | None = Field(
        default=None,
        description="The learner's local day, printed on the proof. Defaults to today (UTC).",
    )


class CalendarRequest(BaseModel):
    envelope: SignedAuditEnvelope
    base_date_iso: StudyDay | None = Field(
        default=None,
        description="The learner's local study day; review dates count from it. Defaults to today (UTC).",
    )


def _download(content: str, media_type: str, filename: str) -> Response:
    return Response(
        content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post(
    "/exports/proof-html",
    response_class=Response,
    summary="Download an offline HTML study proof (under 15 KB)",
    responses={200: {"content": {"text/html": {}}}, **problem_responses(401, 422, 429)},
)
def proof_html(request: ProofRequest) -> Response:
    html = build_proof_html(
        unseal(request.envelope),
        request.learner_alias,
        request.base_date_iso or datetime.now(UTC).date(),
        request.recall_source,
    )
    return _download(html, "text/html; charset=utf-8", "marrow-study-proof.html")


@router.post(
    "/exports/spaced-ics",
    response_class=Response,
    summary="Download day-3 and day-7 review reminders as an .ics calendar file",
    responses={200: {"content": {"text/calendar": {}}}, **problem_responses(401, 422, 429)},
)
def spaced_ics(request: CalendarRequest) -> Response:
    now = datetime.now(UTC)
    ics = build_review_ics(unseal(request.envelope), request.base_date_iso or now.date(), now)
    return _download(ics, "text/calendar; charset=utf-8", "marrow-spaced-review.ics")
