import pytest
from fastapi.testclient import TestClient

from app.bootstrap import create_app
from app.platform import ratelimit
from app.platform.config import get_settings


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("HMAC_SECRET", "test-only-secret-" + "x" * 32)
    monkeypatch.setenv("MARROW_OCR_PROVIDER", "none")
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    get_settings.cache_clear()
    ratelimit.reset()
    with TestClient(create_app()) as test_client:
        yield test_client
    get_settings.cache_clear()
