"""Regenerate api/openapi.yaml from the backend models.

Usage (from backend/): uv run python cmd/export_openapi.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.testkit.contract import SPEC_PATH, render_openapi  # noqa: E402


def main() -> None:
    SPEC_PATH.parent.mkdir(exist_ok=True)
    SPEC_PATH.write_text(render_openapi(), encoding="utf-8", newline="\n")
    print(f"wrote {SPEC_PATH}")


if __name__ == "__main__":
    main()
