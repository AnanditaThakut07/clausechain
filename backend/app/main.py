"""HTTP API."""

from contextlib import asynccontextmanager
from pathlib import PurePosixPath
from threading import Thread
from typing import Annotated, Literal
from uuid import UUID

from fastapi import (
    BackgroundTasks,
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Response,
    UploadFile,
)
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, selectinload, sessionmaker

from . import agent, ai, network, redraft, review
from .config import settings
from .db import engine, get_db, prepare
from .documents import DuplicateDocument, add_document, load_samples, record
from .models import (
    AuditEvent,
    Document,
    Fix,
    Obligation,
    RenewalChoice,
    SignCheck,
    SupportLink,
    Term,
)
from .parsing import UnreadableFile, render_page
from .reading import read_document as read_terms
from .schemas import (
    AuditOut,
    ChoiceIn,
    Decision,
    DocumentDetail,
    DocumentOut,
    FixChange,
    FixesOut,
    FixWanted,
    LinksIn,
    MapOut,
    ObligationOut,
    ReviewItem,
    Role,
    SignCheckOut,
    SourceOut,
    SuggestedLink,
    Summary,
    TermOut,
    TimelineOut,
    VendorsIn,
)
from .terms import TERMS, display
from .timeline import calendar_file, events_for, today_in_india

backup = {"state": "checking"}


@asynccontextmanager
async def lifespan(_: FastAPI):
    prepare(engine)
    # In the background, so that the first visitor does not wait for it.
    Thread(target=lambda: backup.update(state=ai.try_backup()), daemon=True).start()
    yield


app = FastAPI(title="ClauseChain API", version="0.1.0", lifespan=lifespan)
Db = Annotated[Session, Depends(get_db)]
BASE = "/api/workspaces/{workspace}"


def to_out(document: Document) -> DocumentOut:
    fields = {
        name: getattr(document, name) for name in DocumentOut.model_fields if name != "page_count"
    }
    return DocumentOut(**fields, page_count=len(document.pages))


def source(item: Term | Obligation) -> dict:
    return SourceOut.model_validate(item).model_dump()


def who(document: Document, side: str) -> str:
    """Your company buys from vendors and supplies customers."""
    if side == "both":
        return "both"
    ours = "buyer" if document.role == "vendor" else "supplier"
    return "us" if side == ours else "them"


def to_detail(document: Document) -> DocumentDetail:
    terms = [
        TermOut(
            **source(term),
            key=term.key,
            label=TERMS[term.key].label,
            value=display(
                term.key,
                text=term.text,
                number=term.number,
                date_value=term.date_value,
                currency=term.currency,
            ),
        )
        for term in document.terms
    ]
    found = {term.key for term in document.terms}
    missing = [term.label for key, term in TERMS.items() if key not in found]
    return DocumentDetail(
        **to_out(document).model_dump(),
        pages=document.pages,
        terms=terms,
        obligations=[
            ObligationOut(**source(duty), who=who(document, duty.side), summary=duty.summary)
            for duty in document.obligations
        ],
        not_found=missing if document.read_by else [],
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
    return {"status": "ok", "version": app.version, "backup_ai": backup["state"]}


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


sample_pages: dict[tuple[str, int], bytes] = {}


@app.get(BASE + "/documents/{document_id}/pages/{number}.webp")
def page_image(workspace: UUID, document_id: UUID, number: int, db: Db) -> Response:
    document = find(db, workspace, document_id)
    if document.kind != "pdf" or not 1 <= number <= len(document.pages):
        raise HTTPException(404, "This page does not exist.")
    # Drawing a page is slow on a small server. Everyone gets the same samples, so those
    # pages are kept. A user's own contract is never kept here, so deleting it is final.
    key = (document.sha256, number)
    image = sample_pages.get(key) or render_page(document.content, number)
    if document.is_sample:
        sample_pages[key] = image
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


def all_events(db: Session, workspace: UUID) -> TimelineOut:
    today = today_in_india()
    documents = db.scalars(
        select(Document)
        .where(Document.workspace_id == str(workspace))
        .options(selectinload(Document.terms), selectinload(Document.renewal_choices))
    )
    events = [event for document in documents for event in events_for(document, today)]
    return TimelineOut(today=today, events=sorted(events, key=lambda event: event.date))


@app.get(BASE + "/map")
def contract_map(workspace: UUID, db: Db) -> MapOut:
    return network.build(db, str(workspace))


@app.post(BASE + "/map/suggest")
def suggest_links(workspace: UUID, db: Db) -> list[SuggestedLink]:
    try:
        return network.suggest(db, str(workspace))
    except ai.AiUnavailable as error:
        raise HTTPException(
            503, "The AI could not suggest connections right now. You can choose them yourself."
        ) from error


@app.put(BASE + "/map/links")
def confirm_links(workspace: UUID, body: LinksIn, db: Db) -> MapOut:
    try:
        network.confirm(
            db, str(workspace), {(link.customer_id, link.vendor_id) for link in body.links}
        )
    except network.BadLink as error:
        raise HTTPException(422, str(error)) from error
    return network.build(db, str(workspace))


@app.get(BASE + "/timeline")
def timeline(workspace: UUID, db: Db) -> TimelineOut:
    return all_events(db, workspace)


@app.get(BASE + "/timeline.ics")
def timeline_calendar(workspace: UUID, db: Db) -> Response:
    found = all_events(db, workspace)
    coming = [event for event in found.events if event.date >= found.today]
    return Response(
        calendar_file(coming),
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="clausechain-dates.ics"'},
    )


@app.put(BASE + "/documents/{document_id}/renewal", status_code=204)
def choose_renewal(workspace: UUID, document_id: UUID, body: ChoiceIn, db: Db) -> None:
    document = find(db, workspace, document_id)
    deadlines = [e.date for e in events_for(document, today_in_india()) if e.kind == "notice"]
    if body.deadline not in deadlines:
        raise HTTPException(422, "This deadline has changed. Reload the page and try again.")
    for old in [c for c in document.renewal_choices if c.deadline == body.deadline]:
        document.renewal_choices.remove(old)
    db.flush()
    if body.choice:
        document.renewal_choices.append(RenewalChoice(deadline=body.deadline, choice=body.choice))
    record(
        db,
        str(workspace),
        "renewal_decided",
        document,
        choice=body.choice or "undecided",
        deadline=body.deadline.isoformat(),
    )
    db.commit()


@app.get(BASE + "/review")
def review_queue(workspace: UUID, db: Db) -> list[ReviewItem]:
    return review.queue(db, str(workspace))


@app.post(BASE + "/documents/{document_id}/review/{kind}/{item_id}", status_code=204)
def decide(
    workspace: UUID,
    document_id: UUID,
    kind: Literal["term", "obligation"],
    item_id: int,
    decision: Decision,
    db: Db,
) -> None:
    try:
        review.decide(db, find(db, workspace, document_id), kind, item_id, decision)
    except review.NothingToReview as error:
        raise HTTPException(404, str(error)) from error
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@app.get(BASE + "/summary")
def summary(workspace: UUID, db: Db) -> Summary:
    mine = Document.workspace_id == str(workspace)
    documents = db.execute(select(Document.id, Document.role, Document.read_by).where(mine)).all()

    linked = set(
        db.scalars(
            select(SupportLink.customer_id)
            .join(Document, Document.id == SupportLink.customer_id)
            .where(mine)
        )
    )

    def some(key, *conditions) -> bool:
        query = select(key).join(Document, Document.id == key).where(mine, *conditions)
        return db.scalar(query.limit(1)) is not None

    return Summary(
        to_check=len(review.queue(db, str(workspace))),
        alerts=sum(event.alert for event in all_events(db, workspace).events),
        recorded=db.scalar(
            select(func.count())
            .select_from(AuditEvent)
            .where(AuditEvent.workspace_id == str(workspace))
        ),
        contracts=len(documents),
        unread=sum(not read_by for *_, read_by in documents),
        unlinked=sum(r == "customer" and key not in linked for key, r, _ in documents),
        read={role for _, role, read_by in documents if read_by} == {"vendor", "customer"},
        checked=some(SignCheck.document_id, SignCheck.status == "done"),
        fixed=some(Fix.customer_id, Fix.state != "draft"),
        decided=some(RenewalChoice.document_id),
    )


def find_check(db: Session, workspace: UUID, check_id: UUID) -> SignCheck:
    check = db.get(SignCheck, str(check_id))
    if check is None or check.workspace_id != str(workspace):
        raise HTTPException(404, "This check was not found in your workspace.")
    return check


@app.post(BASE + "/documents/{document_id}/check", status_code=201)
def start_check(workspace: UUID, document_id: UUID, db: Db) -> SignCheckOut:
    try:
        return agent.begin(db, find(db, workspace, document_id))
    except agent.NotReady as error:
        raise HTTPException(422, str(error)) from error


@app.get(BASE + "/documents/{document_id}/check")
def latest_check(workspace: UUID, document_id: UUID, db: Db) -> SignCheckOut | None:
    document = find(db, workspace, document_id)
    check = db.scalar(
        select(SignCheck)
        .where(SignCheck.document_id == document.id)
        .order_by(SignCheck.created_at.desc())
        .limit(1)
    )
    if check:
        agent.rescue(db, check).outdated = agent.is_outdated(db, check)
    return check


@app.post(BASE + "/checks/{check_id}/run", status_code=202)
def run_check(
    workspace: UUID, check_id: UUID, body: VendorsIn, db: Db, background: BackgroundTasks
) -> SignCheckOut:
    check = find_check(db, workspace, check_id)
    try:
        agent.confirm_vendors(db, check, body.vendor_ids)
    except agent.NotReady as error:
        raise HTTPException(422, str(error)) from error
    background.add_task(agent.run, sessionmaker(db.get_bind(), expire_on_commit=False), check.id)
    return check


@app.get(BASE + "/checks/{check_id}")
def read_check(workspace: UUID, check_id: UUID, db: Db) -> SignCheckOut:
    return agent.rescue(db, find_check(db, workspace, check_id))


@app.get(BASE + "/checks/{check_id}/fixes")
def list_fixes(workspace: UUID, check_id: UUID, db: Db) -> FixesOut:
    return redraft.listing(db, find_check(db, workspace, check_id))


@app.post(BASE + "/checks/{check_id}/fixes")
def write_fixes(workspace: UUID, check_id: UUID, db: Db, body: FixWanted | None = None) -> FixesOut:
    check = find_check(db, workspace, check_id)
    try:
        redraft.write(db, check, (body.check, body.vendor_id, body.side) if body else None)
    except redraft.CannotFix as error:
        raise HTTPException(422, str(error)) from error
    return redraft.listing(db, check)


@app.patch(BASE + "/checks/{check_id}/fixes/{fix_id}")
def change_fix(workspace: UUID, check_id: UUID, fix_id: int, body: FixChange, db: Db) -> FixesOut:
    check = find_check(db, workspace, check_id)
    try:
        redraft.change(db, check, fix_id, body.clause, body.state)
    except redraft.CannotFix as error:
        raise HTTPException(422, str(error)) from error
    return redraft.listing(db, check)


@app.post(BASE + "/checks/{check_id}/letters/{document_id}/sent")
def letter_sent(workspace: UUID, check_id: UUID, document_id: UUID, db: Db) -> FixesOut:
    check = find_check(db, workspace, check_id)
    try:
        redraft.mark_sent(db, check, str(document_id))
    except redraft.CannotFix as error:
        raise HTTPException(422, str(error)) from error
    return redraft.listing(db, check)


@app.get(BASE + "/audit")
def audit(workspace: UUID, db: Db) -> list[AuditOut]:
    return db.scalars(
        select(AuditEvent)
        .where(AuditEvent.workspace_id == str(workspace))
        .order_by(AuditEvent.id.desc())
        .limit(200)
    ).all()
