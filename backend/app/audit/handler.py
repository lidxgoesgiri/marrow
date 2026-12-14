from fastapi import APIRouter, Depends

from app.audit.envelope import SealedAudit, seal
from app.audit.model import AuditRequest, AuditResponse
from app.audit.service import audit_recall
from app.demo.catalog import find_pack
from app.platform.apperr import AppError
from app.platform.problems import problem_responses
from app.platform.ratelimit import limit

router = APIRouter(tags=["audit"])


@router.post(
    "/audits",
    response_model=AuditResponse,
    summary="Grade a recall: strict baseline vs. Marrow meaning audit",
    dependencies=[Depends(limit("audits", 60))],
    responses=problem_responses(422, 429),
)
def create_audit(request: AuditRequest) -> AuditResponse:
    if request.custom_study_pack is not None:
        if find_pack(request.custom_study_pack.id):
            raise AppError(
                422,
                "reserved_study_pack_id",
                "That lesson id belongs to a sample lesson. Give your own notes a different id.",
            )
        # The learner wrote this answer key, so it is never presented as a bundled sample.
        pack = request.custom_study_pack.model_copy(update={"is_synthetic": False})
        source = "learner_notes"
    else:
        pack = find_pack(request.study_pack_id or "")
        source = "bundled"
    if pack is None:
        raise AppError(
            422,
            "unknown_study_pack",
            "That lesson does not exist. Pick a sample lesson or paste your notes.",
        )
    report = audit_recall(pack, request.recall_text, request.channel, request.jol_confidence)
    sealed = SealedAudit(pack=pack, lesson_source=source, report=report)
    return AuditResponse(envelope=seal(sealed), report=report)
