"""Per-IP limiter under parallel requests and a full client table."""

import sys
import threading
import time
from types import SimpleNamespace

import pytest
from starlette.requests import Request

from app.platform import ratelimit
from app.platform.apperr import AppError


def request_from(ip: str) -> Request:
    return Request({"type": "http", "headers": [], "client": (ip, 1)})


@pytest.fixture(autouse=True)
def small_table(monkeypatch):
    monkeypatch.setattr(ratelimit, "_MAX_TRACKED_CLIENTS", 20)
    ratelimit.reset()
    yield
    ratelimit.reset()


def test_parallel_requests_never_crash_the_limiter():
    check = ratelimit.limit("ocr", 10)
    crashes: list[str] = []

    def client_burst(thread: int) -> None:
        for n in range(1000):
            try:
                check(request_from(f"10.{thread}.{n % 50}.1"))
            except AppError:
                pass  # 429 is the expected answer
            except Exception as exc:
                crashes.append(type(exc).__name__)

    interval = sys.getswitchinterval()
    sys.setswitchinterval(1e-6)  # switch threads often to expose unguarded shared state
    try:
        threads = [threading.Thread(target=client_burst, args=(t,)) for t in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
    finally:
        sys.setswitchinterval(interval)
    assert crashes == []


def test_a_full_table_keeps_counting_a_client_that_keeps_knocking():
    check = ratelimit.limit("ocr", 10)
    busy = request_from("10.0.0.1")
    for _ in range(10):
        check(busy)
    for n in range(25):  # newcomers fill the table while the busy client keeps trying
        check(request_from(f"10.1.0.{n}"))
        with pytest.raises(AppError):
            check(busy)


def test_clients_idle_for_a_whole_window_are_forgotten(monkeypatch):
    check = ratelimit.limit("ocr", 10)
    start = time.monotonic()
    monkeypatch.setattr(ratelimit, "time", SimpleNamespace(monotonic=lambda: start))
    for n in range(5):
        check(request_from(f"10.1.0.{n}"))
    later = start + ratelimit.WINDOW_SECONDS
    monkeypatch.setattr(ratelimit, "time", SimpleNamespace(monotonic=lambda: later))
    check(request_from("10.2.0.1"))
    assert list(ratelimit._hits) == [("ocr", "10.2.0.1")]
