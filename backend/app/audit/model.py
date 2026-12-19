from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.study.model import StudyPack

Channel = Literal["paper_photo", "keyboard", "voice", "synthetic_sample"]
RescueReason = Literal["ocr_noise_fix", "bilingual_codeswitch", "phonetic_match", "edit_distance"]
ConceptStatus = Literal["mastered", "partial", "blind_spot"]
CalibrationBand = Literal["well_calibrated", "overconfident", "underconfident"]
AntiGamingFlag = Literal[
    "too_short_to_verify",
    "copied_from_lesson",
    "close_to_lesson_wording",
    "keyword_list_without_explanation",
]


class AuditRequest(BaseModel):
    study_pack_id: str | None = Field(default=None, max_length=64, description="A bundled lesson.")
    custom_study_pack: StudyPack | None = Field(
        default=None, description="A lesson built from the learner's own notes."
    )
    recall_text: str = Field(max_length=3000, description="What the learner remembered, unedited.")
    channel: Channel
    jol_confidence: int = Field(ge=0, le=100, description="Confidence set before seeing results.")

    @model_validator(mode="after")
    def _exactly_one_lesson(self) -> "AuditRequest":
        if (self.study_pack_id is None) == (self.custom_study_pack is None):
            raise ValueError("send exactly one of study_pack_id or custom_study_pack")
        return self


class RescuedToken(BaseModel):
    learner_token: str = Field(description="Exactly what the learner wrote.")
    matched_term: str = Field(description="Answer-key form it was read as (term or alias).")
    key_term: str = Field(description="The key term it counts for.")
    concept_id: str
    rescue_reason: RescueReason
    rigid_grader_penalized: bool = Field(
        description="True when the strict grader missed this key term."
    )


class RigidBaselineResult(BaseModel):
    score: int = Field(ge=0, le=100)
    matched_exact_terms: list[str]
    penalized_tokens: list[str] = Field(
        description="Learner words a strict grader marked as missing."
    )
    verdict_summary: str


class ConceptAuditItem(BaseModel):
    concept_id: str
    label: str
    weight: int
    status: ConceptStatus
    earned_ratio: float = Field(ge=0.0, le=1.0)
    matched_terms: list[str]
    missing_terms: list[str]
    evidence_quote: str | None = Field(description="The learner's own sentence; never generated.")
    rescued_tokens: list[RescuedToken]
    plain_feedback: str
    conflict: bool = Field(
        default=False, description="The recall states this idea against the lesson."
    )


class CalibrationInsight(BaseModel):
    jol_confidence: int = Field(ge=0, le=100)
    meaning_score: int = Field(ge=0, le=100)
    gap: int = Field(description="jol_confidence - meaning_score")
    band: CalibrationBand
    plain_advice: str


class SemanticAuditReport(BaseModel):
    audit_id: str
    study_pack_id: str
    study_pack_title: str
    channel: Channel
    rigid_baseline: RigidBaselineResult
    meaning_score: int = Field(ge=0, le=100)
    fairness_recovery_delta: int = Field(description="meaning_score - rigid_baseline.score")
    rescued_tokens: list[RescuedToken]
    concept_results: list[ConceptAuditItem]
    blind_spot_ids: list[str]
    causal_links_matched: list[str] = Field(
        description="Cause-effect links the learner explained in one sentence. Reported, not scored."
    )
    calibration: CalibrationInsight
    anti_gaming_flags: list[AntiGamingFlag]
    tts_summary: str = Field(description="Plain-language summary for text-to-speech.")
    rules_version: str


class SignedAuditEnvelope(BaseModel):
    payload_b64: str = Field(
        max_length=200_000,
        pattern=r"^[A-Za-z0-9_-]+$",
        description="Base64url JSON: lesson snapshot, report and repair state.",
    )
    expires_at: str = Field(
        pattern=r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$", description="ISO-8601 UTC"
    )
    rules_version: str = Field(max_length=32)
    signature: str = Field(
        pattern=r"^[0-9a-f]{64}$",
        description="hex HMAC-SHA256 of rules_version.expires_at.payload_b64",
    )


class AuditResponse(BaseModel):
    envelope: SignedAuditEnvelope
    report: SemanticAuditReport
