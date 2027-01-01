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
    file: str  # start of the file's fingerprint. It changes when a new version is accepted.
    sample_version: bool  # a made-up new version exists for this sample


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


class Proof(BaseModel):
    """One sentence of a contract, and where it is."""

    quote: str
    label: str  # Clause 4.1, or Page 2
    page: int
    start: int
    end: int
    boxes: list[list[float]]


class Gist(BaseModel):
    text: str
    written_by: Literal["ai", "code"]
    sources: list[Proof]


class DocumentDetail(DocumentOut):
    gist: Gist | None
    pages: list[PageOut]
    terms: list[TermOut]
    obligations: list[ObligationOut]
    not_found: list[str]


class VersionChange(BaseModel):
    """One difference between the contract you have and the version they sent back."""

    id: int
    kind: Literal["changed", "added", "removed"]
    clause: str
    title: str
    means: str | None = None  # in the AI's words, for wording without a value
    term: str | None = None
    before: str | None = None
    after: str | None = None
    better: bool | None = None  # for you. Empty when neither side is clearly better.
    asked: bool | None = None  # empty when you have not asked this company for anything
    wanted: str | None = None
    old_text: str | None
    new_text: str | None
    page: int | None
    start: int | None
    end: int | None
    boxes: list[list[float]]


class VersionMissing(BaseModel):
    """Something you asked for that the new version does not have."""

    title: str
    wanted: str
    still: str


class VersionOut(BaseModel):
    filename: str
    kind: Literal["pdf", "docx"]
    file: str
    pages: list[PageOut]
    changes: list[VersionChange]
    repeated: int  # other sentences where the same new values appear again
    missing: list[VersionMissing]
    gaps_before: int | None
    gaps_after: int | None
    to_check: int


class Question(BaseModel):
    question: str = Field(min_length=3, max_length=300)


class AnswerSource(Proof):
    document_id: str
    company: str
    row: str | None  # the fact on the contract page that this sentence proves


class AnswerOut(BaseModel):
    answer: str
    status: Literal["proven", "unproven", "none", "advice"]
    sources: list[AnswerSource]
    not_searched: list[str]


class TimelineEvent(BaseModel):
    document_id: str
    kind: Literal["start", "notice", "end", "renewal", "claim"]
    date: date
    title: str
    why: str
    term: str  # key of the term that proves this date
    quote: str
    page: int | None
    choice: Literal["renew", "notice_sent"] | None = None
    alert: bool = False
    claim_id: str | None = None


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
    waiting: int  # ready, and waiting for a yes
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


class Approval(BaseModel):
    """Something that is ready and waits for the user's yes."""

    kind: Literal["wording", "email", "version", "claim"]
    title: str
    company: str
    ask: str
    button: str
    link: str


class OutageIn(BaseModel):
    start: datetime
    end: datetime


class NoticeIn(BaseModel):
    text: str = Field(min_length=10, max_length=8000)


class NoticeOut(BaseModel):
    start: datetime | None
    end: datetime | None
    quote: str | None
    problem: str | None


class ClaimPromise(BaseModel):
    """A promise to a customer in the same month."""

    document_id: str
    company: str
    broken: bool
    allowed_minutes: float
    owed: str | None


class ClaimSource(Proof):
    term: str


class OutageSpan(OutageIn):
    text: str


class ClaimOut(BaseModel):
    id: str
    vendor_id: str
    company: str
    month: str
    outages: list[OutageSpan]
    status: Literal["owed", "kept", "late", "unclear"]
    minutes: float
    down: str
    allowed_minutes: float | None
    allowed: str | None
    uptime: str
    promised: str | None
    amount: str | None
    last_day: date | None
    days_left: int | None
    customers: list[ClaimPromise]
    sources: list[ClaimSource]
    state: Literal["draft", "approved", "sent", "paid", "refused"]
    subject: str
    body: str | None


class ClaimChange(BaseModel):
    body: str | None = Field(None, max_length=8000)
    state: Literal["draft", "approved", "sent", "paid", "refused"] | None = None


class AuditOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    who: Literal["you", "ai", "code"]
    document_id: str | None
    action: str
    detail: dict
    created_at: datetime


class AuditLog(BaseModel):
    events: list[AuditOut]
    sealed: int  # how many entries carry a seal
    broken: list[int]  # entries that were changed after they were written
