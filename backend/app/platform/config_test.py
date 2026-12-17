"""Startup settings that guard signatures and the outbound OCR call."""

import logging

import pytest

from app.platform.config import get_settings

STRONG = "s" * 40


@pytest.fixture(autouse=True)
def fresh_settings(monkeypatch):
    for name in ("VERCEL", "MARROW_ENV", "HMAC_SECRET", "MARROW_GEMINI_MODEL"):
        monkeypatch.delenv(name, raising=False)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_a_secret_of_spaces_is_refused_when_hosted(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("HMAC_SECRET", " " * 40)
    with pytest.raises(RuntimeError):
        get_settings()


def test_a_short_secret_is_refused_off_host_too(monkeypatch):
    monkeypatch.setenv("HMAC_SECRET", "short-dev-secret")
    with pytest.raises(RuntimeError):
        get_settings()


def test_a_missing_secret_off_host_warns_that_results_stop_verifying(caplog):
    with caplog.at_level(logging.WARNING, logger="marrow"):
        settings = get_settings()
    assert len(settings.hmac_secret) == 64
    assert "HMAC_SECRET" in caplog.text


@pytest.mark.parametrize("model", ["../../files", "gemini?key=x", "gemini 3"])
def test_a_model_name_that_is_not_plain_falls_back_to_the_default(monkeypatch, caplog, model):
    monkeypatch.setenv("HMAC_SECRET", STRONG)
    monkeypatch.setenv("MARROW_GEMINI_MODEL", model)
    with caplog.at_level(logging.WARNING, logger="marrow"):
        settings = get_settings()
    assert settings.gemini_model == "gemini-3.1-flash-lite"
    assert "MARROW_GEMINI_MODEL" in caplog.text
