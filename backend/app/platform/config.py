import logging
import os
import re
import secrets
from dataclasses import dataclass
from functools import cache

API_VERSION = "0.1.0"
RULES_VERSION = "marrow-v1.15"
MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # Vercel Functions reject request bodies over 4.5 MB
_MODEL_NAME = re.compile(r"[A-Za-z0-9._-]+")
DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite"

log = logging.getLogger("marrow")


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
    secret = os.environ.get("HMAC_SECRET", "").strip()
    if (secret or hosted) and len(secret) < 32:
        raise RuntimeError("HMAC_SECRET must be at least 32 characters (required when hosted)")
    if not secret:
        log.warning(
            "HMAC_SECRET is not set: this process signs with its own random key, so results "
            "fail to verify on other workers and after a restart. Set it for any shared server."
        )
        secret = secrets.token_hex(32)
    model = os.environ.get("MARROW_GEMINI_MODEL") or DEFAULT_GEMINI_MODEL
    if not _MODEL_NAME.fullmatch(model):  # it becomes part of the Gemini URL path
        # A typo in one optional setting should not take the whole API down.
        log.warning("MARROW_GEMINI_MODEL is not a plain model name; using %s", DEFAULT_GEMINI_MODEL)
        model = DEFAULT_GEMINI_MODEL
    origins = os.environ.get("MARROW_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    return Settings(
        hosted=hosted,
        hmac_secret=secret,
        cors_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
        ocr_provider=os.environ.get("MARROW_OCR_PROVIDER", "none"),
        gemini_api_key=os.environ.get("GEMINI_API_KEY") or None,
        gemini_model=model,
        allow_byok=os.environ.get("MARROW_ALLOW_BYOK", "false").lower() == "true",
    )
