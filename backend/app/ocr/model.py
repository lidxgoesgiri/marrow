from typing import Literal

from pydantic import BaseModel, Field


class OcrResult(BaseModel):
    text: str = Field(description="Transcript to review and edit before checking.")
    confidence: float = Field(ge=0.0, le=1.0)
    provider: Literal["gemini", "none"]
    fallback_to_browser_ocr: bool = Field(
        description="True: read the photo in the browser instead."
    )
    exif_stripped: bool = Field(
        description="Camera and location metadata were removed before any use."
    )
    warnings: list[str]
