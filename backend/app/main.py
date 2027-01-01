"""HTTP API."""

from contextlib import asynccontextmanager
from pathlib import PurePosixPath
from typing import Annotated
from uuid import UUID

from fastapi import Depends, FastAPI, File, Form, HTTPException, Response, UploadFile
from sqlalchemy import select, text
from sqlalchemy.orm import Session, selectinload

from .config import settings
from .db import Base, engine, get_db
from .documents import DuplicateDocument, add_document, load_samples, record
from .models import AuditEvent, Document
from .parsing import UnreadableFile, render_page
from .reading import read_document as read_terms
from .schemas import AuditOut, DocumentDetail, DocumentOut, Role, TermOut
from .terms import TERMS, display


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(engine)
    yield


app = FastAPI(title="ClauseChain API", version="0.1.0", lifespan=lifespan)
Db = Annotated[Session, Depends(get_db)]
BASE = "/api/workspaces/{workspace}"


def to_out(document: Document) -> DocumentOut:
    fields = {
        name: getattr(document, name) for name in DocumentOut.model_fields if name != "page_count"
    }
    return DocumentOut(**fields, page_count=len(document.pages))


def to_detail(document: Document) -> DocumentDetail:
    terms = [
        TermOut(
            id=term.id,
            key=term.key,
            label=TERMS[term.key].label,
            value=display(
                term.key,
                text=term.text,
                number=term.number,
                date_value=term.date_value,
                currency=term.currency,
            ),
            quote=term.quote,
            page=term.page,
            start=term.start,
            end=term.end,
            boxes=term.boxes,
            review_reason=term.review_reason,
        )
        for term in document.terms
    ]
    found = {term.key for term in document.terms}
    return DocumentDetail(
        **to_out(document).model_dump(),
        pages=document.pages,
        terms=terms,
        not_found=[t.label for key, t in TERMS.items() if key not in found]
        if document.read_by
        else [],
    )


def find(db: Session, workspace: UUID, document_id: UUID) -> Document:
    document = db.scalar(
        select(Document)
        .where(Document.id == str(document_id), Document.workspace_id == str(workspace))
        .options(selectinload(Document.pages))
    )
    if document is None:
        raise HTTPException(404, "This contract was not found in your workspace.")
    return document


@app.get("/api/health")
def health(db: Db) -> dict:
    db.execute(text("SELECT 1"))
    return {"status": "ok", "version": app.version}


@app.get(BASE + "/documents")
def list_documents(workspace: UUID, db: Db) -> list[DocumentOut]:
    documents = db.scalars(
        select(Document)
        .where(Document.workspace_id == str(workspace))
        .options(selectinload(Document.pages))
        .order_by(Document.created_at)
    )
    return [to_out(document) for document in documents]


@app.post(BASE + "/documents", status_code=201)
def upload_document(
    workspace: UUID,
    db: Db,
    file: Annotated[UploadFile, File()],
    role: Annotated[Role, Form()],
    counterparty: Annotated[str, Form(min_length=1, max_length=120)],
) -> DocumentOut:
    data = file.file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        limit = settings.max_upload_bytes // (1024 * 1024)
        raise HTTPException(413, f"This file is larger than {limit} MB.")
    if not counterparty.strip():
        raise HTTPException(422, "Enter the name of the other company.")
    name = PurePosixPath((file.filename or "contract").replace("\\", "/")).name or "contract"
    try:
        document = add_document(
            db,
            str(workspace),
            data=data,
            filename=name,
            role=role,
            counterparty=counterparty.strip(),
        )
    except DuplicateDocument as error:
        raise HTTPException(409, str(error)) from error
    except UnreadableFile as error:
        raise HTTPException(422, str(error)) from error
    return to_out(document)


@app.post(BASE + "/samples")
def add_samples(workspace: UUID, db: Db) -> list[DocumentOut]:
    try:
        load_samples(db, str(workspace))
    except UnreadableFile as error:
        raise HTTPException(422, str(error)) from error
    return list_documents(workspace, db)


@app.get(BASE + "/documents/{document_id}")
def read_document(workspace: UUID, document_id: UUID, db: Db) -> DocumentDetail:
    return to_detail(find(db, workspace, document_id))


@app.post(BASE + "/documents/{document_id}/read")
def read_contract_terms(workspace: UUID, document_id: UUID, db: Db) -> DocumentDetail:
    read_terms(db, find(db, workspace, document_id))
    db.expire_all()
    return to_detail(find(db, workspace, document_id))


@app.get(BASE + "/documents/{document_id}/pages/{number}.webp")
def page_image(workspace: UUID, document_id: UUID, number: int, db: Db) -> Response:
    document = find(db, workspace, document_id)
    if document.kind != "pdf" or not 1 <= number <= len(document.pages):
        raise HTTPException(404, "This page does not exist.")
    image = render_page(document.content, number)
    # A stored contract never changes, so the browser can keep the image.
    return Response(
        image,
        media_type="image/webp",
        headers={"Cache-Control": "private, max-age=86400, immutable"},
    )


@app.delete(BASE + "/documents/{document_id}", status_code=204)
def delete_document(workspace: UUID, document_id: UUID, db: Db) -> None:
    document = find(db, workspace, document_id)
    record(db, str(workspace), "contract_deleted", document)
    db.delete(document)
    db.commit()


@app.get(BASE + "/audit")
def audit(workspace: UUID, db: Db) -> list[AuditOut]:
    return db.scalars(
        select(AuditEvent)
        .where(AuditEvent.workspace_id == str(workspace))
        .order_by(AuditEvent.id.desc())
        .limit(200)
    ).all()
