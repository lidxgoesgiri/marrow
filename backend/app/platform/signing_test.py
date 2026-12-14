from datetime import UTC, datetime, timedelta

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.platform.signing import EnvelopeError, sign, verify

SECRET = "s" * 40
NOW = datetime(2026, 12, 14, 10, 0, tzinfo=UTC)
PAYLOAD = {"report": {"meaning_score": 85}, "note": "glucosa → ATP"}


def test_signed_payload_round_trips():
    envelope = sign(PAYLOAD, SECRET, NOW)
    assert envelope.expires_at == "2026-12-15T10:00:00Z"
    assert verify(envelope, SECRET, NOW) == PAYLOAD


def test_expired_envelope_is_rejected():
    envelope = sign(PAYLOAD, SECRET, NOW)
    with pytest.raises(EnvelopeError) as error:
        verify(envelope, SECRET, NOW + timedelta(hours=24, seconds=1))
    assert error.value.code == "envelope_expired"


def test_other_secret_is_rejected():
    envelope = sign(PAYLOAD, SECRET, NOW)
    with pytest.raises(EnvelopeError) as error:
        verify(envelope, "t" * 40, NOW)
    assert error.value.code == "invalid_signature"


def test_envelope_from_other_rules_version_is_rejected():
    envelope = sign(PAYLOAD, SECRET, NOW).model_copy(update={"rules_version": "marrow-v0.9"})
    with pytest.raises(EnvelopeError) as error:
        verify(envelope, SECRET, NOW)
    assert error.value.code == "rules_version_mismatch"


@settings(derandomize=True, max_examples=100)
@given(field=st.sampled_from(["payload_b64", "expires_at"]), data=st.data())
def test_changing_any_single_character_breaks_the_signature(field, data):
    envelope = sign(PAYLOAD, SECRET, NOW)
    original = getattr(envelope, field)
    index = data.draw(st.integers(min_value=0, max_value=len(original) - 1))
    replacement = data.draw(st.sampled_from("AZaz09-_:T").filter(lambda c: c != original[index]))
    forged = envelope.model_copy(
        update={field: original[:index] + replacement + original[index + 1 :]}
    )
    with pytest.raises(EnvelopeError):
        verify(forged, SECRET, NOW)


def test_non_hex_signature_is_rejected_without_crashing():
    envelope = sign(PAYLOAD, SECRET, NOW).model_copy(update={"signature": "é" * 64})
    with pytest.raises(EnvelopeError):
        verify(envelope, SECRET, NOW)
