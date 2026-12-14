import httpx

from app.ocr.model import OcrResult
from app.platform.config import Settings
from app.platform.vision import VisionUnavailable, gemini_transcribe

LOW_CONFIDENCE = 0.6


def _browser_fallback(reason: str) -> OcrResult:
    return OcrResult(
        text="",
        confidence=0.0,
        provider="none",
        fallback_to_browser_ocr=True,
        exif_stripped=True,
        warnings=[reason],
    )


async def transcribe(
    image: bytes, byok_key: str | None, settings: Settings, client: httpx.AsyncClient | None = None
) -> OcrResult:
    """`image` is already cleaned by image_guard. Server OCR runs only with a key:
    the learner's own (X-Gemini-Key) or the server's, when MARROW_OCR_PROVIDER=gemini."""
    if byok_key and settings.allow_byok:
        key = byok_key
    elif settings.ocr_provider == "gemini":
        key = settings.gemini_api_key
    else:
        key = None
    if not key:
        return _browser_fallback("Server OCR is off. Your browser will read the photo offline.")

    own_client = client is None
    client = client or httpx.AsyncClient()
    try:
        text, confidence = await gemini_transcribe(
            image, "image/jpeg", key, settings.gemini_model, client
        )
    except VisionUnavailable as exc:
        return _browser_fallback(f"{exc} Your browser will read the photo offline instead.")
    finally:
        if own_client:
            await client.aclose()
    warnings = (
        []
        if confidence >= LOW_CONFIDENCE
        else ["The photo was hard to read. Check the text and fix it."]
    )
    return OcrResult(
        text=text,
        confidence=confidence,
        provider="gemini",
        fallback_to_browser_ocr=False,
        exif_stripped=True,
        warnings=warnings,
    )
