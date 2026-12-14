import asyncio
import json
from io import BytesIO

import httpx
import pytest
from PIL import Image

from app.ocr.image_guard import clean_image
from app.ocr.service import transcribe
from app.platform.apperr import AppError
from app.platform.config import Settings

GPS_IFD = 0x8825
ORIENTATION = 0x0112


def photo_with_exif(width=40, height=20, orientation=1) -> bytes:
    image = Image.new("RGB", (width, height), "white")
    exif = Image.Exif()
    exif[ORIENTATION] = orientation
    exif[0x010F] = "SyntheticCam"  # camera make
    exif.get_ifd(GPS_IFD)[2] = (6.0, 10.0, 0.0)  # latitude
    buffer = BytesIO()
    image.save(buffer, "JPEG", exif=exif)
    return buffer.getvalue()


def settings(**changes) -> Settings:
    base = dict(
        hosted=False,
        hmac_secret="x" * 40,
        cors_origins=(),
        ocr_provider="none",
        gemini_api_key=None,
        gemini_model="test-model",
        allow_byok=True,
    )
    return Settings(**{**base, **changes})


def test_metadata_and_gps_are_removed():
    cleaned = Image.open(BytesIO(clean_image(photo_with_exif())))
    assert dict(cleaned.getexif()) == {}
    assert "exif" not in cleaned.info


def test_phone_rotation_is_applied_before_metadata_is_removed():
    cleaned = Image.open(BytesIO(clean_image(photo_with_exif(40, 20, orientation=6))))
    assert cleaned.size == (20, 40)


def test_unsupported_file_type_is_rejected():
    with pytest.raises(AppError) as error:
        clean_image(b"GIF89a" + b"\x00" * 20)
    assert error.value.status == 415


def test_broken_image_is_rejected():
    with pytest.raises(AppError) as error:
        clean_image(b"\x89PNG\r\n\x1a\n" + b"not really a png")
    assert error.value.status == 422


def test_without_a_provider_the_browser_reads_the_photo():
    result = asyncio.run(transcribe(b"jpeg-bytes", None, settings()))
    assert result.fallback_to_browser_ocr is True
    assert result.provider == "none"
    assert result.exif_stripped is True


def gemini_reply(status: int, body: dict):
    return httpx.MockTransport(lambda request: httpx.Response(status, json=body))


def test_gemini_transcript_keeps_the_learners_spelling():
    reply = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {
                            "text": json.dumps(
                                {"text": "mitokndria = pwrhouse", "legibility": "medium"}
                            )
                        }
                    ]
                }
            }
        ]
    }
    client = httpx.AsyncClient(transport=gemini_reply(200, reply))
    result = asyncio.run(transcribe(b"jpeg-bytes", "learner-key", settings(), client))
    assert (result.provider, result.text, result.confidence) == (
        "gemini",
        "mitokndria = pwrhouse",
        0.6,
    )
    assert result.fallback_to_browser_ocr is False


def test_gemini_quota_error_falls_back_to_the_browser():
    client = httpx.AsyncClient(transport=gemini_reply(429, {"error": {"code": 429}}))
    configured = settings(ocr_provider="gemini", gemini_api_key="server-key")
    result = asyncio.run(transcribe(b"jpeg-bytes", None, configured, client))
    assert result.fallback_to_browser_ocr is True
    assert result.warnings


def test_photo_with_too_many_pixels_is_rejected_before_decoding():
    buffer = BytesIO()
    Image.new("1", (5000, 4000)).save(buffer, "PNG")
    with pytest.raises(AppError) as error:
        clean_image(buffer.getvalue())
    assert error.value.status == 422


def test_gemini_request_follows_gemini_3_guidance():
    sent = {}

    def reply(request: httpx.Request) -> httpx.Response:
        sent["body"] = json.loads(request.content)
        sent["key"] = request.headers["x-goog-api-key"]
        text = json.dumps({"text": "glukosa", "legibility": "high"})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": text}]}}]})

    client = httpx.AsyncClient(transport=httpx.MockTransport(reply))
    asyncio.run(transcribe(b"jpeg-bytes", "learner-key", settings(), client))
    config = sent["body"]["generationConfig"]
    assert "temperature" not in config  # Gemini 3: keep the default 1.0
    assert config["thinkingConfig"] == {"thinkingLevel": "low"}
    assert config["responseJsonSchema"]["required"] == ["text", "legibility"]
    assert sent["key"] == "learner-key"
