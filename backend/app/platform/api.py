from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app.audit.handler import router as audit_router
from app.demo.handler import router as demo_router
from app.export.handler import router as export_router
from app.ocr.handler import router as ocr_router
from app.platform.config import API_VERSION, RULES_VERSION, get_settings
from app.repair.handler import router as repair_router
from app.study.handler import router as study_router

router = APIRouter(prefix="/api/v1")


class Health(BaseModel):
    status: Literal["ok"]
    version: str
    rules_version: str
    vision_provider: Literal["gemini", "none"]
    offline_mirror_supported: bool


@router.get(
    "/health", response_model=Health, tags=["platform"], summary="Liveness and grading rules"
)
def health() -> Health:
    settings = get_settings()
    server_ocr = settings.ocr_provider == "gemini" and bool(settings.gemini_api_key)
    return Health(
        status="ok",
        version=API_VERSION,
        rules_version=RULES_VERSION,
        vision_provider="gemini" if server_ocr else "none",
        offline_mirror_supported=True,
    )


for sub_router in (
    demo_router,
    study_router,
    ocr_router,
    audit_router,
    repair_router,
    export_router,
):
    router.include_router(sub_router)
