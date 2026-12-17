"""Validate an uploaded photo and rebuild it from pixels only, so camera,
GPS, and editing metadata never travel further. Nothing is written to disk."""

from io import BytesIO

from PIL import Image, ImageOps

from app.platform.apperr import AppError
from app.platform.config import MAX_UPLOAD_BYTES

MAX_PIXELS = 16_000_000
MAX_SIDE = 2400


def _supported(data: bytes) -> bool:
    return (
        data.startswith(b"\x89PNG\r\n\x1a\n")
        or data.startswith(b"\xff\xd8\xff")
        or (data[:4] == b"RIFF" and data[8:12] == b"WEBP")
    )


def clean_image(data: bytes) -> bytes:
    """Return the photo as a metadata-free JPEG, turned upright and at most 2400 px wide."""
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError(
            413,
            "payload_too_large",
            "This photo is larger than 4 MB. Take a smaller or cropped photo.",
        )
    if not _supported(data):
        raise AppError(415, "unsupported_media_type", "Upload a PNG, JPEG, or WebP photo.")
    try:
        with Image.open(BytesIO(data), formats=["PNG", "JPEG", "WEBP"]) as opened:
            # Size comes from the header, so a bomb is refused before any pixel is decoded.
            if opened.width * opened.height > MAX_PIXELS:
                raise Image.DecompressionBombError(f"{opened.width}x{opened.height} pixels")
            opened.draft("RGB", (MAX_SIDE, MAX_SIDE))  # JPEG only: decode at reduced scale
            upright = ImageOps.exif_transpose(opened)
            upright.thumbnail((MAX_SIDE, MAX_SIDE))
            if upright.has_transparency_data:  # ink on a transparent page: lay it on white paper
                white = Image.new("RGBA", upright.size, "white")
                upright = Image.alpha_composite(white, upright.convert("RGBA"))
            rgb = upright.convert("RGB")
    except Exception as exc:  # Pillow raises many error types on broken or hostile files
        raise AppError(
            422,
            "unreadable_image",
            "This photo could not be opened. Try another photo, or type your recall.",
        ) from exc
    pixels_only = Image.frombytes("RGB", rgb.size, rgb.tobytes())
    out = BytesIO()
    pixels_only.save(out, "JPEG", quality=90)
    return out.getvalue()
