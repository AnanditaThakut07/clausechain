"""Read a stored contract: ask a reader, check every answer, save the result."""

from datetime import UTC, datetime
from functools import partial

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import ai, basic_reader
from .documents import record
from .models import Document, Obligation, SavedReading, Term
from .parsing import quote_boxes
from .quotes import (
    Found,
    clause_label,
    locate,
    numbers_in,
    problem_with,
    sentence_around,
    unproven,
)
from .second_look import second_look
from .terms import TERMS

NOT_FOUND = "The quoted text was not found in the contract."


def _place(found: Found | None) -> dict:
    if found is None:
        return {"page": None, "start": None, "end": None}
    return {"page": found.page, "start": found.start, "end": found.end}


def _prove(quote: str, page: int | None, pages: list[str], problem) -> tuple:
    """Find a quote and check it. Returns the quote, its place, and the reason if it fails.

    Readers sometimes stop at the end of a printed line, before the number. Then the check is
    repeated on the full sentence, which is taken from the contract and not from the reader.
    """
    found = locate(quote, pages, page)
    if found is None:
        return quote, None, NOT_FOUND
    reason = problem(quote)
    if reason:
        sentence, place = sentence_around(found, pages)
        if problem(sentence) is None:
            return sentence, place, None
    return quote, found, reason


def check_duties(duties: list[ai.Duty], pages: list[str]) -> list[Obligation]:
    checked: list[Obligation] = []
    seen: set[tuple] = set()
    for duty in duties:
        if (duty.side, duty.summary) in seen:
            continue
        seen.add((duty.side, duty.summary))

        def problem(quote: str, duty: ai.Duty = duty) -> str | None:
            if numbers_in(duty.summary) - numbers_in(quote):
                return "A number in this summary does not appear in the quoted text."
            return None

        quote, found, reason = _prove(duty.quote, duty.page, pages, problem)
        checked.append(
            Obligation(
                side=duty.side,
                summary=duty.summary,
                quote=quote,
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
        problem = partial(
            problem_with,
            kind.kind,
            kind.unit,
            text=claim.text,
            number=claim.number,
            date_value=claim.date,
            currency=claim.currency,
        )
        quote, found, reason = _prove(claim.quote, claim.page, pages, problem)
        if claim.key == "exit_notice_days" and "force majeure" in quote.lower():
            reason = reason or "This is about force majeure, not leaving without a reason."
        terms.append(
            Term(
                key=claim.key,
                text=claim.text if kind.kind == "text" else None,
                number=claim.number if kind.kind in ("number", "money") else None,
                date_value=claim.date if kind.kind == "date" else None,
                currency=claim.currency if kind.kind == "money" else None,
                quote=quote,
                review_reason=reason,
                **_place(found),
            )
        )
    proven = {term.key for term in terms if not term.review_reason}
    # Code works these out from the proven dates, so an unproven copy would only be noise.
    worked_out = {"term_months": {"expiry_date"}, "renewal_date": {"expiry_date", "renewal_months"}}
    terms = [
        term
        for term in terms
        if not (term.review_reason and worked_out.get(term.key, {""}) <= proven)
    ]
    for key, kind in TERMS.items():
        # A sentence without an exact value does not contradict the one that has it.
        same = [
            term
            for term in terms
            if term.key == key and (term.text or term.number is not None or term.date_value)
        ]
        if not kind.many and len(same) > 1:
            for term in same:
                term.review_reason = (
                    term.review_reason or "The contract gives more than one value for this."
                )
    order = list(TERMS)
    return sorted(terms, key=lambda term: order.index(term.key))


def source_at(found: Found, pages: list[str]) -> dict:
    """A full sentence of the contract, ready to be shown as proof."""
    sentence, place = sentence_around(found, pages)
    label = clause_label(pages[place.page - 1], place.start)
    return {
        "quote": sentence,
        **_place(place),
        "label": f"Clause {label}" if label else f"Page {place.page}",
        "boxes": [],
    }


def check_gist(gist: ai.Gist | None, pages: list[str]) -> tuple[str | None, list[dict]]:
    """Keep the AI's sentence only if its numbers and dates are in the clauses it points to."""
    sources: list[dict] = []
    for item in gist.quotes[:4] if gist else []:
        if found := locate(item.quote, pages, item.page):
            source = source_at(found, pages)
            if source["label"] not in [other["label"] for other in sources]:
                sources.append(source)
    text = " ".join(gist.text.split()) if gist else ""
    words = " ".join(source["quote"] for source in sources)
    if not sources or not 10 <= len(text) <= 240 or unproven(text, words):
        return None, []
    return text, sources


def answer_for(db: Session, sha256: str, pages: list[str]) -> tuple[str, ai.Answer]:
    """Use a saved AI answer for the same file if there is one, so quota is not wasted."""
    key = f"{ai.PROMPT_VERSION}:{sha256}"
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
    reader, answer = answer_for(db, document.sha256, pages)
    terms = check(answer.terms, pages)
    if reader != "basic":
        terms += second_look(terms, pages)
    duties = check_duties(answer.obligations, pages)
    gist, gist_sources = check_gist(answer.gist, pages)
    if document.kind == "pdf":
        placed = [item for item in (*terms, *duties) if item.page]
        wanted = [(item.page, item.quote) for item in placed]
        wanted += [(source["page"], source["quote"]) for source in gist_sources]
        boxes = quote_boxes(document.content, wanted)
        for item, box in zip(placed, boxes, strict=False):
            item.boxes = box
        for source, box in zip(gist_sources, boxes[len(placed) :], strict=True):
            source["boxes"] = box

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
    locked.gist, locked.gist_sources = gist, gist_sources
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
