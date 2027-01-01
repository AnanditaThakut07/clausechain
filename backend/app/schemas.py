"""Shapes returned by the API."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Role = Literal["vendor", "customer"]


class PageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    number: int
    text: str


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    filename: str
    counterparty: str
    role: Role
    kind: Literal["pdf", "docx"]
    is_sample: bool
    page_count: int
    created_at: datetime
    read_by: Literal["gemini", "groq", "basic"] | None


class SourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    quote: str
    page: int | None
    start: int | None
    end: int | None
    boxes: list[list[float]]
    review_reason: str | None
    checked_at: datetime | None


class TermOut(SourceOut):
    key: str
    label: str
    value: str


class ObligationOut(SourceOut):
    who: Literal["us", "them", "both"]
    summary: str


class DocumentDetail(DocumentOut):
    pages: list[PageOut]
    terms: list[TermOut]
    obligations: list[ObligationOut]
    not_found: list[str]


class TimelineEvent(BaseModel):
    document_id: str
    kind: Literal["start", "notice", "end", "renewal"]
    date: date
    title: str
    why: str
    term: str  # key of the term that proves this date
    quote: str
    page: int | None
    choice: Literal["renew", "notice_sent"] | None = None
    alert: bool = False


class TimelineOut(BaseModel):
    today: date
    events: list[TimelineEvent]


class ReviewItem(BaseModel):
    """A term or obligation that a person must check."""

    document_id: str
    counterparty: str
    type: Literal["term", "obligation"]
    id: int
    kind: Literal["text", "date", "number", "money"]
    unit: str
    label: str
    value: str | None
    quote: str
    quote_found: bool
    reason: str


class Decision(BaseModel):
    action: Literal["confirm", "correct", "remove"]
    value: str | None = Field(default=None, max_length=300)


class ChoiceIn(BaseModel):
    deadline: date
    choice: Literal["renew", "notice_sent"] | None


class Summary(BaseModel):
    to_check: int
    alerts: int
    recorded: int  # entries in the audit log
    contracts: int
    unread: int
    unlinked: int  # customers with no vendor on the map
    # How far the user has got with each step of the guide.
    read: bool
    checked: bool
    fixed: bool
    decided: bool


class Side(BaseModel):
    """One side of a comparison: what a contract says, and where."""

    document_id: str
    company: str
    value: str | None
    term: str
    quote: str | None
    page: int | None


class Finding(BaseModel):
    check: Literal["uptime", "breach", "payment", "exit", "liability"]
    title: str
    status: Literal["gap", "holds", "unknown"]
    yours: Side
    theirs: Side
    impact: str
    amount: str | None = None
    amount_label: str | None = None
    fix: str | None = None


class VendorChoice(BaseModel):
    id: str
    name: str
    suggested: bool
    reason: str | None
    chosen: bool = False


class Step(BaseModel):
    text: str
    kind: Literal["ai", "code", "person"]


class SignCheckOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    document_id: str
    status: Literal["choosing", "running", "done"]
    used_ai: bool
    vendors: list[VendorChoice]
    steps: list[Step]
    findings: list[Finding]
    summary: str | None
    outdated: bool = False


class VendorsIn(BaseModel):
    vendor_ids: list[str] = Field(min_length=1, max_length=5)


class FixOut(BaseModel):
    id: int
    check: str
    vendor_id: str
    side: Literal["customer", "vendor"]
    company: str
    old_value: str
    new_value: str
    old_quote: str
    clause: str
    reason: str
    why: str | None
    written_by: Literal["ai", "template", "person"]
    tries: int
    state: Literal["draft", "approved", "sent", "agreed"]
    proof: list[str]


class Letter(BaseModel):
    """One email to one company, with every approved change for it."""

    document_id: str
    company: str
    side: Literal["customer", "vendor"]
    subject: str
    body: str
    changes: int


class FixesOut(BaseModel):
    fixes: list[FixOut]
    letters: list[Letter]


class FixWanted(BaseModel):
    check: Literal["uptime", "breach", "payment", "exit", "liability"]
    vendor_id: str
    side: Literal["customer", "vendor"]


class FixChange(BaseModel):
    clause: str | None = Field(default=None, min_length=1, max_length=2000)
    state: Literal["draft", "approved", "agreed", "sent"] | None = None


class MapNode(BaseModel):
    id: str
    name: str
    role: Literal["vendor", "customer"]
    read: bool
    uptime: str | None
    credit: str | None
    limit_minutes: float | None


class MapLink(BaseModel):
    customer_id: str
    vendor_id: str
    gaps: list[str]
    unknown: int


class OutageStep(BaseModel):
    """The result once an outage has lasted longer than `after_minutes`."""

    after_minutes: float
    broken: list[str]
    owed: str
    claimable: str
    amount_missing: list[str]


class VendorOutage(BaseModel):
    vendor_id: str
    promise_minutes: float | None
    promise_text: str | None
    max_minutes: int
    steps: list[OutageStep]


class MapOut(BaseModel):
    nodes: list[MapNode]
    links: list[MapLink]
    outages: list[VendorOutage]


class SuggestedLink(BaseModel):
    customer_id: str
    vendor_id: str
    reason: str


class LinkIn(BaseModel):
    customer_id: str
    vendor_id: str


class LinksIn(BaseModel):
    links: list[LinkIn] = Field(max_length=400)


class AuditOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    document_id: str | None
    action: str
    detail: dict
    created_at: datetime
