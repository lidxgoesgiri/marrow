"""Stateless audit envelopes: the server stores nothing, the browser keeps a
signed copy of the audit and sends it back for repair and export."""

import base64
import binascii
import hashlib
import hmac
import json
from datetime import UTC, datetime, timedelta

from app.audit.model import SignedAuditEnvelope
from app.platform.config import RULES_VERSION

TTL = timedelta(hours=24)


class EnvelopeError(Exception):
    def __init__(self, code: str, detail: str):
        super().__init__(detail)
        self.code = code
        self.detail = detail


def _signature(secret: str, rules_version: str, expires_at: str, payload_b64: str) -> str:
    message = f"{rules_version}.{expires_at}.{payload_b64}".encode()
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def sign(
    payload: dict, secret: str, now: datetime, expires_at: str | None = None
) -> SignedAuditEnvelope:
    """Sign for 24 hours, or until `expires_at` when re-signing an existing result."""
    data = json.dumps(payload, separators=(",", ":"), sort_keys=True, ensure_ascii=False)
    payload_b64 = base64.urlsafe_b64encode(data.encode()).decode().rstrip("=")
    expires_at = expires_at or (now + TTL).astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    return SignedAuditEnvelope(
        payload_b64=payload_b64,
        expires_at=expires_at,
        rules_version=RULES_VERSION,
        signature=_signature(secret, RULES_VERSION, expires_at, payload_b64),
    )


def verify(envelope: SignedAuditEnvelope, secret: str, now: datetime) -> dict:
    if envelope.rules_version != RULES_VERSION:
        raise EnvelopeError(
            "rules_version_mismatch",
            "This result was graded by an older version. Check your recall again.",
        )
    expected = _signature(secret, envelope.rules_version, envelope.expires_at, envelope.payload_b64)
    if not hmac.compare_digest(expected.encode(), envelope.signature.encode()):
        raise EnvelopeError(
            "invalid_signature", "This result was changed or did not come from Marrow."
        )
    try:
        expires = datetime.strptime(envelope.expires_at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
        padded = envelope.payload_b64 + "=" * (-len(envelope.payload_b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded))
    except (ValueError, binascii.Error) as exc:
        raise EnvelopeError("invalid_signature", "This result could not be read.") from exc
    if now >= expires:
        raise EnvelopeError(
            "envelope_expired", "This result is older than 24 hours. Check your recall again."
        )
    return payload
