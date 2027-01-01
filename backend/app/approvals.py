"""Everything that is ready and waits for the user's yes, in one list."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import claims, redraft
from .models import Document, SignCheck, Version
from .schemas import Approval


def waiting(db: Session, workspace: str) -> list[Approval]:
    found = []
    newest: dict[str, SignCheck] = {}
    mine = select(SignCheck).where(SignCheck.workspace_id == workspace, SignCheck.status == "done")
    for check in db.scalars(mine.order_by(SignCheck.created_at)):
        newest[check.document_id] = check
    for check in newest.values():
        listing = redraft.listing(db, check)
        customer = db.get(Document, check.document_id)
        link = f"#/sign/{check.document_id}"
        if count := sum(fix.state == "draft" for fix in listing.fixes):
            found.append(
                Approval(
                    kind="wording",
                    title=f"{count} new {'clause' if count == 1 else 'clauses'}",
                    company=customer.counterparty,
                    ask="Is this the wording you want to ask for?",
                    button="Read and approve",
                    link=link,
                )
            )
        found += [
            Approval(
                kind="email",
                title="Email ready to send",
                company=letter.company,
                ask="You approved the wording. Only you can send it.",
                button="Open the email",
                link=link,
            )
            for letter in listing.letters
        ]
    versions = select(Document).join(Version).where(Document.workspace_id == workspace)
    for document in db.scalars(versions.order_by(Version.created_at)):
        found.append(
            Approval(
                kind="version",
                title="A new version came back",
                company=document.counterparty,
                ask="Use it, or keep the contract you have?",
                button="See what changed",
                link=f"#/contracts/{document.id}/changes",
            )
        )
    for claim in claims.mine(db, workspace):
        item = claims.show_claim(db, claim) if claim.state in ("draft", "approved") else None
        if item and item.status == "owed":
            draft = claim.state == "draft"
            found.append(
                Approval(
                    kind="claim",
                    title=f"{item.amount} to claim back",
                    company=item.company,
                    ask="Is this claim right?"
                    if draft
                    else "You approved this claim. Only you can send it.",
                    button="Read and approve" if draft else "Open the email",
                    link=f"#/claim/{claim.vendor_id}/{claim.id}",
                )
            )
    return found
