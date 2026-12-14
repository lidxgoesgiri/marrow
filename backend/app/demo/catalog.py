"""Bundled lessons and synthetic learner personas. Zero real learner data."""

import json
from functools import cache
from pathlib import Path

from pydantic import BaseModel, Field

from app.audit.model import Channel
from app.study.model import Slug, StudyPack

DATA = Path(__file__).parent / "data"


class SyntheticPersona(BaseModel):
    id: Slug
    name: str
    profile: str
    story: str
    study_pack_id: Slug
    channel: Channel
    recall_text: str
    jol_confidence: int = Field(ge=0, le=100)
    sample_repairs: dict[str, str] = Field(
        default_factory=dict, description="Example micro-repair answers, keyed by concept id."
    )
    is_synthetic: bool = True


@cache
def _packs() -> dict[str, StudyPack]:
    packs = [
        StudyPack.model_validate_json(path.read_text(encoding="utf-8"))
        for path in sorted((DATA / "packs").glob("*.json"))
    ]
    return {pack.id: pack for pack in packs}


def study_packs() -> list[StudyPack]:
    return list(_packs().values())


def find_pack(pack_id: str) -> StudyPack | None:
    return _packs().get(pack_id)


@cache
def personas() -> list[SyntheticPersona]:
    raw = json.loads((DATA / "personas.json").read_text(encoding="utf-8"))
    return [SyntheticPersona.model_validate(item) for item in raw]
