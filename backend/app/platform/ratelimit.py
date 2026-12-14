"""Per-IP sliding-window limits for the endpoints that cost the most.

shortcut: in-memory per server instance, so serverless replicas each keep
their own count; move to a shared store if abuse ever shows up in logs.
"""

import math
import os
import time
from collections import defaultdict, deque
from collections.abc import Callable

from fastapi import Request

from app.platform.apperr import AppError

_MAX_TRACKED_CLIENTS = 10_000
_hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)


def reset() -> None:
    _hits.clear()


def client_ip(request: Request) -> str:
    # Vercel overwrites x-real-ip with the caller's address; anywhere else it could be forged.
    forwarded = request.headers.get("x-real-ip") if os.environ.get("VERCEL") else None
    return forwarded or (request.client.host if request.client else "unknown")


def limit(bucket: str, max_requests: int, window_seconds: int = 60) -> Callable[[Request], None]:
    def dependency(request: Request) -> None:
        now = time.monotonic()
        if len(_hits) > _MAX_TRACKED_CLIENTS:
            for key in list(_hits)[: _MAX_TRACKED_CLIENTS // 10]:  # forget the oldest clients
                del _hits[key]
        hits = _hits[(bucket, client_ip(request))]
        while hits and now - hits[0] >= window_seconds:
            hits.popleft()
        if len(hits) >= max_requests:
            retry = max(1, math.ceil(window_seconds - (now - hits[0])))
            raise AppError(
                429,
                "rate_limited",
                f"Too many requests. Wait {retry} seconds, or keep studying offline in your browser.",
                {"Retry-After": str(retry)},
            )
        hits.append(now)

    return dependency
