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


class AuditOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    document_id: str | None
    action: str
    detail: dict
    created_at: datetime
