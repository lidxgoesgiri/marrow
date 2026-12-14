from typing import Annotated

from fastapi import APIRouter, Depends, File, Header, UploadFile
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
    responses=problem_responses(413, 415, 422, 429),
)
async def transcribe_photo(
    image: Annotated[UploadFile, File(description="PNG, JPEG, or WebP, up to 4 MB")],
    x_gemini_key: Annotated[
        str | None, Header(max_length=200, description="Optional own API key")
    ] = None,
) -> OcrResult:
    data = await image.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError(
            413,
            "payload_too_large",
            "This photo is larger than 4 MB. Take a smaller or cropped photo.",
        )
    clean = await run_in_threadpool(clean_image, data)  # CPU-bound decode off the event loop
    return await transcribe(clean, x_gemini_key, get_settings())
