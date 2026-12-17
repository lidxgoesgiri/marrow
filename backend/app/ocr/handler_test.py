"""Who may send a photo to POST /ocr/transcribe, and with which key."""

from io import BytesIO

from PIL import Image

from app.platform.config import get_settings

CONSENT = {"consent": "true"}


def photo() -> dict:
    buffer = BytesIO()
    Image.new("RGB", (30, 10), "white").save(buffer, "PNG")
    return {"image": ("note.png", buffer.getvalue(), "image/png")}


def test_photo_is_not_handled_without_the_learners_consent(client):
    for form in ({}, {"consent": "false"}):
        response = client.post("/api/v1/ocr/transcribe", files=photo(), data=form)
        assert response.status_code == 422
        assert response.json()["code"] == "consent_required"


def test_photo_with_consent_is_cleaned(client):
    response = client.post("/api/v1/ocr/transcribe", files=photo(), data=CONSENT)
    assert response.status_code == 200
    assert response.json()["exif_stripped"] is True


def test_learner_keys_are_ignored_unless_the_server_opts_in(monkeypatch):
    monkeypatch.delenv("MARROW_ALLOW_BYOK", raising=False)
    get_settings.cache_clear()
    try:
        assert get_settings().allow_byok is False
    finally:
        get_settings.cache_clear()


def test_non_ascii_key_header_is_a_400_problem_not_a_crash(client, monkeypatch):
    monkeypatch.setenv("MARROW_ALLOW_BYOK", "true")
    get_settings.cache_clear()
    response = client.post(
        "/api/v1/ocr/transcribe",
        files=photo(),
        data=CONSENT,
        headers={"x-gemini-key": "clé".encode("latin-1")},
    )
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_api_key"
