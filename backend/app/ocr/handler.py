from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Header, UploadFile
from starlette.concurrency import run_in_threadpool

from app.ocr.image_guard import clean_image
from app.ocr.model import OcrResult
from app.ocr.service import transcribe
from app.platform.apperr import AppError
from app.platform.config import MAX_UPLOAD_BYTES, get_settings
from app.platform.problems import problem_responses
from app.platform.ratelimit import limit

router = APIRouter(tags=["ocr"])


@router.post(
    "/ocr/transcribe",
    response_model=OcrResult,
    summary="Clean a paper-photo upload and optionally transcribe it on the server",
    dependencies=[Depends(limit("ocr", 10))],
    responses=problem_responses(400, 413, 415, 422, 429),
)
async def transcribe_photo(
    image: Annotated[UploadFile, File(description="PNG, JPEG, or WebP, up to 4 MB")],
    consent: Annotated[
        bool,
        Form(description="True once the learner agreed to send this photo to the server."),
    ] = False,
    x_gemini_key: Annotated[
        str | None, Header(max_length=200, description="Optional own API key")
    ] = None,
) -> OcrResult:
    if not consent:
        raise AppError(
            422,
            "consent_required",
            "Agree to send the photo first, or read it on this device instead.",
        )
    if x_gemini_key is not None and not x_gemini_key.isascii():
        raise AppError(
            400,
            "invalid_api_key",
            "This API key contains characters keys never use. Paste it again.",
        )
    data = await image.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError(
            413,
            "payload_too_large",
            "This photo is larger than 4 MB. Take a smaller or cropped photo.",
        )
    clean = await run_in_threadpool(clean_image, data)  # CPU-bound decode off the event loop
    return await transcribe(clean, x_gemini_key, get_settings())
