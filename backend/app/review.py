"""Let a person settle what the contract alone could not prove."""

import re
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .documents import record
from .models import Document, Obligation, Term
from .quotes import dates_in, numbers_in
from .schemas import Decision, ReviewItem
from .terms import TERMS, display


class NothingToReview(ValueError):
    pass


def value_of(term: Term) -> str | None:
    if term.text is None and term.number is None and term.date_value is None:
        return None
    return display(
        term.key,
        text=term.text,
        number=term.number,
        date_value=term.date_value,
        currency=term.currency,
    )


def queue(db: Session, workspace: str) -> list[ReviewItem]:
    documents = db.scalars(
        select(Document)
        .where(Document.workspace_id == workspace)
        .options(selectinload(Document.terms), selectinload(Document.obligations))
        .order_by(Document.created_at)
    )
    items = []
    for document in documents:
        for item in (*document.terms, *document.obligations):
            if not item.review_reason:
                continue
            is_term = isinstance(item, Term)
            kind = TERMS[item.key] if is_term else None
            items.append(
                ReviewItem(
                    document_id=document.id,
                    counterparty=document.counterparty,
                    type="term" if is_term else "obligation",
                    id=item.id,
                    kind=kind.kind if kind else "text",
                    unit=kind.unit if kind else "",
                    label=kind.label if kind else "Obligation",
                    value=value_of(item) if is_term else item.summary,
                    quote=item.quote,
                    quote_found=item.page is not None,
                    reason=item.review_reason,
                )
            )
    return items


def _set_value(item: Term | Obligation, raw: str) -> None:
    """Store a typed value, or explain what is wrong with it."""
    raw = raw.strip()
    if not raw:
        raise ValueError("Enter the correct value.")
    if isinstance(item, Obligation):
        item.summary = raw
        return
    kind = TERMS[item.key].kind
    if kind == "text":
        item.text = raw
    elif kind == "date":
        certain, _ = dates_in(raw)
        if len(certain) != 1:
            raise ValueError("Enter one date, such as 9 January 2027.")
        item.date_value = certain.pop()
    else:
        numbers = numbers_in(raw)
        if len(numbers) != 1 or re.search(r"-\s*\d", raw):
            raise ValueError("Enter one number, such as 30.")
        number = numbers.pop()
        if item.key.endswith("_percent") and number > 100:
            raise ValueError("A percentage cannot be more than 100.")
        item.number = number
        if kind == "money" and not item.currency:
            item.currency = "INR"


def decide(db: Session, document: Document, kind: str, item_id: int, decision: Decision) -> None:
    items = document.terms if kind == "term" else document.obligations
    item = next((i for i in items if i.id == item_id and i.review_reason), None)
    if item is None:
        raise NothingToReview("This has already been checked.")

    label = TERMS[item.key].label if kind == "term" else "Obligation"
    before = value_of(item) if kind == "term" else item.summary
    if decision.action == "remove":
        items.remove(item)
    else:
        if decision.action == "correct":
            _set_value(item, decision.value or "")
        elif before is None:
            raise ValueError("There is no value to confirm. Enter the correct one.")
        item.review_reason = None
        item.checked_at = datetime.now(UTC)
        if kind == "term" and not TERMS[item.key].many:
            # Settling one value settles any others that conflicted with it.
            for other in [t for t in items if t.key == item.key and t is not item]:
                items.remove(other)
    after = None
    if decision.action != "remove":
        after = value_of(item) if kind == "term" else item.summary
    record(
        db,
        document.workspace_id,
        "item_checked",
        document,
        item=label,
        decision=decision.action,
        before=before,
        after=after,
    )
    db.commit()
