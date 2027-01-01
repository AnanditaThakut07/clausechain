from datetime import date

import pytest
from app.models import Document, Term
from app.timeline import add_months, events_for

TODAY = date(2027, 1, 1)


def contract(*terms, **notes):
    return Document(
        id="d1",
        counterparty="Orbit",
        terms=[
            Term(
                key=key,
                quote=quote,
                page=1,
                review_reason=notes.get(key),
                number=value if isinstance(value, int) else None,
                date_value=value if isinstance(value, date) else None,
            )
            for key, value, quote in terms
        ],
    )


def dates(document, today=TODAY):
    return {event.kind: event.date for event in events_for(document, today)}


NOTICE_BEFORE_RENEWAL = ("renewal_notice_days", 60, "at least 60 days before the renewal date")


def test_notice_counted_from_the_renewal_date():
    document = contract(
        ("expiry_date", date(2027, 3, 9), "ends on 9 March 2027"),
        ("renewal_date", date(2027, 3, 10), "On 10 March 2027 this Agreement renews"),
        NOTICE_BEFORE_RENEWAL,
    )
    assert dates(document) == {"notice": date(2027, 1, 9), "renewal": date(2027, 3, 10)}


def test_notice_counted_from_the_expiry_date():
    document = contract(
        ("expiry_date", date(2027, 6, 30), "expires on 30 June 2027"),
        ("renewal_months", 12, "renews automatically for 12 months"),
        ("renewal_notice_days", 90, "at least 90 days before the expiry date"),
    )
    assert dates(document) == {"notice": date(2027, 4, 1), "renewal": date(2027, 7, 1)}


def test_contract_that_already_renewed_moves_to_its_current_term():
    document = contract(
        ("expiry_date", date(2025, 3, 9), "ends on 9 March 2025"),
        ("renewal_date", date(2025, 3, 10), "On 10 March 2025 this Agreement renews"),
        ("renewal_months", 12, "renews for 12 months"),
        NOTICE_BEFORE_RENEWAL,
    )
    assert dates(document) == {"notice": date(2027, 1, 9), "renewal": date(2027, 3, 10)}
    assert "assumes it renewed" in events_for(document, TODAY)[0].why


def test_end_worked_out_from_start_and_length():
    document = contract(
        ("effective_date", date(2026, 2, 1), "takes effect on 1 February 2026"),
        ("term_months", 24, "a term of 24 months"),
    )
    assert dates(document) == {"start": date(2026, 2, 1), "end": date(2028, 1, 31)}


def test_contract_without_renewal_just_ends():
    document = contract(("expiry_date", date(2028, 1, 31), "expires on 31 January 2028"))
    assert dates(document) == {"end": date(2028, 1, 31)}


def test_unproven_term_never_sets_a_deadline():
    document = contract(
        ("expiry_date", date(2028, 1, 31), "expires soon"), expiry_date="Check this"
    )
    assert dates(document) == {}


@pytest.mark.parametrize(
    ("day", "months", "result"),
    [
        (date(2027, 1, 31), 1, date(2027, 2, 28)),
        (date(2027, 12, 1), 1, date(2028, 1, 1)),
        (date(2024, 2, 29), 12, date(2025, 2, 28)),
    ],
)
def test_add_months(day, months, result):
    assert add_months(day, months) == result


def test_timeline_of_the_samples(client, base):
    for item in client.post(base + "/samples").json():
        client.post(f"{base}/documents/{item['id']}/read")
    body = client.get(base + "/timeline").json()
    found = {event["title"]: event["date"] for event in body["events"]}
    assert found["Last day to stop Orbit Helpdesk renewing"] == "2027-01-09"
    assert found["Last day to stop Nimbus Hosting renewing"] == "2027-04-01"
    assert found["Meridian Retail ends"] == "2028-01-31"
    assert [e["date"] for e in body["events"]] == sorted(e["date"] for e in body["events"])
    assert client.get(base[:-4] + "0000/timeline").json()["events"] == []
