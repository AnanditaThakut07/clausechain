"""Read a stored contract: ask a reader, check every answer, save the result."""

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import ai, basic_reader
from .documents import record
from .models import Document, Obligation, SavedReading, Term
from .parsing import quote_boxes
from .quotes import Found, locate, numbers_in, problem_with
from .terms import TERMS

NOT_FOUND = "The quoted text was not found in the contract."


def _place(found: Found | None) -> dict:
    if found is None:
        return {"page": None, "start": None, "end": None}
    return {"page": found.page, "start": found.start, "end": found.end}


def check_duties(duties: list[ai.Duty], pages: list[str]) -> list[Obligation]:
    checked: list[Obligation] = []
    seen: set[tuple] = set()
    for duty in duties:
        if (duty.side, duty.summary) in seen:
            continue
        seen.add((duty.side, duty.summary))
        found = locate(duty.quote, pages, duty.page)
        reason = None
        if found is None:
            reason = NOT_FOUND
        elif numbers_in(duty.summary) - numbers_in(duty.quote):
            reason = "A number in this summary does not appear in the quoted text."
        checked.append(
            Obligation(
                side=duty.side,
                summary=duty.summary,
                quote=duty.quote,
                review_reason=reason,
                **_place(found),
            )
        )
    return checked


def check(claims: list[ai.Claim], pages: list[str]) -> list[Term]:
    """Turn claims into terms, marking everything that is not proven by the contract."""
    terms: list[Term] = []
    seen: set[tuple] = set()
    for claim in claims:
        kind = TERMS[claim.key]
        value = (claim.key, claim.text, claim.number, claim.date, claim.currency)
        if value in seen:
            continue
        seen.add(value)
        found = locate(claim.quote, pages, claim.page)
        if found is None:
            reason = NOT_FOUND
        else:
            reason = problem_with(
                kind.kind,
                kind.unit,
                claim.quote,
                text=claim.text,
                number=claim.number,
                date_value=claim.date,
                currency=claim.currency,
            )
        terms.append(
            Term(
                key=claim.key,
                text=claim.text if kind.kind == "text" else None,
                number=claim.number if kind.kind in ("number", "money") else None,
                date_value=claim.date if kind.kind == "date" else None,
                currency=claim.currency if kind.kind == "money" else None,
                quote=claim.quote,
                review_reason=reason,
                **_place(found),
            )
        )
    for key, kind in TERMS.items():
        same = [term for term in terms if term.key == key]
        if not kind.many and len(same) > 1:
            for term in same:
                term.review_reason = (
                    term.review_reason or "The contract gives more than one value for this."
                )
    order = list(TERMS)
    return sorted(terms, key=lambda term: order.index(term.key))


def _answer(db: Session, document: Document, pages: list[str]) -> tuple[str, ai.Answer]:
    """Use a saved AI answer for the same file if there is one, so quota is not wasted."""
    key = f"{ai.PROMPT_VERSION}:{document.sha256}"
    if saved := db.get(SavedReading, key):
        return saved.reader, ai.Answer.model_validate(saved.answer)
    try:
        reader, answer = ai.read(pages)
    except ai.AiUnavailable:
        return "basic", ai.Answer.model_validate(basic_reader.read(pages))
    db.add(SavedReading(key=key, reader=reader, answer=answer.model_dump(mode="json")))
    try:
        db.commit()
    except IntegrityError:  # another request saved the same file first
        db.rollback()
    return reader, answer


def read_document(db: Session, document: Document) -> None:
    """Read once. A basic reading may be replaced by an AI one later."""
    if document.read_by not in (None, "basic"):
        return
    pages = [page.text for page in document.pages]
    # The AI call can take many seconds, so the transaction is closed while it runs.
    db.commit()
    reader, answer = _answer(db, document, pages)
    terms = check(answer.terms, pages)
    duties = check_duties(answer.obligations, pages)
    if document.kind == "pdf":
        placed = [item for item in (*terms, *duties) if item.page]
        boxes = quote_boxes(document.content, [(item.page, item.quote) for item in placed])
        for item, box in zip(placed, boxes, strict=True):
            item.boxes = box

    locked = db.scalar(
        select(Document)
        .where(Document.id == document.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if locked is None or locked.read_by not in (None, "basic"):
        db.rollback()  # deleted, or read by another request, while this one waited
        return
    if locked.read_by == "basic" and reader == "basic":
        db.rollback()
        return
    locked.terms = terms
    locked.obligations = duties
    locked.read_by = reader
    locked.read_at = datetime.now(UTC)
    record(
        db,
        locked.workspace_id,
        "contract_read",
        locked,
        reader=reader,
        terms=len(terms),
        obligations=len(duties),
        to_review=sum(1 for item in (*terms, *duties) if item.review_reason),
    )
    db.commit()
