"""Request body limits at the trust boundary."""

import tempfile

ORIGIN = "http://localhost:3000"


def test_chunked_body_over_the_limit_is_413_problem_json(client):
    def chunks():  # no Content-Length header, so only counting the bytes can stop it
        for _ in range(6):
            yield b"0" * 1_000_000

    response = client.post(
        "/api/v1/audits",
        content=chunks(),
        headers={"content-type": "application/json", "origin": ORIGIN},
    )
    assert response.status_code == 413
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "payload_too_large"
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert response.headers["x-content-type-options"] == "nosniff"


def test_upload_is_parsed_in_memory_without_a_temp_file(client, monkeypatch):
    def no_disk(self):
        raise AssertionError("upload rolled over to a temporary file on disk")

    monkeypatch.setattr(tempfile.SpooledTemporaryFile, "rollover", no_disk)
    response = client.post(
        "/api/v1/ocr/transcribe",
        files={"image": ("big.png", b"0" * 3_000_000, "image/png")},
        data={"consent": "true"},
    )
    assert response.status_code == 415  # the handler saw the file: parsing never touched disk
