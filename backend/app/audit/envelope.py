from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, Field, ValidationError

from app.audit.model import SemanticAuditReport, SignedAuditEnvelope
from app.platform.apperr import AppError
from app.platform.config import get_settings
from app.platform.signing import EnvelopeError, sign, verify
from app.study.model import StudyPack


class RepairState(BaseModel):
    covered: dict[str, list[str]] = Field(
        default_factory=dict, description="Key terms shown in micro-repair answers, by concept id."
    )
    updated_score: int | None = None
    score_gain: int = 0
    repaired_ids: list[str] = Field(default_factory=list)
    explained: list[str] = Field(
        default_factory=list,
        description="Ideas whose key terms were only listed at first and were explained in practice.",
    )


class SealedAudit(BaseModel):
    """Everything later steps need, held by the browser instead of a database."""

    pack: StudyPack
    lesson_source: Literal["bundled", "learner_notes"]
    report: SemanticAuditReport
    repair: RepairState = Field(default_factory=RepairState)


def seal(
    sealed: SealedAudit, now: datetime | None = None, expires_at: str | None = None
) -> SignedAuditEnvelope:
    """Pass `expires_at` when re-signing, so repairs never extend a result's lifetime."""
    payload = sealed.model_dump(mode="json")
    return sign(payload, get_settings().hmac_secret, now or datetime.now(UTC), expires_at)


def unseal(envelope: SignedAuditEnvelope, now: datetime | None = None) -> SealedAudit:
    try:
        payload = verify(envelope, get_settings().hmac_secret, now or datetime.now(UTC))
    except EnvelopeError as exc:
        raise AppError(401, exc.code, exc.detail) from exc
    try:
        return SealedAudit.model_validate(payload)
    except ValidationError as exc:
        # Signed by us, but in a shape from before a deploy that changed the models.
        raise AppError(
            401,
            "rules_version_mismatch",
            "This result was graded by an older version. Check your recall again.",
        ) from exc
