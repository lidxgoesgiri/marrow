"""End-to-end API flow on the bundled synthetic persona, plus error contracts."""

import time
from io import BytesIO

import pytest
from PIL import Image

PROBLEM = "application/problem+json"
CONSENT = {"consent": "true"}


def maya(client):
    demo = client.get("/api/v1/demo").json()
    return next(p for p in demo["personas"] if p["id"] == "maya")


def audit(client, persona):
    return client.post(
        "/api/v1/audits",
        json={
            "study_pack_id": persona["study_pack_id"],
            "recall_text": persona["recall_text"],
            "channel": persona["channel"],
            "jol_confidence": persona["jol_confidence"],
        },
    )


def test_health_reports_rules_and_offline_support(client):
    response = client.get("/api/v1/health")
    body = response.json()
    assert response.status_code == 200
    assert body["status"] == "ok" and body["rules_version"] == "marrow-v1.13"
    assert body["vision_provider"] == "none" and body["offline_mirror_supported"] is True
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-request-id"]


def test_demo_lists_bundled_lessons_and_labelled_personas(client):
    body = client.get("/api/v1/demo").json()
    assert {p["id"] for p in body["study_packs"]} == {
        "biology-respiration",
        "physics-ohms-law",
        "civics-checks-balances",
    }
    assert all(p["is_synthetic"] for p in body["personas"])


def test_flagship_loop_audit_repair_and_exports(client):
    persona = maya(client)
    audited = audit(client, persona)
    assert audited.status_code == 200
    report = audited.json()["report"]
    assert (report["rigid_baseline"]["score"], report["meaning_score"]) == (19, 85)

    repaired = client.post(
        "/api/v1/audits/repair",
        json={
            "envelope": audited.json()["envelope"],
            "responses": [
                {"concept_id": c, "answer_text": a} for c, a in persona["sample_repairs"].items()
            ],
        },
    )
    assert repaired.status_code == 200
    body = repaired.json()
    assert (body["initial_score"], body["updated_score"], body["score_gain"]) == (85, 100, 15)
    assert len(body["spaced_reviews"]) == 2

    proof = client.post(
        "/api/v1/exports/proof-html", json={"envelope": body["envelope"], "recall_source": "sample"}
    )
    assert "Recall source</th><td>Original sample" in proof.text
    assert proof.status_code == 200
    assert proof.headers["content-type"].startswith("text/html")
    assert "attachment" in proof.headers["content-disposition"]
    assert "85% to 100%" in proof.text

    calendar = client.post("/api/v1/exports/spaced-ics", json={"envelope": body["envelope"]})
    assert calendar.status_code == 200
    assert calendar.headers["content-type"].startswith("text/calendar")
    assert calendar.text.count("BEGIN:VEVENT") == 2


def test_custom_pack_from_notes_can_be_audited(client):
    extracted = client.post(
        "/api/v1/study-packs/extract",
        data={
            "title": "Water cycle",
            "raw_text": "Evaporation turns liquid water into vapour when the sun heats oceans. "
            "Condensation forms clouds when the vapour cools. Precipitation brings water back "
            "down as rain or snow. Collection gathers the water in rivers, lakes and oceans.",
        },
    )
    assert extracted.status_code == 200
    pack = extracted.json()["study_pack"]
    audited = client.post(
        "/api/v1/audits",
        json={
            "custom_study_pack": pack,
            "recall_text": "the sun makes water evaporashun, then condensashun makes clouds and rain falls",
            "channel": "keyboard",
            "jol_confidence": 60,
        },
    )
    assert audited.status_code == 200
    assert audited.json()["report"]["meaning_score"] > 0


def test_invalid_audit_is_problem_json_without_echoing_learner_text(client):
    response = client.post(
        "/api/v1/audits",
        json={"study_pack_id": "biology-respiration", "recall_text": "secret notes"},
    )
    body = response.json()
    assert response.status_code == 422
    assert response.headers["content-type"].startswith(PROBLEM)
    assert body["code"] == "validation_error" and body["request_id"]
    assert "secret notes" not in response.text


def test_unknown_pack_is_explained(client):
    response = client.post(
        "/api/v1/audits",
        json={
            "study_pack_id": "nope",
            "recall_text": "x",
            "channel": "keyboard",
            "jol_confidence": 1,
        },
    )
    assert response.status_code == 422
    assert response.json()["code"] == "unknown_study_pack"


def test_tampered_envelope_is_rejected(client):
    envelope = audit(client, maya(client)).json()["envelope"]
    envelope["payload_b64"] = envelope["payload_b64"][:-4] + "AAAA"
    response = client.post("/api/v1/exports/proof-html", json={"envelope": envelope})
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_signature"


def png_bytes() -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (30, 10), "white").save(buffer, "PNG")
    return buffer.getvalue()


def test_photo_upload_is_cleaned_and_handed_to_browser_ocr(client):
    response = client.post(
        "/api/v1/ocr/transcribe",
        files={"image": ("note.png", png_bytes(), "image/png")},
        data=CONSENT,
    )
    assert response.status_code == 200
    assert response.json()["fallback_to_browser_ocr"] is True
    assert response.json()["exif_stripped"] is True


def test_non_image_upload_is_415(client):
    response = client.post(
        "/api/v1/ocr/transcribe",
        files={"image": ("note.txt", b"just text", "image/png")},
        data=CONSENT,
    )
    assert response.status_code == 415
    assert response.headers["content-type"].startswith(PROBLEM)


def test_oversized_body_is_413(client):
    big = b"0" * (4 * 1024 * 1024 + 600_000)
    response = client.post("/api/v1/ocr/transcribe", files={"image": ("big.png", big, "image/png")})
    assert response.status_code == 413


def test_ocr_rate_limit_returns_429_with_retry_after(client):
    image = png_bytes()
    statuses = [
        client.post(
            "/api/v1/ocr/transcribe",
            files={"image": ("n.png", image, "image/png")},
            data=CONSENT,
        ).status_code
        for _ in range(11)
    ]
    assert statuses[:10] == [200] * 10
    assert statuses[10] == 429


def bundled_pack(client) -> dict:
    return client.get("/api/v1/demo").json()["study_packs"][0]


def test_custom_lesson_is_labelled_as_learner_notes_in_the_proof(client):
    pack = {**bundled_pack(client), "id": "notes-my-copy", "is_synthetic": True}
    audited = client.post(
        "/api/v1/audits",
        json={
            "custom_study_pack": pack,
            "recall_text": "glucose and oxygen go into the mitochondria and make energy",
            "channel": "keyboard",
            "jol_confidence": 50,
        },
    )
    proof = client.post("/api/v1/exports/proof-html", json={"envelope": audited.json()["envelope"]})
    assert "Synthetic sample" not in proof.text
    assert "learner's own notes" in proof.text


def test_custom_lesson_cannot_reuse_a_bundled_id(client):
    response = client.post(
        "/api/v1/audits",
        json={
            "custom_study_pack": bundled_pack(client),
            "recall_text": "glucose",
            "channel": "keyboard",
            "jol_confidence": 50,
        },
    )
    assert response.status_code == 422
    assert response.json()["code"] == "reserved_study_pack_id"


def test_repair_keeps_the_original_expiry(client):
    persona = maya(client)
    envelope = audit(client, persona).json()["envelope"]
    time.sleep(1.1)  # a fresh signature would now get a later expiry
    repaired = client.post(
        "/api/v1/audits/repair",
        json={
            "envelope": envelope,
            "responses": [{"concept_id": "glycolysis", "answer_text": "x y"}],
        },
    )
    assert repaired.json()["envelope"]["expires_at"] == envelope["expires_at"]


def test_forwarded_ip_header_is_ignored_off_vercel(client):
    image = png_bytes()
    statuses = [
        client.post(
            "/api/v1/ocr/transcribe",
            files={"image": ("n.png", image, "image/png")},
            data=CONSENT,
            headers={"x-real-ip": f"10.0.0.{n}"},
        ).status_code
        for n in range(11)
    ]
    assert statuses[10] == 429


def test_review_dates_follow_the_learners_local_day(client):
    envelope = audit(client, maya(client)).json()["envelope"]
    repaired = client.post(
        "/api/v1/audits/repair",
        json={
            "envelope": envelope,
            "responses": [{"concept_id": "glycolysis", "answer_text": "x y"}],
            "base_date_iso": "2026-12-15",
        },
    )
    assert [r["due_date"] for r in repaired.json()["spaced_reviews"]] == [
        "2026-12-18",
        "2026-12-22",
    ]


def test_unexpected_errors_reach_the_browser_as_problem_json(client):
    def boom():
        raise RuntimeError("private learner text")

    client.app.add_api_route("/api/v1/boom", boom)
    response = client.get("/api/v1/boom", headers={"Origin": "http://localhost:3000"})
    assert response.status_code == 500
    assert response.headers["content-type"].startswith(PROBLEM)
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert response.headers["x-request-id"]
    assert "private learner text" not in response.text


@pytest.mark.parametrize("path", ["/api/v1/audits/repair", "/api/v1/exports/spaced-ics"])
def test_far_future_study_day_is_rejected_not_crashed(client, path):
    body = {
        "envelope": audit(client, maya(client)).json()["envelope"],
        "base_date_iso": "9999-12-30",
    }
    if path.endswith("repair"):
        body["responses"] = [{"concept_id": "glycolysis", "answer_text": "x y"}]
    response = client.post(path, json=body)
    assert response.status_code == 422
