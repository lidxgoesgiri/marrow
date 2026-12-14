from app.testkit.contract import SPEC_PATH, render_openapi


def test_committed_openapi_matches_the_code():
    assert SPEC_PATH.read_text(encoding="utf-8") == render_openapi(), (
        "The API changed. Regenerate the contract: uv run python cmd/export_openapi.py"
    )
