"""Settings read from the environment. Secrets never have defaults."""

import os
from dataclasses import dataclass


def _database_url() -> str:
    url = os.getenv("DATABASE_URL", "sqlite:///./clausechain.db")
    # Hosted Postgres providers hand out postgres:// URLs; SQLAlchemy needs the driver named.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix) :]
    return url


@dataclass(frozen=True)
class Settings:
    database_url: str = _database_url()
    max_upload_bytes: int = int(os.getenv("MAX_UPLOAD_MB", "10")) * 1024 * 1024
    max_pages: int = int(os.getenv("MAX_PAGES", "80"))
    max_documents: int = int(os.getenv("MAX_DOCUMENTS", "30"))


settings = Settings()
