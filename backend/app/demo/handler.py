from fastapi import APIRouter
from pydantic import BaseModel

from app.demo.catalog import SyntheticPersona, personas, study_packs
from app.platform.config import RULES_VERSION
from app.study.model import StudyPack

router = APIRouter(tags=["demo"])


class DemoBundle(BaseModel):
    study_packs: list[StudyPack]
    personas: list[SyntheticPersona]
    rules_version: str


@router.get("/demo", response_model=DemoBundle, summary="Bundled lessons and synthetic learners")
def demo() -> DemoBundle:
    return DemoBundle(study_packs=study_packs(), personas=personas(), rules_version=RULES_VERSION)
