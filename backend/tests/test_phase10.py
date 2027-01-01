"""Outage claims, approvals and the sealed audit log."""

import json
from datetime import date, datetime

import pytest
from app import ai, claims
from app.db import get_db
from app.main import app
from app.models import AuditEvent
from sqlalchemy import select

NOTICE = (
    "Incident report. On 9 December 2026 our Mumbai region was down from 14:10 to 19:35 IST "
    "because of a power failure."
)


class Clock(datetime):
    @classmethod
    def now(cls, tz=None):
        return datetime(2027, 1, 2, 9, 0, tzinfo=tz)


@pytest.fixture(autouse=True)
def second_of_january(monkeypatch):
    monkeypatch.setattr(claims, "datetime", Clock)
    for module in ("claims", "main", "questions"):
        monkeypatch.setattr(f"app.{module}.today_in_india", lambda: date(2027, 1, 2))


@pytest.fixture
def ids(client, base):
    found = {item["counterparty"]: item["id"] for item in client.post(base + "/samples").json()}
    for item in found.values():
        client.post(f"{base}/documents/{item}/read")
    nimbus = found["Nimbus Hosting"]
    links = [
        {"customer_id": found[name], "vendor_id": nimbus}
        for name in ("Meridian Retail", "Kavya Foods", "Lumen Clinics")
    ]
    client.put(base + "/map/links", json={"links": links})
    return found


def claim(client, base, vendor, start="2026-12-09T14:10", end="2026-12-09T19:35"):
    path = f"{base}/documents/{vendor}/claims"
    return client.post(path, json={"start": start, "end": end})


def change(client, base, item, **body):
    return client.patch(f"{base}/claims/{item['id']}", json=body)


# Claims


def test_an_outage_becomes_an_exact_claim(client, base, ids):
    response = claim(client, base, ids["Nimbus Hosting"])
    assert response.status_code == 201
    found = response.json()
    assert (found["status"], found["amount"]) == ("owed", "₹20,000")
    # December has 31 days: 44,640 minutes, of which 0.5% may be down.
    assert found["minutes"] == 325 and found["allowed_minutes"] == pytest.approx(223.2)
    assert (found["uptime"], found["promised"]) == ("99.27%", "99.5%")
    assert (found["last_day"], found["days_left"]) == ("2027-01-30", 28)
    for words in ("₹20,000", "5 hours 25 minutes", "14:10 to 19:35", "99.27%", "Clause 5.1"):
        assert words in found["body"]
    assert "Kitebase Software Private Limited" in found["body"]


def test_only_customers_with_a_running_contract_are_counted(client, base, ids):
    found = claim(client, base, ids["Nimbus Hosting"]).json()
    owed = {item["company"]: (item["broken"], item["owed"]) for item in found["customers"]}
    # Meridian Retail starts in February 2027, after this outage.
    assert owed == {"Kavya Foods": (True, "₹60,000"), "Lumen Clinics": (True, "₹40,000")}


def test_outages_in_one_month_add_up_but_never_twice(client, base, ids):
    nimbus = ids["Nimbus Hosting"]
    first = claim(client, base, nimbus, "2026-12-09T14:00", "2026-12-09T16:00").json()
    assert first["status"] == "kept" and first["amount"] is None and first["body"] is None
    assert change(client, base, first, state="approved").status_code == 422
    same = claim(client, base, nimbus, "2026-12-09T15:00", "2026-12-09T17:00").json()
    assert same["id"] == first["id"] and same["minutes"] == 180
    more = claim(client, base, nimbus, "2026-12-20T01:00", "2026-12-20T02:00").json()
    assert more["minutes"] == 240 and more["status"] == "owed"


def test_an_outage_over_new_year_counts_in_both_months(client, base, ids):
    shown = claim(
        client, base, ids["Nimbus Hosting"], "2026-12-31T18:00", "2027-01-01T01:00"
    ).json()
    assert shown["month"] == "December 2026" and shown["minutes"] == 360
    months = {item["month"]: item["minutes"] for item in client.get(base + "/claims").json()}
    assert months == {"December 2026": 360, "January 2027": 60}


def test_a_missed_deadline_is_said_plainly(client, base, ids):
    found = claim(
        client, base, ids["Nimbus Hosting"], "2026-11-03T10:00", "2026-11-03T18:00"
    ).json()
    assert found["status"] == "late" and found["last_day"] == "2026-12-30"


@pytest.mark.parametrize(
    "start, end",
    [
        ("2026-12-09T14:10", "2026-12-09T14:10"),
        ("2026-12-09T14:10", "2026-12-08T14:10"),
        ("2027-01-02T10:00", "2027-01-05T10:00"),  # not over yet
        ("2026-01-02T10:00", "2026-01-02T20:00"),  # before the contract
        ("2026-12-09T14:10Z", "2026-12-09T19:10Z"),
    ],
)
def test_impossible_times_are_refused(client, base, ids, start, end):
    assert claim(client, base, ids["Nimbus Hosting"], start, end).status_code == 422


def test_claims_need_a_vendor_who_promised_something(client, base, ids):
    assert claim(client, base, ids["Kavya Foods"]).status_code == 422
    assert claim(client, base, ids["Orbit Helpdesk"]).json()["status"] == "unclear"


def test_nothing_is_sent_without_approval(client, base, ids):
    item = claim(client, base, ids["Nimbus Hosting"]).json()
    assert change(client, base, item, state="sent").status_code == 422
    assert change(client, base, item, state="approved", body="Pay us ₹20,000.").json()["body"] == (
        "Pay us ₹20,000."
    )
    assert change(client, base, item, body="Something else").status_code == 422
    # An approved claim cannot grow without a new approval.
    assert "already approved" in claim(client, base, ids["Nimbus Hosting"]).json()["detail"]
    for state in ("sent", "paid"):
        assert change(client, base, item, state=state).json()["state"] == state


def test_claims_are_private_and_can_be_dropped(client, base, ids):
    item = claim(client, base, ids["Nimbus Hosting"]).json()
    other = "/api/workspaces/00000000-0000-4000-8000-000000000000"
    assert client.get(other + "/claims").json() == []
    assert client.delete(f"{other}/claims/{item['id']}").status_code == 404
    assert client.delete(f"{base}/claims/{item['id']}").status_code == 204
    assert client.get(base + "/claims").json() == []
    claim(client, base, ids["Nimbus Hosting"])
    assert client.delete(f"{base}/documents/{ids['Nimbus Hosting']}").status_code == 204
    assert client.get(base + "/claims").json() == []


def test_the_claim_deadline_joins_the_other_deadlines(client, base, ids):
    item = claim(client, base, ids["Nimbus Hosting"]).json()

    def coming():
        events = client.get(base + "/timeline").json()["events"]
        return [event for event in events if event["kind"] == "claim"]

    [event] = coming()
    assert event["date"] == "2027-01-30" and event["alert"] and "₹20,000" in event["title"]
    assert "Last day to claim" in client.get(base + "/timeline.ics").text
    for state in ("approved", "sent"):
        change(client, base, item, state=state)
    assert coming() == []


# Reading the vendor's message


def reply(**changes):
    return {
        "found": True,
        "start_date": "2026-12-09",
        "start_time": "14:10",
        "end_date": "2026-12-09",
        "end_time": "19:35",
        "zone": "IST",
        "quote": "On 9 December 2026 our Mumbai region was down from 14:10 to 19:35 IST",
        **changes,
    }


def read(client, base, ids, text=NOTICE):
    path = f"{base}/documents/{ids['Nimbus Hosting']}/notice"
    return client.post(path, json={"text": text})


def test_the_ai_finds_the_times(client, base, ids, monkeypatch):
    monkeypatch.setattr(ai, "ask", lambda *_: reply())
    found = read(client, base, ids).json()
    assert (found["start"], found["end"]) == ("2026-12-09T14:10:00", "2026-12-09T19:35:00")
    assert found["quote"] and found["problem"] is None


@pytest.mark.parametrize(
    "wrong",
    [
        {"end_time": "20:35"},
        {"end_date": "2026-12-10"},
        {"zone": "other"},
        {"found": False},
        {"end_time": "later"},
    ],
)
def test_times_that_are_not_in_the_message_are_dropped(client, base, ids, monkeypatch, wrong):
    monkeypatch.setattr(ai, "ask", lambda *_: reply(**wrong))
    found = read(client, base, ids).json()
    assert found["start"] is None and found["end"] is None and found["problem"]


def test_utc_times_become_india_time(client, base, ids, monkeypatch):
    monkeypatch.setattr(ai, "ask", lambda *_: reply(zone="UTC"))
    found = read(client, base, ids, NOTICE.replace("IST", "UTC")).json()
    assert (found["start"], found["end"]) == ("2026-12-09T19:40:00", "2026-12-10T01:05:00")


def test_without_ai_the_user_types_the_times(client, base, ids):
    assert read(client, base, ids).status_code == 503


def test_times_of_day_are_recognised():
    assert claims.times_in("2:10 PM to 7.35 pm, 12 am, 09:05, v1.2.14:99") == {
        "14:10",
        "19:35",
        "00:00",
        "09:05",
    }


# Approvals


def test_everything_that_needs_a_yes_is_in_one_list(client, base, ids):
    def kinds():
        found = client.get(base + "/approvals").json()
        assert client.get(base + "/summary").json()["waiting"] == len(found)
        return [(item["kind"], item["company"]) for item in found]

    assert kinds() == []
    item = claim(client, base, ids["Nimbus Hosting"]).json()
    check = client.post(f"{base}/documents/{ids['Kavya Foods']}/check").json()
    path = f"{base}/checks/{check['id']}"
    client.post(path + "/run", json={"vendor_ids": [ids["Nimbus Hosting"]]})
    fixes = client.post(path + "/fixes").json()["fixes"]
    client.post(f"{base}/documents/{ids['Meridian Retail']}/version/sample")
    assert kinds() == [
        ("wording", "Kavya Foods"),
        ("version", "Meridian Retail"),
        ("claim", "Nimbus Hosting"),
    ]
    for fix in fixes:
        client.patch(f"{path}/fixes/{fix['id']}", json={"state": "approved"})
    client.delete(f"{base}/documents/{ids['Meridian Retail']}/version")
    for state in ("approved", "sent"):
        change(client, base, item, state=state)
    assert {kind for kind, _ in kinds()} == {"email"}


# The audit log


@pytest.fixture
def db(client):
    yield from app.dependency_overrides[get_db]()


def log(client, base):
    return client.get(base + "/audit").json()


def test_the_log_says_who_did_what(client, base, ids):
    item = claim(client, base, ids["Nimbus Hosting"]).json()
    change(client, base, item, state="approved")
    found = log(client, base)
    who = {event["action"]: event["who"] for event in found["events"]}
    assert who["claim_worked_out"] == "code" and who["claim_changed"] == "you"
    assert who["contract_read"] == "code"  # the basic reader is not AI
    assert found["sealed"] == len(found["events"]) and found["broken"] == []


def test_a_changed_entry_breaks_the_seal(client, base, ids, db):
    events = db.scalars(select(AuditEvent).order_by(AuditEvent.id)).all()
    events[3].detail = {**events[3].detail, "counterparty": "Somebody Else"}
    db.commit()
    assert log(client, base)["broken"] == [events[3].id]


@pytest.mark.parametrize("position", [0, 3])
def test_a_removed_entry_breaks_the_seal(client, base, ids, db, position):
    events = db.scalars(select(AuditEvent).order_by(AuditEvent.id)).all()
    db.delete(events[position])
    db.commit()
    assert log(client, base)["broken"] == [events[position + 1].id]


def test_entries_from_before_sealing_are_not_called_broken(client, base, ids, db):
    for event in db.scalars(select(AuditEvent)):
        event.seal = event.after_id = None
    db.commit()
    claim(client, base, ids["Nimbus Hosting"])
    found = log(client, base)
    assert found["sealed"] == 1 and found["broken"] == []


def test_the_log_can_be_downloaded_safely(client, base):
    data = {"role": "vendor", "counterparty": "=HYPERLINK(1)"}
    from app.documents import SAMPLES

    content = (SAMPLES / "nimbus-hosting-agreement.pdf").read_bytes()
    client.post(base + "/documents", data=data, files={"file": ("a.pdf", content)})
    text = client.get(base + "/audit.csv").text
    assert "'=HYPERLINK(1)" in text and "contract added" in text
    assert json.dumps(text).count("\\r\\n") == 2
