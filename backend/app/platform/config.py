import os
import secrets
from dataclasses import dataclass
from functools import cache

API_VERSION = "0.1.0"
RULES_VERSION = "marrow-v1.0"
MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # Vercel Functions reject request bodies over 4.5 MB


@dataclass(frozen=True)
class Settings:
    hosted: bool
    hmac_secret: str
    cors_origins: tuple[str, ...]
    ocr_provider: str  # "none" or "gemini"
    gemini_api_key: str | None
    gemini_model: str
    allow_byok: bool  # accept a learner's own Gemini key in the X-Gemini-Key header


@cache
def get_settings() -> Settings:
    hosted = os.environ.get("MARROW_ENV") == "production" or bool(os.environ.get("VERCEL"))
    secret = os.environ.get("HMAC_SECRET", "")
    if hosted and len(secret) < 32:
        raise RuntimeError("HMAC_SECRET must be set to at least 32 characters when hosted")
    origins = os.environ.get("MARROW_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    return Settings(
        hosted=hosted,
        # Local fallback: envelopes stop verifying when the dev server restarts.
        hmac_secret=secret or secrets.token_hex(32),
        cors_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
        ocr_provider=os.environ.get("MARROW_OCR_PROVIDER", "none"),
        gemini_api_key=os.environ.get("GEMINI_API_KEY") or None,
        gemini_model=os.environ.get("MARROW_GEMINI_MODEL", "gemini-3.1-flash-lite"),
        allow_byok=os.environ.get("MARROW_ALLOW_BYOK", "true").lower() == "true",
    )
