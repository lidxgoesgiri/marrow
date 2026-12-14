"""Optional server-side handwriting OCR through the Gemini API.

Off by default (MARROW_OCR_PROVIDER=none): the browser runs Tesseract.js
offline instead. Any failure here is reported as unavailable so the caller
can fall back to the browser; it never breaks the study flow.
"""

import base64
import json

import httpx

ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
TIMEOUT_SECONDS = 20.0
PROMPT = (
    "Transcribe the handwritten or printed text in this image exactly as written. "
    "Keep the writer's spelling, even when words are misspelled. Do not correct, summarize, "
    'or add words. Reply as JSON: {"text": string, "legibility": "high" | "medium" | "low"}.'
)
CONFIDENCE = {"high": 0.9, "medium": 0.6, "low": 0.3}
TRANSCRIPT_SCHEMA = {
    "type": "object",
    "properties": {
        "text": {"type": "string"},
        "legibility": {"type": "string", "enum": list(CONFIDENCE)},
    },
    "required": ["text", "legibility"],
}


class VisionUnavailable(Exception):
    pass


async def gemini_transcribe(
    image: bytes, mime: str, api_key: str, model: str, client: httpx.AsyncClient
) -> tuple[str, float]:
    body = {
        "contents": [
            {
                "parts": [
                    {"inline_data": {"mime_type": mime, "data": base64.b64encode(image).decode()}},
                    {"text": PROMPT},
                ]
            }
        ],
        # Gemini 3: keep the default temperature (lower values can loop); low thinking is
        # enough to copy text and keeps latency down.
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseJsonSchema": TRANSCRIPT_SCHEMA,
            "thinkingConfig": {"thinkingLevel": "low"},
        },
    }
    try:
        response = await client.post(
            ENDPOINT.format(model=model),
            json=body,
            headers={"x-goog-api-key": api_key},
            timeout=TIMEOUT_SECONDS,
        )
    except httpx.HTTPError as exc:
        raise VisionUnavailable("Server OCR could not be reached.") from exc
    if response.status_code == 429:
        raise VisionUnavailable("Server OCR is busy right now.")
    if response.status_code != 200:
        raise VisionUnavailable(f"Server OCR answered with status {response.status_code}.")
    try:
        text = response.json()["candidates"][0]["content"]["parts"][0]["text"]
        result = json.loads(text)
        return str(result["text"]).strip(), CONFIDENCE.get(result.get("legibility"), 0.3)
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise VisionUnavailable("Server OCR sent an answer Marrow could not read.") from exc
