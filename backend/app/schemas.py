"""Shapes returned by the API."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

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


class TermOut(BaseModel):
    id: int
    key: str
    label: str
    value: str
    quote: str
    page: int | None
    start: int | None
    end: int | None
    boxes: list[list[float]]
    review_reason: str | None


class DocumentDetail(DocumentOut):
    pages: list[PageOut]
    terms: list[TermOut]
    not_found: list[str]


class AuditOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    document_id: str | None
    action: str
    detail: dict
    created_at: datetime
