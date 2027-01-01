"""Turn an uploaded file into page text and page images.

Uploads are untrusted, so the type is decided by content, sizes are capped before
anything is expanded, and every failure becomes a message the user can act on.
"""

import io
import threading
import zipfile

import pypdfium2 as pdfium
from docx import Document as open_docx
from docx.table import Table

MAX_DOCX_EXPANDED = 60 * 1024 * 1024

# PDFium is not thread-safe, and FastAPI runs sync routes in a thread pool.
_pdf_lock = threading.Lock()


class UnreadableFile(ValueError):
    """The file cannot be used. The message is shown to the user."""


def detect_kind(data: bytes) -> str:
    if data[:1024].lstrip().startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"PK"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                if "word/document.xml" in archive.namelist():
                    return "docx"
        except zipfile.BadZipFile:
            pass
    raise UnreadableFile("This is not a PDF or Word (.docx) file.")


def parse(data: bytes, kind: str, max_pages: int) -> list[str]:
    pages = _parse_pdf(data, max_pages) if kind == "pdf" else _parse_docx(data)
    if sum(len(page.strip()) for page in pages) < 40:
        raise UnreadableFile(
            "No readable text was found. If this is a scan, upload a text-based PDF instead."
        )
    return pages


def _parse_pdf(data: bytes, max_pages: int) -> list[str]:
    with _pdf_lock:
        try:
            pdf = pdfium.PdfDocument(data)
        except pdfium.PdfiumError as error:
            raise UnreadableFile("This PDF is damaged or password-protected.") from error
        try:
            if len(pdf) > max_pages:
                raise UnreadableFile(f"This PDF has {len(pdf)} pages. The limit is {max_pages}.")
            # NUL characters are legal in PDF text but rejected by Postgres.
            return [
                page.get_textpage().get_text_bounded().replace("\x00", "").replace("\r\n", "\n")
                for page in pdf
            ]
        finally:
            pdf.close()


def _parse_docx(data: bytes) -> list[str]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if sum(item.file_size for item in archive.infolist()) > MAX_DOCX_EXPANDED:
            raise UnreadableFile("This Word file is too large once opened.")
    try:
        document = open_docx(io.BytesIO(data))
    except Exception as error:  # python-docx raises many types for malformed files
        raise UnreadableFile("This Word file is damaged and cannot be opened.") from error
    blocks: list[str] = []
    for block in document.iter_inner_content():
        if isinstance(block, Table):
            blocks += [" | ".join(cell.text.strip() for cell in row.cells) for row in block.rows]
        elif block.text.strip():
            blocks.append(block.text.strip())
    # Word files have no fixed pages, so the whole contract is treated as one.
    return ["\n\n".join(blocks)]


def render_page(data: bytes, number: int, width: int = 1400) -> bytes:
    with _pdf_lock:
        pdf = pdfium.PdfDocument(data)
        try:
            page = pdf[number - 1]
            image = page.render(scale=width / page.get_width()).to_pil()
        finally:
            pdf.close()
    buffer = io.BytesIO()
    image.convert("RGB").save(buffer, "WEBP", quality=82)
    return buffer.getvalue()
