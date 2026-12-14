"""Read study notes from an uploaded text file or a text-based PDF."""

from io import BytesIO

from pypdf import PdfReader

from app.platform.apperr import AppError
from app.study.service import MAX_NOTES

MAX_PDF_PAGES = 30
MIN_PDF_TEXT = 40
MAX_CONTENT_BYTES = 2_000_000


def pdf_text(data: bytes) -> str:
    try:
        reader = PdfReader(BytesIO(data))
        # Many PDFs are locked only against editing and open with an empty password.
        if reader.is_encrypted and not reader.decrypt(""):
            raise AppError(
                422,
                "encrypted_pdf",
                "This PDF is password-protected. Paste your notes as text instead.",
            )
        parts: list[str] = []
        content_bytes = 0
        for page in reader.pages[:MAX_PDF_PAGES]:
            contents = page.get_contents()
            content_bytes += len(contents.get_data()) if contents is not None else 0
            # Megabytes of drawing operators are not study notes, and parsing them takes minutes.
            if content_bytes > MAX_CONTENT_BYTES:
                if not any(parts):
                    raise AppError(
                        422,
                        "pdf_too_complex",
                        "This PDF is too heavy to read here. Paste the key pages as text instead.",
                    )
                break
            parts.append(page.extract_text() or "")
            if sum(map(len, parts)) >= MAX_NOTES:  # later pages would be cut anyway
                break
        text = "\n".join(parts)
    except AppError:
        raise
    except Exception as exc:  # pypdf raises many error types on broken or hostile files
        raise AppError(
            422, "unreadable_pdf", "This PDF could not be read. Paste your notes as text instead."
        ) from exc
    if len(text.strip()) < MIN_PDF_TEXT:
        raise AppError(
            422,
            "scanned_pdf",
            "This PDF looks scanned as images. Paste your notes as text instead, or pick a sample lesson.",
        )
    return text


def notes_from_upload(data: bytes) -> str:
    if data.startswith(b"%PDF-"):
        return pdf_text(data)
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise AppError(
            415, "unsupported_media_type", "Upload a PDF or a .txt file, or paste your notes."
        ) from exc
    if "\x00" in text:
        raise AppError(
            415, "unsupported_media_type", "Upload a PDF or a .txt file, or paste your notes."
        )
    return text
