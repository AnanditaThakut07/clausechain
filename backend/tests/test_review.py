import re
from datetime import date

import pytest
from app import main
from app.db import Base, make_engine, prepare
from sqlalchemy import inspect, text

from .test_reading import GOOD, nimbus, read, services  # noqa: F401

pytestmark = pytest.mark.usefixtures("only_what_the_ai_says")

WRONG = GOOD | {"number": 99.9}


@pytest.fixture
def queued(client, base, nimbus, services):  # noqa: F811
    """One uptime term whose number does not match its quote."""
    services.gemini = [WRONG]
    read(client, base, nimbus)
    [item] = client.get(base + "/review").json()
    return item


def send(client, base, item, **decision):
    url = f"{base}/documents/{item['document_id']}/review/{item['type']}/{item['id']}"
    return client.post(url, json=decision)


def term(client, base, item):
    terms = client.get(f"{base}/documents/{item['document_id']}").json()["terms"]
    return terms[0] if terms else None


def test_queue_says_what_to_check_and_why(client, base, queued):
    assert (queued["label"], queued["value"]) == ("Uptime promised", "99.9%")
    assert queued["quote_found"] and "does not appear" in queued["reason"]
    assert client.get(base + "/summary").json()["to_check"] == 1


def test_confirm(client, base, queued):
    assert send(client, base, queued, action="confirm").status_code == 204
    result = term(client, base, queued)
    assert result["review_reason"] is None and result["checked_at"]
    assert client.get(base + "/review").json() == []
    assert send(client, base, queued, action="confirm").status_code == 404


def test_correct_is_recorded(client, base, queued):
    assert send(client, base, queued, action="correct", value="99.5 %").status_code == 204
    assert term(client, base, queued)["value"] == "99.5%"
    detail = client.get(base + "/audit").json()["events"][0]["detail"]
    assert (detail["before"], detail["after"]) == ("99.9%", "99.5%")


@pytest.mark.parametrize("value", ["", "soon", "30 or 60", "-5", "250"])
def test_bad_corrections_are_refused(client, base, queued, value):
    assert send(client, base, queued, action="correct", value=value).status_code == 422
    assert term(client, base, queued)["value"] == "99.9%"


def test_remove(client, base, queued):
    assert send(client, base, queued, action="remove").status_code == 204
    assert term(client, base, queued) is None


def test_settling_one_value_settles_the_conflict(client, base, nimbus, services):  # noqa: F811
    other = GOOD | {"number": 10, "quote": "may claim a credit of 10% of that month’s charge"}
    services.gemini = [GOOD, other]
    read(client, base, nimbus)
    first = next(i for i in client.get(base + "/review").json() if i["value"] == "99.5%")
    send(client, base, first, action="confirm")
    assert client.get(base + "/review").json() == []
    assert term(client, base, first)["value"] == "99.5%"


def test_value_missing_must_be_entered(client, base, nimbus, services):  # noqa: F811
    services.gemini = [GOOD | {"number": None}]
    read(client, base, nimbus)
    [item] = client.get(base + "/review").json()
    assert item["value"] is None
    assert send(client, base, item, action="confirm").status_code == 422


def test_another_workspace_cannot_decide(client, base, queued):
    other = base[:-1] + ("0" if base[-1] != "0" else "1")
    assert send(client, other, queued, action="confirm").status_code == 404


@pytest.fixture
def orbit(client, base, monkeypatch):
    monkeypatch.setattr(main, "today_in_india", lambda: date(2027, 1, 1))
    items = client.post(base + "/samples").json()
    for item in items:
        read(client, base, item)
    return next(item for item in items if item["counterparty"] == "Orbit Helpdesk")


def test_renewal_alert_stops_once_decided(client, base, orbit):
    url = f"{base}/documents/{orbit['id']}/renewal"
    alerts = [e for e in client.get(base + "/timeline").json()["events"] if e["alert"]]
    assert [(e["kind"], e["date"]) for e in alerts] == [("notice", "2027-01-09")]
    assert client.put(url, json={"deadline": "2027-01-10", "choice": "renew"}).status_code == 422
    for choice, count in [("renew", 0), ("notice_sent", 0), (None, 1)]:
        body = {"deadline": "2027-01-09", "choice": choice}
        assert client.put(url, json=body).status_code == 204
        assert client.get(base + "/summary").json()["alerts"] == count


def test_calendar_file(client, base, orbit):
    response = client.get(base + "/timeline.ics")
    assert response.headers["content-type"].startswith("text/calendar")
    lines = response.text.split("\r\n")
    assert all(len(line.encode()) <= 75 for line in lines)
    joined = response.text.replace("\r\n ", "")
    event = next(e for e in joined.split("BEGIN:VEVENT") if "stop Orbit Helpdesk" in e)
    assert "DTSTART;VALUE=DATE:20270109" in event
    assert re.findall(r"TRIGGER:(\S+)", event) == ["-P29DT15H", "-P13DT15H", "-P6DT15H", "-P0DT15H"]
    assert "20260701" not in joined  # past dates are left out


def test_new_columns_are_added_to_an_existing_database():
    engine = make_engine("sqlite://")
    Base.metadata.create_all(engine)
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE terms DROP COLUMN checked_at"))
    prepare(engine)
    prepare(engine)
    assert "checked_at" in {c["name"] for c in inspect(engine).get_columns("terms")}
