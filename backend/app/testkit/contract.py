"""api/openapi.yaml is generated from the FastAPI models; a test fails when it drifts."""

from pathlib import Path

import yaml

from app.bootstrap import create_app

SPEC_PATH = Path(__file__).resolve().parents[3] / "api" / "openapi.yaml"


def render_openapi() -> str:
    spec = create_app().openapi()
    return yaml.safe_dump(spec, sort_keys=False, allow_unicode=True, width=100)
