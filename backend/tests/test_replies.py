"""The same request is answered once, so a free AI plan lasts longer."""

from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest
from app import replies
from app.config import settings
from app.db import Base, make_engine
from app.models import SavedReading
from sqlalchemy.orm import sessionmaker


@pytest.fixture
def store(monkeypatch):
    engine = make_engine("sqlite://")
    Base.metadata.create_all(engine)
    session = sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(replies, "SessionLocal", session)
    monkeypatch.setattr(replies, "settings", replace(settings, keep_replies=True))
    return session


def test_the_same_request_is_sent_once(store):
    calls = []

    def make():
        calls.append(1)
        return {"n": len(calls)}

    assert replies.remembered(["a", {"x": 1}], make) == {"n": 1}
    assert replies.remembered(["a", {"x": 1}], make) == {"n": 1}
    assert replies.remembered(["a", {"x": 2}], make) == {"n": 2}


def test_an_old_reply_is_replaced(store):
    replies.remembered(["a"], lambda: {"n": 1})
    with store() as db:
        db.query(SavedReading).update({"created_at": datetime.now(UTC) - timedelta(days=8)})
        db.commit()
    assert replies.remembered(["a"], lambda: {"n": 2}) == {"n": 2}


def test_a_failure_is_not_saved(store):
    def fail():
        raise RuntimeError

    with pytest.raises(RuntimeError):
        replies.remembered(["a"], fail)
    assert replies.remembered(["a"], lambda: {"n": 1}) == {"n": 1}


def test_a_broken_database_does_not_stop_the_ai(store, monkeypatch):
    monkeypatch.setattr(replies, "SessionLocal", sessionmaker(make_engine("sqlite://")))
    assert replies.remembered(["a"], lambda: {"n": 1}) == {"n": 1}
