"""The history of everything that happened, and the seal that shows if it was changed.

Each entry is sealed with a fingerprint of itself and of the entry before it. Editing an entry,
or taking one out of the middle, breaks the chain from that point on.
"""

import csv
import hashlib
import io
import json
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import AuditEvent

# Who took each step. Everything that is not here was done by the user.
AI = {"contract_read", "fixes_written", "notice_read"}
CODE = {"contract_checked", "version_compared", "claim_worked_out"}


def who(event: AuditEvent) -> str:
    if event.action in AI and event.detail.get("reader") != "basic":
        return "ai"
    return "code" if event.action in AI | CODE else "you"


def fingerprint(event: AuditEvent, before: str) -> str:
    when = event.created_at
    if when.tzinfo:
        when = when.astimezone(UTC).replace(tzinfo=None)
    parts = [before, event.workspace_id, event.document_id, event.action, event.detail]
    text = json.dumps([*parts, when.isoformat()], sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()


def add(db: Session, event: AuditEvent) -> None:
    newest = select(AuditEvent).where(AuditEvent.workspace_id == event.workspace_id)
    last = db.scalar(newest.order_by(AuditEvent.id.desc()).limit(1))
    event.created_at = datetime.now(UTC)
    event.detail = json.loads(json.dumps(event.detail))  # exactly as it will be read back
    event.after_id = last.id if last else None
    event.seal = fingerprint(event, (last and last.seal) or "")
    db.add(event)
    db.flush()


def history(db: Session, workspace: str) -> list[AuditEvent]:
    """Oldest first."""
    mine = select(AuditEvent).where(AuditEvent.workspace_id == workspace)
    return list(db.scalars(mine.order_by(AuditEvent.id)))


def broken(events: list[AuditEvent]) -> list[int]:
    """Entries that do not match their seal. Entries from before sealing are left out."""
    seals = {event.id: event.seal or "" for event in events}
    bad, sealing = [], False
    for event in events:
        if event.seal is None:
            if sealing:  # once it has started, sealing never stops
                bad.append(event.id)
            continue
        sealing = True
        gone = event.after_id is not None and event.after_id not in seals
        if gone or event.seal != fingerprint(event, seals.get(event.after_id, "")):
            bad.append(event.id)
    return bad


def _safe(value) -> str:
    """A spreadsheet must show a cell that starts like a formula, not run it."""
    text = "" if value is None else str(value)
    return f"'{text}" if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def as_csv(events: list[AuditEvent]) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Time (UTC)", "Who", "Step", "Company", "File", "Details", "Seal"])
    for event in events:
        rest = {k: v for k, v in event.detail.items() if k not in ("counterparty", "filename")}
        details = "; ".join(f"{key}: {value}" for key, value in rest.items() if value is not None)
        row = [
            event.created_at.strftime("%Y-%m-%d %H:%M:%S"),
            {"you": "You", "ai": "AI", "code": "Code"}[who(event)],
            event.action.replace("_", " "),
            event.detail.get("counterparty"),
            event.detail.get("filename"),
            details,
            event.seal,
        ]
        writer.writerow([_safe(cell) for cell in row])
    return "\ufeff" + out.getvalue()  # the mark makes Excel read ₹ correctly
