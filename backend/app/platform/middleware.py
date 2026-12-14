import logging
import re
import secrets
import traceback

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.platform.apperr import problem
from app.platform.config import MAX_UPLOAD_BYTES, Settings

log = logging.getLogger("marrow")

# Room for multipart framing and form fields around the largest allowed photo.
MAX_BODY_BYTES = MAX_UPLOAD_BYTES + 256 * 1024
_SAFE_REQUEST_ID = re.compile(r"^[A-Za-z0-9-]{8,64}$")
_DOCS = ("/api/docs", "/api/openapi.json")

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}


def install(app: FastAPI, settings: Settings) -> None:
    @app.middleware("http")
    async def guard(request: Request, call_next):
        incoming = request.headers.get("x-request-id", "")
        request.state.request_id = (
            incoming if _SAFE_REQUEST_ID.match(incoming) else secrets.token_hex(8)
        )
        length = request.headers.get("content-length", "")
        if length.isdigit() and int(length) > MAX_BODY_BYTES:
            response = problem(
                request,
                413,
                "payload_too_large",
                "This file is larger than 4 MB. Take a smaller or cropped photo and try again.",
            )
        else:
            try:
                response = await call_next(request)
            except Exception as exc:  # inside CORS, so the browser can read the problem JSON
                # Frames only: an exception message can quote learner text.
                frames = "".join(traceback.format_tb(exc.__traceback__))
                log.error("unhandled %s on %s\n%s", type(exc).__name__, request.url.path, frames)
                response = problem(
                    request,
                    500,
                    "internal_error",
                    "Something failed on the server. Marrow can keep working offline in your browser.",
                )
        response.headers.update(SECURITY_HEADERS)
        if not request.url.path.startswith(_DOCS):
            response.headers["Content-Security-Policy"] = (
                "default-src 'none'; frame-ancestors 'none'"
            )
        response.headers["X-Request-Id"] = request.state.request_id
        return response

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", "X-Gemini-Key", "X-Request-Id"],
        expose_headers=["X-Request-Id", "Retry-After"],
        max_age=600,
    )
