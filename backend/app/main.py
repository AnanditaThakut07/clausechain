"""HTTP API."""

import hashlib
from contextlib import asynccontextmanager
from functools import cache
from pathlib import Path, PurePosixPath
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

from . import agent, ai, approvals, claims, network, questions, redraft, review, versions
from . import audit as history
from .compare import money
from .config import settings
from .db import engine, get_db, prepare
from .documents import DuplicateDocument, add_document, load_samples, record
from .models import (
    AuditEvent,
    Claim,
    Document,
    Fix,
    Obligation,
    RenewalChoice,
    SignCheck,
    SupportLink,
    Term,
)
from .parsing import UnreadableFile, render_page
from .quotes import Found
from .reading import read_document as read_terms
from .reading import source_at
from .schemas import (
    AnswerOut,
    Approval,
    AuditLog,
    AuditOut,
    ChoiceIn,
    ClaimChange,
    ClaimOut,
    Decision,
    DocumentDetail,
    DocumentOut,
    FixChange,
    FixesOut,
    FixWanted,
    Gist,
    LinksIn,
    MapOut,
    NoticeIn,
    NoticeOut,
    ObligationOut,
    OutageIn,
    Question,
    ReviewItem,
    Role,
    SignCheckOut,
    SourceOut,
    SuggestedLink,
    Summary,
    TermOut,
    TimelineOut,
    VendorsIn,
    VersionOut,
)
from .terms import TERMS, display
from .timeline import calendar_file, events_for, show, today_in_india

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
    worked_out = {"page_count", "file", "sample_version"}
    fields = {
        name: getattr(document, name) for name in DocumentOut.model_fields if name not in worked_out
    }
    return DocumentOut(
        **fields,
        page_count=len(document.pages),
        file=document.sha256[:12],
        sample_version=versions.sample_for(document) is not None,
    )


def source(item: Term | Obligation) -> dict:
    return SourceOut.model_validate(item).model_dump()


def who(document: Document, side: str) -> str:
    """Your company buys from vendors and supplies customers."""
    if side == "both":
        return "both"
    ours = "buyer" if document.role == "vendor" else "supplier"
    return "us" if side == ours else "them"


def gist_of(document: Document) -> Gist | None:
    """The AI's sentence if it was proven, or a plain one made from proven terms."""
    if document.gist:
        return Gist(text=document.gist, written_by="ai", sources=document.gist_sources or [])
    terms = {term.key: term for term in document.terms if not term.review_reason and term.page}
    fee = terms.get("monthly_fee") or terms.get("annual_fee")
    last = terms.get("expiry_date") or terms.get("renewal_date")
    parts = []
    if fee:
        per = "month" if fee.key == "monthly_fee" else "year"
        parts.append(f"{money(fee.number, fee.currency)} a {per}")
    if last:
        parts.append(f"{'ends' if last.key == 'expiry_date' else 'renews'} {show(last.date_value)}")
    if not parts:
        return None
    pages = [page.text for page in document.pages]
    sources = []
    for term in (fee, last):
        if term:
            found = Found(term.page, term.start, term.end)
            sources.append({**source_at(found, pages), "quote": term.quote, "boxes": term.boxes})
    return Gist(text=f"{', '.join(parts)}.", written_by="code", sources=sources)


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
        gist=gist_of(document),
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


def received(file: UploadFile) -> tuple[bytes, str]:
    data = file.file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        limit = settings.max_upload_bytes // (1024 * 1024)
        raise HTTPException(413, f"This file is larger than {limit} MB.")
    name = PurePosixPath((file.filename or "contract").replace("\\", "/")).name or "contract"
    return data, name


@app.post(BASE + "/documents", status_code=201)
def upload_document(
    workspace: UUID,
    db: Db,
    file: Annotated[UploadFile, File()],
    role: Annotated[Role, Form()],
    counterparty: Annotated[str, Form(min_length=1, max_length=120)],
) -> DocumentOut:
    data, name = received(file)
    if not counterparty.strip():
        raise HTTPException(422, "Enter the name of the other company.")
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
    return picture(image)


def picture(image: bytes) -> Response:
    # The address contains the file's fingerprint, so the browser can keep the image.
    return Response(
        image,
        media_type="image/webp",
        headers={"Cache-Control": "private, max-age=86400, immutable"},
    )


@app.get(BASE + "/documents/{document_id}/version")
def read_version(workspace: UUID, document_id: UUID, db: Db) -> VersionOut | None:
    return versions.build(db, find(db, workspace, document_id))


def compare_with(db: Session, document: Document, data: bytes, name: str) -> VersionOut:
    try:
        versions.add(db, document, data, name)
    except (versions.CannotCompare, UnreadableFile) as error:
        raise HTTPException(422, str(error)) from error
    db.expire_all()
    return versions.build(db, document)


@app.post(BASE + "/documents/{document_id}/version", status_code=201)
def add_version(
    workspace: UUID, document_id: UUID, db: Db, file: Annotated[UploadFile, File()]
) -> VersionOut:
    return compare_with(db, find(db, workspace, document_id), *received(file))


@app.post(BASE + "/documents/{document_id}/version/sample", status_code=201)
def add_sample_version(workspace: UUID, document_id: UUID, db: Db) -> VersionOut:
    document = find(db, workspace, document_id)
    path = versions.sample_for(document)
    if path is None:
        raise HTTPException(404, "There is no sample version of this contract.")
    return compare_with(db, document, path.read_bytes(), path.name)


@app.get(BASE + "/documents/{document_id}/version/pages/{number}.webp")
def version_image(workspace: UUID, document_id: UUID, number: int, db: Db) -> Response:
    document = find(db, workspace, document_id)
    version = document.version
    if version is None or version.kind != "pdf" or not 1 <= number <= len(version.pages):
        raise HTTPException(404, "This page does not exist.")
    key = (version.sha256, number)
    image = sample_pages.get(key) or render_page(version.content, number)
    path = versions.sample_for(document)
    if path and path.name == version.filename and version.sha256 == sample_print(path):
        sample_pages[key] = image
    return picture(image)


@cache
def sample_print(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


@app.post(BASE + "/documents/{document_id}/version/accept")
def accept_version(workspace: UUID, document_id: UUID, db: Db) -> DocumentDetail:
    try:
        versions.accept(db, find(db, workspace, document_id))
    except versions.CannotCompare as error:
        raise HTTPException(422, str(error)) from error
    db.expire_all()
    return to_detail(find(db, workspace, document_id))


@app.delete(BASE + "/documents/{document_id}/version", status_code=204)
def drop_version(workspace: UUID, document_id: UUID, db: Db) -> None:
    versions.drop(db, find(db, workspace, document_id))


def row_of(document: Document, source: dict) -> str | None:
    """Which fact on the contract page does this sentence prove?"""
    for kind, items in (("term", document.terms), ("duty", document.obligations)):
        for item in items:
            if item.page == source["page"] and source["start"] <= item.start < source["end"]:
                return f"{kind}-{item.id}"
    return None


@app.post(BASE + "/questions")
def answer_question(workspace: UUID, body: Question, db: Db) -> AnswerOut:
    try:
        return questions.ask(db, str(workspace), body.question.strip(), row_of)
    except questions.NothingToAsk as error:
        raise HTTPException(422, str(error)) from error
    except ai.AiUnavailable as error:
        raise HTTPException(503, "The AI is busy right now. Try again in a minute.") from error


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
    events += claims.deadlines(db, str(workspace), today)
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
        waiting=len(approvals.waiting(db, str(workspace))),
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
def audit_log(workspace: UUID, db: Db) -> AuditLog:
    events = history.history(db, str(workspace))
    fields = ("id", "document_id", "action", "detail", "created_at")
    shown = [
        AuditOut(who=history.who(event), **{name: getattr(event, name) for name in fields})
        for event in events[:-501:-1]
    ]
    return AuditLog(
        events=shown,
        sealed=sum(event.seal is not None for event in events),
        broken=history.broken(events),
    )


@app.get(BASE + "/audit.csv")
def audit_file(workspace: UUID, db: Db) -> Response:
    return Response(
        history.as_csv(history.history(db, str(workspace))),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="clausechain-audit-log.csv"'},
    )


@app.get(BASE + "/approvals")
def list_approvals(workspace: UUID, db: Db) -> list[Approval]:
    return approvals.waiting(db, str(workspace))


def find_claim(db: Session, workspace: UUID, claim_id: UUID) -> Claim:
    claim = db.get(Claim, str(claim_id))
    if claim is None or db.get(Document, claim.vendor_id).workspace_id != str(workspace):
        raise HTTPException(404, "This claim was not found in your workspace.")
    return claim


@app.get(BASE + "/claims")
def list_claims(workspace: UUID, db: Db) -> list[ClaimOut]:
    return [claims.show_claim(db, claim) for claim in claims.mine(db, str(workspace))]


@app.post(BASE + "/documents/{document_id}/notice")
def read_notice(workspace: UUID, document_id: UUID, body: NoticeIn, db: Db) -> NoticeOut:
    try:
        return claims.read_notice(db, find(db, workspace, document_id), body.text)
    except ai.AiUnavailable as error:
        raise HTTPException(503, "The AI is busy right now. Enter the times below.") from error


@app.post(BASE + "/documents/{document_id}/claims", status_code=201)
def add_claim(workspace: UUID, document_id: UUID, body: OutageIn, db: Db) -> ClaimOut:
    try:
        claim = claims.add(db, find(db, workspace, document_id), body.start, body.end)
    except claims.CannotClaim as error:
        raise HTTPException(422, str(error)) from error
    return claims.show_claim(db, claim)


@app.patch(BASE + "/claims/{claim_id}")
def change_claim(workspace: UUID, claim_id: UUID, body: ClaimChange, db: Db) -> ClaimOut:
    claim = find_claim(db, workspace, claim_id)
    try:
        claims.change(db, claim, body=body.body, state=body.state)
    except claims.CannotClaim as error:
        raise HTTPException(422, str(error)) from error
    return claims.show_claim(db, claim)


@app.delete(BASE + "/claims/{claim_id}", status_code=204)
def drop_claim(workspace: UUID, claim_id: UUID, db: Db) -> None:
    claims.drop(db, find_claim(db, workspace, claim_id))
