"""Settings read from the environment. Secrets never have defaults."""

import os
from dataclasses import dataclass, field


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
    gemini_api_key: str = field(default=os.getenv("GEMINI_API_KEY", ""), repr=False)
    # Tried in order. In tests on the samples these were the fast and accurate ones.
    gemini_models: tuple[str, ...] = tuple(
        os.getenv("GEMINI_MODELS", "gemini-3.1-flash-lite,gemini-3.5-flash-lite").split(",")
    )
    groq_api_key: str = field(default=os.getenv("GROQ_API_KEY", ""), repr=False)
    groq_model: str = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    ai_timeout: float = float(os.getenv("AI_TIMEOUT_SECONDS", "25"))
    ai_retry_wait: float = 2.0
    keep_replies: bool = os.getenv("KEEP_AI_REPLIES", "yes") == "yes"


settings = Settings()
