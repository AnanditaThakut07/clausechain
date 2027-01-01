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


class DocumentDetail(DocumentOut):
    pages: list[PageOut]


class AuditOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    document_id: str | None
    action: str
    detail: dict
    created_at: datetime
