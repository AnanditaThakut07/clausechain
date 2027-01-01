import json
from dataclasses import replace

import pytest
from app import ai
from app.config import settings
from app.network import outage

from .test_compare import CUSTOMER, VENDOR, document


@pytest.fixture
def contracts(client, base):
    found = {}
    for item in client.post(base + "/samples").json():
        client.post(f"{base}/documents/{item['id']}/read")
        found[item["counterparty"]] = item["id"]
    return found


def connect(client, base, contracts, vendor="Nimbus Hosting"):
    names = ("Meridian Retail", "Kavya Foods", "Lumen Clinics")
    links = [{"customer_id": contracts[n], "vendor_id": contracts[vendor]} for n in names]
    return client.put(base + "/map/links", json={"links": links})


def test_one_outage_breaks_customers_one_after_another(client, base, contracts):
    [found] = connect(client, base, contracts).json()["outages"]
    minutes = [step["after_minutes"] for step in found["steps"]]
    owed = [step["owed"] for step in found["steps"]]
    assert minutes == [0, 43.2, 129.6, 216]
    assert owed == ["₹0", "₹1,60,000", "₹2,00,000", "₹2,00,000"]
    assert [step["claimable"] for step in found["steps"]][:3] == ["₹0"] * 3
    assert found["steps"][-1]["claimable"] != "₹0"
    assert [len(step["broken"]) for step in found["steps"]] == [0, 2, 3, 3]
    assert found["promise_text"] == "3 hours 36 minutes"


def test_map_has_every_contract_and_only_confirmed_links(client, base, contracts):
    before = client.get(base + "/map").json()
    assert len(before["nodes"]) == 5 and before["links"] == before["outages"] == []
    after = connect(client, base, contracts).json()
    meridian = next(i for i in after["links"] if i["customer_id"] == contracts["Meridian Retail"])
    assert len(meridian["gaps"]) == 5
    assert client.put(base + "/map/links", json={"links": []}).json()["links"] == []
    event = client.get(base + "/audit").json()["events"][1]
    assert (event["action"], event["detail"]["connections"]) == ("connections_confirmed", 3)


def test_links_must_join_a_customer_to_a_vendor_here(client, base, contracts):
    nimbus, kavya = contracts["Nimbus Hosting"], contracts["Kavya Foods"]
    for pair in ((nimbus, kavya), (kavya, kavya), ("nope", nimbus)):
        body = {"links": [{"customer_id": pair[0], "vendor_id": pair[1]}]}
        assert client.put(base + "/map/links", json=body).status_code == 422
    other = base[:-1] + ("0" if base[-1] != "0" else "1")
    body = {"links": [{"customer_id": kavya, "vendor_id": nimbus}]}
    assert client.put(other + "/map/links", json=body).status_code == 422


def test_deleting_a_contract_removes_its_links(client, base, contracts):
    connect(client, base, contracts)
    client.delete(f"{base}/documents/{contracts['Kavya Foods']}")
    assert len(client.get(base + "/map").json()["links"]) == 2


def test_suggestions_are_filtered_and_never_saved(client, base, contracts, monkeypatch):
    assert client.post(base + "/map/suggest").status_code == 503
    answer = {
        "links": [
            {"customer": "customer_3", "vendor": "vendor_1", "reason": "Hosts it"},
            {"customer": "customer_3", "vendor": "vendor_99", "reason": "made up"},
            {"customer": "vendor_1", "vendor": "customer_3", "reason": "backwards"},
            "nonsense",
        ]
    }
    monkeypatch.setattr(ai, "settings", replace(settings, gemini_api_key="x"))
    monkeypatch.setattr(ai, "call_gemini", lambda *_: {"parts": [{"text": json.dumps(answer)}]})
    [link] = client.post(base + "/map/suggest").json()
    assert link["vendor_id"] == contracts["Nimbus Hosting"]
    assert client.get(base + "/map").json()["links"] == []


def test_missing_terms_are_not_guessed():
    customer = document("C", uptime_percent=99.9)
    found = outage(document("V"), [customer])
    assert found.promise_minutes is None
    assert found.steps[-1].broken == ["C"]
    assert (found.steps[-1].owed, found.steps[-1].amount_missing) == ("₹0", ["C"])
    assert all(step.claimable == "₹0" for step in found.steps)


def test_currencies_are_listed_and_not_mixed():
    dollars = document("D", **CUSTOMER)
    for term in dollars.terms:
        term.currency = "USD" if term.currency else None
    found = outage(document("V", **VENDOR), [document("C", **CUSTOMER), dollars])
    assert " + " in found.steps[-1].owed
