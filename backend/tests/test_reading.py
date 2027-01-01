import json
import re
from dataclasses import replace

import httpx
import pytest
from app import ai
from app.config import settings

pytestmark = pytest.mark.usefixtures("only_what_the_ai_says")

GOOD = {
    "key": "uptime_percent",
    "text": None,
    "number": 99.5,
    "date": None,
    "currency": None,
    "quote": "The Supplier shall keep each hosted server available for at least 99.5% of each "
    "calendar month.",
    "page": 1,
}


@pytest.fixture
def nimbus(client, base):
    items = client.post(base + "/samples").json()
    return next(item for item in items if item["counterparty"] == "Nimbus Hosting")


@pytest.fixture
def services(monkeypatch):
    """Stand in for both AI services. Set .gemini and .groq to a payload or an HTTP status."""

    class Services:
        gemini = 500
        groq = 500
        calls: list[str] = []
        obligations: list[dict] = []

    fake = Services()
    fake.calls = []

    def post(url, **_):
        name = "gemini" if "googleapis" in url else "groq"
        fake.calls.append(name)
        answer = getattr(fake, name)
        request = httpx.Request("POST", url)
        if isinstance(answer, int):
            return httpx.Response(answer, request=request)
        raw = (
            answer
            if isinstance(answer, str)
            else json.dumps({"terms": answer, "obligations": fake.obligations})
        )
        body = (
            {"candidates": [{"content": {"parts": [{"text": raw}]}}]}
            if name == "gemini"
            else {"choices": [{"message": {"content": raw}}]}
        )
        return httpx.Response(200, json=body, request=request)

    monkeypatch.setattr(ai.httpx, "post", post)
    monkeypatch.setattr(
        ai, "settings", replace(settings, gemini_api_key="x", groq_api_key="y", ai_retry_wait=0)
    )
    return fake


def read(client, base, document):
    response = client.post(f"{base}/documents/{document['id']}/read")
    assert response.status_code == 200
    return response.json()


def values(detail):
    return {term["key"]: term["value"] for term in detail["terms"]}


def test_basic_reading_of_every_sample(client, base):
    expected = {
        "Nimbus Hosting": {
            "expiry_date": "30 Jun 2027",
            "renewal_notice_days": "90 days",
            "monthly_fee": "₹2,00,000",
            "uptime_percent": "99.5%",
            "credit_claim_days": "30 days",
            "breach_notice_hours": "72 hours",
            "exit_notice_days": "90 days",
            "liability_cap": "₹5,00,000",
        },
        "Orbit Helpdesk": {"renewal_date": "10 Mar 2027", "renewal_notice_days": "60 days"},
        "Meridian Retail": {
            "monthly_fee": "₹10,00,000",
            "payment_days": "60 days",
            "uptime_percent": "99.9%",
            "credit_percent": "10%",
            "breach_notice_hours": "24 hours",
            "exit_notice_days": "30 days",
            "liability_cap": "₹50,00,000",
        },
        "Kavya Foods": {"monthly_fee": "₹6,00,000", "breach_notice_hours": "48 hours"},
        "Lumen Clinics": {"uptime_percent": "99.7%", "credit_percent": "5%"},
    }
    for item in client.post(base + "/samples").json():
        detail = read(client, base, item)
        assert detail["read_by"] == "basic"
        assert expected[item["counterparty"]].items() <= values(detail).items()
        for term in detail["terms"]:
            assert term["review_reason"] is None
            assert term["boxes"]
            assert re.match(r"[A-Z][a-z]+ ", term["quote"]), "the quote starts mid-clause"
            assert not re.search(r"[.;] \d+\.$", term["quote"])
            assert not re.search(r"Page \d|\d\.\d [A-Z]", term["quote"])
            assert all(0 <= edge <= 1 for box in term["boxes"] for edge in box)


def test_missing_terms_are_listed(client, base):
    orbit = next(
        d for d in client.post(base + "/samples").json() if d["counterparty"] == "Orbit Helpdesk"
    )
    assert orbit["read_by"] is None
    assert client.get(f"{base}/documents/{orbit['id']}").json()["not_found"] == []
    assert "Data breach notice" in read(client, base, orbit)["not_found"]


def test_proven_ai_answer_is_accepted(client, base, nimbus, services):
    services.gemini = [GOOD]
    detail = read(client, base, nimbus)
    assert detail["read_by"] == "gemini"
    [term] = detail["terms"]
    assert (term["value"], term["review_reason"]) == ("99.5%", None)
    page = detail["pages"][term["page"] - 1]["text"]
    assert "99.5%" in page[term["start"] : term["end"]]


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"quote": GOOD["quote"].replace("99.5", "99.9"), "number": 99.9}, "not found"),
        ({"number": 99.9}, "does not appear"),
        ({"number": None}, "exact number"),
    ],
)
def test_invented_ai_answers_go_to_a_person(client, base, nimbus, services, change, reason):
    services.gemini = [GOOD | change]
    [term] = read(client, base, nimbus)["terms"]
    assert reason in term["review_reason"]


def test_conflicting_values_go_to_a_person(client, base, nimbus, services):
    other = GOOD | {
        "number": 10,
        "quote": "may claim a credit of 10% of that month’s charge",
    }
    services.gemini = [GOOD, other, GOOD]
    terms = read(client, base, nimbus)["terms"]
    assert len(terms) == 2
    assert all("more than one value" in term["review_reason"] for term in terms)


def test_groq_is_used_when_gemini_fails(client, base, nimbus, services):
    services.gemini, services.groq = 429, [GOOD]
    assert read(client, base, nimbus)["read_by"] == "groq"
    assert services.calls == ["gemini", "gemini", "groq"]  # both Gemini models, then Groq


@pytest.mark.parametrize("bad", [503, "not json", "[]", '{"terms": 5, "obligations": []}', []])
def test_basic_reading_when_ai_is_unusable_then_ai_replaces_it(client, base, nimbus, services, bad):
    services.gemini = services.groq = bad
    assert read(client, base, nimbus)["read_by"] == "basic"
    services.gemini = [GOOD]
    detail = read(client, base, nimbus)
    assert detail["read_by"] == "gemini"
    assert len(detail["terms"]) == 1


def test_one_bad_item_does_not_lose_the_others(client, base, nimbus, services):
    services.gemini = [{"key": "uptime_percent"}, GOOD | {"key": "nonsense"}, GOOD]
    assert len(read(client, base, nimbus)["terms"]) == 1


def test_same_file_is_only_sent_to_ai_once(client, base, nimbus, services):
    services.gemini = [GOOD]
    read(client, base, nimbus)
    read(client, base, nimbus)
    client.delete(f"{base}/documents/{nimbus['id']}")
    again = next(
        d for d in client.post(base + "/samples").json() if d["counterparty"] == "Nimbus Hosting"
    )
    assert read(client, base, again)["read_by"] == "gemini"
    assert services.calls == ["gemini"]


def test_reading_is_recorded_and_private(client, base, nimbus):
    read(client, base, nimbus)
    event = client.get(base + "/audit").json()["events"][0]
    assert event["action"] == "contract_read"
    assert event["detail"]["reader"] == "basic"
    other = base[:-1] + ("0" if base[-1] != "0" else "1")
    assert client.post(f"{other}/documents/{nimbus['id']}/read").status_code == 404


def test_obligations_are_sorted_by_who_must_act(client, base):
    found = {}
    for item in client.post(base + "/samples").json():
        for duty in read(client, base, item)["obligations"]:
            assert duty["review_reason"] is None
            assert duty["boxes"]
            found.setdefault(item["counterparty"], {}).setdefault(duty["who"], []).append(
                duty["summary"]
            )
    # You pay your vendor, and you host for your customer.
    assert any("pay each invoice" in text for text in found["Nimbus Hosting"]["us"])
    assert any("99.5%" in text for text in found["Nimbus Hosting"]["them"])
    assert any("99.9%" in text for text in found["Meridian Retail"]["us"])
    assert any("60 days" in text for text in found["Meridian Retail"]["them"])


def test_obligation_with_a_changed_number_goes_to_a_person(client, base, nimbus, services):
    services.gemini = [GOOD]
    duty = {"side": "supplier", "summary": "Keep servers up 99.5%", "page": 1}
    duty["quote"] = GOOD["quote"]
    services.obligations = [duty, duty | {"summary": "Keep servers up 99.9%"}, {"side": "nobody"}]
    good, bad = read(client, base, nimbus)["obligations"]
    assert (good["who"], good["review_reason"]) == ("them", None)
    assert "number in this summary" in bad["review_reason"]


def test_busy_model_is_asked_twice_but_a_used_up_quota_is_not(client, base, nimbus, services):
    services.gemini, services.groq = 503, [GOOD]
    assert read(client, base, nimbus)["read_by"] == "groq"
    assert services.calls == ["gemini"] * 4 + ["groq"]


def test_groq_also_backs_up_the_other_questions(monkeypatch):
    sent = []

    def post(url, json, **_):
        sent.append((url, json))
        request = httpx.Request("POST", url)
        if "googleapis" in url:
            return httpx.Response(429, request=request)
        message = {"message": {"content": '{"links": []}'}}
        return httpx.Response(200, json={"choices": [message]}, request=request)

    monkeypatch.setattr(ai.httpx, "post", post)
    monkeypatch.setattr(ai, "settings", replace(settings, gemini_api_key="x", groq_api_key="y"))
    pair = {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]}
    links = {"type": "array", "items": pair}
    schema = {"type": "object", "properties": {"links": links}, "required": ["links"]}
    assert ai.ask("Link them.", "{}", schema) == {"links": []}
    asked = sent[-1][1]["response_format"]["json_schema"]["schema"]
    assert asked["additionalProperties"] is False
    assert asked["properties"]["links"]["items"]["additionalProperties"] is False


@pytest.mark.parametrize("groq, state", [([GOOD], "ready"), ([], "wrong answer"), (401, "refused")])
def test_backup_is_tried_before_it_is_needed(services, groq, state):
    services.groq = groq
    assert ai.try_backup().startswith(state)


def test_missing_backup_key_is_reported():
    assert ai.try_backup() == "not set"
