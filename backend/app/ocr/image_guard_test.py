"""Photo cleaning edge cases: transparent drawings and oversized images."""

import warnings
from io import BytesIO

import pytest
from PIL import Image, ImageDraw

from app.ocr.image_guard import clean_image
from app.platform.apperr import AppError


def png(image: Image.Image) -> bytes:
    buffer = BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


@pytest.mark.parametrize("mode", ["RGBA", "LA", "P"])
def test_ink_on_a_transparent_page_lands_on_white_paper(mode):
    # Tablet note apps export black ink on a fully transparent background.
    drawing = Image.new("RGBA", (200, 100), (0, 0, 0, 0))
    ImageDraw.Draw(drawing).rectangle((20, 40, 180, 60), fill=(0, 0, 0, 255))
    drawing = drawing.convert(mode)  # "P": a palette with a transparent entry
    cleaned = Image.open(BytesIO(clean_image(png(drawing)))).convert("L")
    assert cleaned.getpixel((5, 5)) > 245  # the page is white
    assert cleaned.getpixel((100, 50)) < 10  # the ink stays black


def test_pixel_limit_holds_even_if_another_thread_resets_the_warning_filters(monkeypatch):
    # warnings filters are process-wide; a parallel request can drop an "error" filter mid-decode.
    monkeypatch.setattr(warnings, "simplefilter", lambda *args, **kwargs: None)
    with pytest.raises(AppError) as error:
        clean_image(png(Image.new("1", (5000, 4000))))
    assert error.value.status == 422
