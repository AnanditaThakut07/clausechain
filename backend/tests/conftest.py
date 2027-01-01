import uuid
from dataclasses import replace

import pytest
from app import ai
from app.config import settings
from app.db import Base, get_db, make_engine
from app.main import app
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker


@pytest.fixture
def client():
    engine = make_engine("sqlite://")
    Base.metadata.create_all(engine)
    session = sessionmaker(engine, expire_on_commit=False)

    def override():
        with session() as db:
            yield db

    app.dependency_overrides[get_db] = override
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def base():
    return f"/api/workspaces/{uuid.uuid4()}"


@pytest.fixture(autouse=True)
def no_ai(monkeypatch):
    """Tests never call a real AI service, whatever keys the machine has, or reuse a reply."""
    monkeypatch.setattr("app.replies.settings", replace(settings, keep_replies=False))
    monkeypatch.setattr(ai, "settings", replace(settings, gemini_api_key="", groq_api_key=""))


@pytest.fixture
def only_what_the_ai_says(monkeypatch):
    """Fake replies name one or two terms, so the search for skipped terms is turned off."""
    monkeypatch.setattr("app.reading.second_look", lambda terms, pages: [])
