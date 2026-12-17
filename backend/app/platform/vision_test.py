"""The request Marrow sends to Gemini and how it reads the answer."""

import asyncio
import json

import httpx

from app.platform.vision import PROMPT, gemini_transcribe

TRANSCRIPT = json.dumps({"text": "mitokndria", "legibility": "high"})


def reply(parts: list[dict], sent: dict | None = None) -> httpx.AsyncClient:
    def answer(request: httpx.Request) -> httpx.Response:
        if sent is not None:
            sent.update(json.loads(request.content))
        return httpx.Response(200, json={"candidates": [{"content": {"parts": parts}}]})

    return httpx.AsyncClient(transport=httpx.MockTransport(answer))


def run(client: httpx.AsyncClient) -> tuple[str, float]:
    return asyncio.run(gemini_transcribe(b"jpeg", "image/jpeg", "key", "test-model", client))


def test_instructions_travel_apart_from_the_photo_with_an_output_cap():
    sent: dict = {}
    run(reply([{"text": TRANSCRIPT}], sent))
    assert sent["systemInstruction"] == {"parts": [{"text": PROMPT}]}
    assert [list(part) for part in sent["contents"][0]["parts"]] == [["inline_data"]]
    assert sent["generationConfig"]["maxOutputTokens"] == 2048


def test_thought_parts_are_skipped():
    parts = [{"text": "Looking at the image first.", "thought": True}, {"text": TRANSCRIPT}]
    assert run(reply(parts)) == ("mitokndria", 0.9)
