from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import BaseModel

from app.platform.apperr import AppError
from app.platform.config import MAX_UPLOAD_BYTES
from app.platform.problems import problem_responses
from app.platform.ratelimit import limit
from app.study.ingest import notes_from_upload
from app.study.model import StudyPack
from app.study.service import MAX_RAW_NOTES, extract_study_pack

router = APIRouter(tags=["study"])


class ExtractResponse(BaseModel):
    study_pack: StudyPack
    extraction_mode: Literal["deterministic"] = "deterministic"
    warnings: list[str]


@router.post(
    "/study-packs/extract",
    response_model=ExtractResponse,
    summary="Build a concept answer key from pasted notes, a .txt file, or a text PDF",
    dependencies=[Depends(limit("extract", 20))],
    responses=problem_responses(413, 415, 422, 429),
)
def extract(
    title: Annotated[str, Form(min_length=1, max_length=120)],
    raw_text: Annotated[str | None, Form(max_length=MAX_RAW_NOTES)] = None,
    subject: Annotated[str | None, Form(max_length=60)] = None,
    file: Annotated[UploadFile | None, File(description="PDF or .txt, up to 4 MB")] = None,
) -> ExtractResponse:
    # An empty raw_text arrives as None: no notes at all reads as notes too short to use.
    if raw_text is not None and file is not None:
        raise AppError(422, "text_or_file", "Paste your notes or upload one file, not both.")
    if file is not None:
        data = file.file.read(MAX_UPLOAD_BYTES + 1)  # sync handler: runs in the threadpool
        if len(data) > MAX_UPLOAD_BYTES:
            raise AppError(
                413,
                "payload_too_large",
                "This file is larger than 4 MB. Paste the key pages as text.",
            )
        raw_text = notes_from_upload(data)
    pack, warnings = extract_study_pack(title, raw_text or "", subject)
    return ExtractResponse(study_pack=pack, warnings=warnings)
