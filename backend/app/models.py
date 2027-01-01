"""Tables. Every row belongs to a workspace, a random id held by one browser."""

import uuid
from datetime import UTC, date, datetime

from sqlalchemy import JSON, Date, DateTime, ForeignKey, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def new_id() -> str:
    return str(uuid.uuid4())


def now() -> datetime:
    return datetime.now(UTC)


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (UniqueConstraint("workspace_id", "sha256"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    workspace_id: Mapped[str] = mapped_column(String(36), index=True)
    filename: Mapped[str] = mapped_column(String(200))
    counterparty: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(10))  # vendor | customer
    kind: Mapped[str] = mapped_column(String(4))  # pdf | docx
    is_sample: Mapped[bool] = mapped_column(default=False)
    sha256: Mapped[str] = mapped_column(String(64))
    # Kept in the database because free hosts wipe their local disk on restart.
    content: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    read_by: Mapped[str | None] = mapped_column(String(10))  # gemini | groq | basic
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # One sentence on what the contract is about, and the clauses it was written from.
    gist: Mapped[str | None] = mapped_column(Text)
    gist_sources: Mapped[list | None] = mapped_column(JSON)

    pages: Mapped[list["Page"]] = relationship(cascade="all, delete-orphan", order_by="Page.number")
    terms: Mapped[list["Term"]] = relationship(cascade="all, delete-orphan", order_by="Term.id")
    renewal_choices: Mapped[list["RenewalChoice"]] = relationship(cascade="all, delete-orphan")
    obligations: Mapped[list["Obligation"]] = relationship(
        cascade="all, delete-orphan", order_by="Obligation.id"
    )
    version: Mapped["Version | None"] = relationship(cascade="all, delete-orphan", lazy="select")


class Version(Base):
    """A newer version of a contract, kept beside it until the user accepts or drops it."""

    __tablename__ = "versions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    document_id: Mapped[str] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), unique=True
    )
    filename: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(4))
    sha256: Mapped[str] = mapped_column(String(64))
    content: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    pages: Mapped[list] = mapped_column(JSON)
    reader: Mapped[str] = mapped_column(String(10))
    answer: Mapped[dict] = mapped_column(JSON)
    meanings: Mapped[dict] = mapped_column(JSON, default=dict)  # what the AI says a change means
    boxes: Mapped[dict] = mapped_column(JSON, default=dict)  # areas to highlight, by position
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Page(Base):
    __tablename__ = "pages"
    __table_args__ = (UniqueConstraint("document_id", "number"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"))
    number: Mapped[int]
    text: Mapped[str] = mapped_column(Text)


class Source:
    """The words in the contract that prove something, and where they are."""

    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[str] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), index=True
    )
    quote: Mapped[str] = mapped_column(Text)
    # Page number, position in the page text, and areas to highlight.
    page: Mapped[int | None]
    start: Mapped[int | None]
    end: Mapped[int | None]
    boxes: Mapped[list] = mapped_column(JSON, default=list)
    review_reason: Mapped[str | None] = mapped_column(Text)  # empty when the quote proves it
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # by a person


class Term(Source, Base):
    """One value found in a contract."""

    __tablename__ = "terms"

    key: Mapped[str] = mapped_column(String(40))
    text: Mapped[str | None] = mapped_column(Text)
    number: Mapped[float | None]
    date_value: Mapped[date | None]
    currency: Mapped[str | None] = mapped_column(String(10))


class Obligation(Source, Base):
    """Something a party has to do."""

    __tablename__ = "obligations"

    side: Mapped[str] = mapped_column(String(10))  # supplier | buyer | both
    summary: Mapped[str] = mapped_column(Text)


class RenewalChoice(Base):
    """What the user decided about one renewal, so its alert stops."""

    __tablename__ = "renewal_choices"
    __table_args__ = (UniqueConstraint("document_id", "deadline"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"))
    deadline: Mapped[date]
    choice: Mapped[str] = mapped_column(String(12))  # renew | notice_sent


class SupportLink(Base):
    """The user says that a customer's service depends on a vendor."""

    __tablename__ = "support_links"
    __table_args__ = (UniqueConstraint("customer_id", "vendor_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    customer_id: Mapped[str] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), index=True
    )
    vendor_id: Mapped[str] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), index=True
    )


class SignCheck(Base):
    """One run of "Can I safely sign this?" for a customer contract."""

    __tablename__ = "sign_checks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    workspace_id: Mapped[str] = mapped_column(String(36), index=True)
    document_id: Mapped[str] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), index=True
    )
    status: Mapped[str] = mapped_column(String(10))  # choosing | running | done
    used_ai: Mapped[bool] = mapped_column(default=False)
    vendors: Mapped[list] = mapped_column(JSON, default=list)  # choices, with the AI's reasons
    steps: Mapped[list] = mapped_column(JSON, default=list)
    findings: Mapped[list] = mapped_column(JSON, default=list)
    summary: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class Fix(Base):
    """New wording that would close one gap, and how far it has got."""

    __tablename__ = "fixes"
    __table_args__ = (UniqueConstraint("customer_id", "vendor_id", "topic"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    customer_id: Mapped[str] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), index=True
    )
    vendor_id: Mapped[str] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), index=True
    )
    topic: Mapped[str] = mapped_column(String(12))  # a key of compare.CHECKS
    side: Mapped[str] = mapped_column(String(10))  # customer | vendor: whose contract changes
    old_quote: Mapped[str] = mapped_column(Text)
    target: Mapped[float]
    clause: Mapped[str] = mapped_column(Text)
    reason: Mapped[str] = mapped_column(Text)  # told to the other company
    why: Mapped[str | None] = mapped_column(Text)  # told to the user
    written_by: Mapped[str] = mapped_column(String(10))  # ai | template | person
    tries: Mapped[int]
    state: Mapped[str] = mapped_column(String(10))  # draft | approved | sent | agreed
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class SavedReading(Base):
    """An AI answer kept by file fingerprint, so the same file is never paid for twice."""

    __tablename__ = "saved_readings"

    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    reader: Mapped[str] = mapped_column(String(10))
    answer: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Claim(Base):
    """What one vendor owes for its outages in one calendar month."""

    __tablename__ = "claims"
    __table_args__ = (UniqueConstraint("vendor_id", "month"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    vendor_id: Mapped[str] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"))
    month: Mapped[date] = mapped_column(Date)  # its first day
    outages: Mapped[list] = mapped_column(JSON, default=list)  # start and end, in India time
    body: Mapped[str | None] = mapped_column(Text)
    facts: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))  # as approved
    state: Mapped[str] = mapped_column(String(10), default="draft")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AuditEvent(Base):
    """Append-only history. Document details are copied in so they outlive a deletion."""

    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    workspace_id: Mapped[str] = mapped_column(String(36), index=True)
    document_id: Mapped[str | None] = mapped_column(String(36))
    action: Mapped[str] = mapped_column(String(40))
    detail: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    after_id: Mapped[int | None] = mapped_column()  # the entry this one is sealed to
    seal: Mapped[str | None] = mapped_column(String(64))
