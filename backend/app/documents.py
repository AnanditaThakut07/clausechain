"""Contract storage: add, list, read, delete, and load the fictional samples."""

import hashlib
import json
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import audit
from .config import settings
from .models import AuditEvent, Document, Page
from .parsing import UnreadableFile, detect_kind, parse

SAMPLES = Path(__file__).resolve().parents[2] / "samples" / "contracts"


class DuplicateDocument(ValueError):
    pass


def record(db: Session, workspace: str, action: str, document: Document | None, **detail) -> None:
    if document:
        detail = {"counterparty": document.counterparty, "filename": document.filename, **detail}
    audit.add(
        db,
        AuditEvent(
            workspace_id=workspace,
            document_id=document.id if document else None,
            action=action,
            detail=detail,
        ),
    )


def add_document(
    db: Session,
    workspace: str,
    *,
    data: bytes,
    filename: str,
    role: str,
    counterparty: str,
    is_sample: bool = False,
) -> Document:
    count = db.scalar(
        select(func.count()).select_from(Document).where(Document.workspace_id == workspace)
    )
    if count >= settings.max_documents:
        raise UnreadableFile(f"A workspace can hold {settings.max_documents} contracts.")
    kind = detect_kind(data)
    texts = parse(data, kind, settings.max_pages)
    document = Document(
        workspace_id=workspace,
        filename=filename[:200],
        role=role,
        counterparty=counterparty,
        kind=kind,
        is_sample=is_sample,
        sha256=hashlib.sha256(data).hexdigest(),
        content=data,
        pages=[Page(number=i, text=text) for i, text in enumerate(texts, 1)],
    )
    db.add(document)
    try:
        db.flush()
    except IntegrityError as error:
        db.rollback()
        raise DuplicateDocument("This contract is already in your workspace.") from error
    record(db, workspace, "contract_added", document, pages=len(texts), role=role)
    db.commit()
    return document


def load_samples(db: Session, workspace: str) -> None:
    for item in json.loads((SAMPLES / "manifest.json").read_text()):
        try:
            add_document(
                db,
                workspace,
                data=(SAMPLES / item["filename"]).read_bytes(),
                is_sample=True,
                **item,
            )
        except DuplicateDocument:
            continue
