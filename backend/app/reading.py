"""Read a stored contract: ask a reader, check every answer, save the result."""

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import ai, basic_reader
from .documents import record
from .models import Document, SavedReading, Term
from .parsing import quote_boxes
from .quotes import locate, problem_with
from .terms import TERMS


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
            reason = "The quoted text was not found in the contract."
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
                page=found.page if found else None,
                start=found.start if found else None,
                end=found.end if found else None,
                review_reason=reason,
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


def _claims(db: Session, document: Document, pages: list[str]) -> tuple[str, list[ai.Claim]]:
    """Use a saved AI answer for the same file if there is one, so quota is not wasted."""
    key = f"{ai.PROMPT_VERSION}:{document.sha256}"
    if saved := db.get(SavedReading, key):
        return saved.reader, [ai.Claim.model_validate(item) for item in saved.claims]
    try:
        reader, claims = ai.read(pages)
    except ai.AiUnavailable:
        return "basic", [ai.Claim.model_validate(item) for item in basic_reader.read(pages)]
    db.add(
        SavedReading(
            key=key, reader=reader, claims=[claim.model_dump(mode="json") for claim in claims]
        )
    )
    try:
        db.commit()
    except IntegrityError:  # another request saved the same file first
        db.rollback()
    return reader, claims


def read_document(db: Session, document: Document) -> None:
    """Read once. A basic reading may be replaced by an AI one later."""
    if document.read_by not in (None, "basic"):
        return
    pages = [page.text for page in document.pages]
    # The AI call can take many seconds, so the transaction is closed while it runs.
    db.commit()
    reader, claims = _claims(db, document, pages)
    terms = check(claims, pages)
    if document.kind == "pdf":
        boxes = quote_boxes(document.content, [(t.page, t.quote) for t in terms if t.page])
        for term, box in zip((t for t in terms if t.page), boxes, strict=True):
            term.boxes = box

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
    locked.read_by = reader
    locked.read_at = datetime.now(UTC)
    record(
        db,
        locked.workspace_id,
        "contract_read",
        locked,
        reader=reader,
        terms=len(terms),
        to_review=sum(1 for term in terms if term.review_reason),
    )
    db.commit()
