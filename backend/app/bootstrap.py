from fastapi import FastAPI

from app.platform import apperr, middleware
from app.platform.api import router
from app.platform.config import API_VERSION, get_settings

DESCRIPTION = (
    "Stateless grading service for Marrow, an active-recall studio that grades understanding, "
    "not spelling or handwriting. No accounts, no database, no stored learner data: results "
    "travel back to the browser in a signed envelope. Every endpoint has an offline twin in the "
    "web app, so learning keeps working without a connection."
)


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Marrow API",
        version=API_VERSION,
        description=DESCRIPTION,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        separate_input_output_schemas=False,
    )
    apperr.install(app)
    middleware.install(app, settings)
    app.include_router(router)

    @app.get("/", include_in_schema=False)
    def index() -> dict[str, str]:
        return {"service": "marrow-api", "docs": "/api/docs", "health": "/api/v1/health"}

    return app
