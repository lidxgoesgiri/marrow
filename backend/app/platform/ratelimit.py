"""Per-IP sliding-window limits for the endpoints that cost the most.

shortcut: in-memory per server instance, so serverless replicas each keep
their own count; move to a shared store if abuse ever shows up in logs.
"""

import math
import os
import threading
import time
from collections import OrderedDict, deque
from collections.abc import Callable

from fastapi import Request

from app.platform.apperr import AppError

WINDOW_SECONDS = 60
_MAX_TRACKED_CLIENTS = 10_000
# Least recently seen client first. The checks run in the thread pool, so all access holds _lock.
_hits: OrderedDict[tuple[str, str], deque[float]] = OrderedDict()
_lock = threading.Lock()


def reset() -> None:
    with _lock:
        _hits.clear()


def client_ip(request: Request) -> str:
    # Vercel overwrites x-real-ip with the caller's address; anywhere else it could be forged.
    forwarded = request.headers.get("x-real-ip") if os.environ.get("VERCEL") else None
    return forwarded or (request.client.host if request.client else "unknown")


def limit(bucket: str, max_requests: int) -> Callable[[Request], None]:
    def dependency(request: Request) -> None:
        key = (bucket, client_ip(request))
        with _lock:
            now = time.monotonic()
            # Forget clients idle for a whole window; when still full, the least recently seen.
            while _hits:
                last_seen = next(iter(_hits.values()))[-1]
                if len(_hits) < _MAX_TRACKED_CLIENTS and now - last_seen < WINDOW_SECONDS:
                    break
                _hits.popitem(last=False)
            hits = _hits.setdefault(key, deque())
            _hits.move_to_end(key)
            while hits and now - hits[0] >= WINDOW_SECONDS:
                hits.popleft()
            if len(hits) >= max_requests:
                retry = max(1, math.ceil(WINDOW_SECONDS - (now - hits[0])))
                raise AppError(
                    429,
                    "rate_limited",
                    f"Too many requests. Wait {retry} seconds, or keep studying offline in your browser.",
                    {"Retry-After": str(retry)},
                )
            hits.append(now)

    return dependency
