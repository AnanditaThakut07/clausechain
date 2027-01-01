import json
from dataclasses import replace

import httpx
import pytest
from app import agent, ai
from app.config import settings


@pytest.fixture
def contracts(client, base):
    found = {}
    for item in client.post(base + "/samples").json():
        client.post(f"{base}/documents/{item['id']}/read")
        found[item["counterparty"]] = item["id"]
    return found


@pytest.fixture
def model(monkeypatch):
    """A scripted Gemini: each entry is a list of tool calls, plain JSON, or an HTTP status."""
    script: list = []

    def call(name, body):
        if not script:
            raise httpx.ConnectError("no more answers")
        answer = script.pop(0)
        if isinstance(answer, int):
            request = httpx.Request("POST", "http://test")
            raise httpx.HTTPStatusError(
                "", request=request, response=httpx.Response(answer, request=request)
            )
        if isinstance(answer, dict):
            return {"parts": [{"text": json.dumps(answer)}]}
        return {
            "parts": [
                {"functionCall": {"name": tool, "args": args}, "thoughtSignature": "s"}
                for tool, args in answer
            ]
        }

    monkeypatch.setattr(ai, "call_gemini", call)
    monkeypatch.setattr(ai, "settings", replace(settings, gemini_api_key="x", ai_retry_wait=0))
    return script


def start(client, base, contracts, customer="Meridian Retail"):
    return client.post(f"{base}/documents/{contracts[customer]}/check")


def run(client, base, check, *vendors):
    response = client.post(f"{base}/checks/{check['id']}/run", json={"vendor_ids": vendors})
    assert response.status_code == 202, response.text
    return client.get(f"{base}/checks/{check['id']}").json()


def compare_all(vendor="vendor_1"):
    return [("compare", {"check": c, "vendor": vendor}) for c in agent.CHECKS]


def test_without_ai_all_five_checks_still_run(client, base, contracts):
    check = start(client, base, contracts).json()
    assert check["status"] == "choosing" and not any(v["suggested"] for v in check["vendors"])
    done = run(client, base, check, contracts["Nimbus Hosting"])
    assert (done["status"], done["used_ai"]) == ("done", False)
    assert [f["status"] for f in done["findings"]] == ["gap"] * 5
    assert "not backed" in done["summary"]


def test_agent_suggests_then_waits_for_the_user(client, base, contracts, model):
    model.append({"vendors": [{"id": "1", "matters": True, "reason": "Hosts the platform"}]})
    check = start(client, base, contracts).json()
    assert [v["suggested"] for v in check["vendors"]] == [True, False]
    assert check["status"] == "choosing" and check["findings"] == []
    again = start(client, base, contracts).json()
    assert again["used_ai"] is False


def test_agent_run(client, base, contracts, model):
    check = start(client, base, contracts).json()
    model += [
        compare_all(),
        [("finish", {"summary": "The uptime promise of 99.9% is not backed."})],
    ]
    done = run(client, base, check, contracts["Nimbus Hosting"])
    assert done["used_ai"]
    assert done["summary"] == "The uptime promise of 99.9% is not backed."
    assert len(done["findings"]) == 5
    event = client.get(base + "/audit").json()["events"][0]
    assert (event["action"], event["detail"]["gaps"]) == ("contract_checked", 5)


def test_summary_with_an_invented_number_is_replaced(client, base, contracts, model):
    check = start(client, base, contracts).json()
    model += [compare_all(), [("finish", {"summary": "You could lose ₹97,00,000."})]]
    assert "97" not in run(client, base, check, contracts["Nimbus Hosting"])["summary"]


def test_agent_cannot_finish_early_or_use_unknown_contracts(client, base, contracts, model):
    check = start(client, base, contracts).json()
    model += [
        [("finish", {"summary": "All good."}), ("compare", {"check": "uptime", "vendor": "x"})],
        [("compare", {"check": "uptime"}), ("delete_everything", {})],
        503,
        503,
    ]
    done = run(client, base, check, contracts["Nimbus Hosting"])
    assert done["status"] == "done" and len(done["findings"]) == 5
    assert done["summary"] != "All good."


def test_second_look_finds_a_term_and_it_still_has_to_be_proven(client, base, contracts, model):
    check = start(client, base, contracts).json()
    fees = {"key": "liability_cap", "text": None, "number": None, "date": None, "currency": None}
    quote = "Fees already paid are not refundable."
    model += [
        [("compare", {"check": "liability", "vendor": "vendor_1"})],
        [("look_again", {"contract": "vendor_1", "term": "liability_cap"})],
        {"terms": [fees | {"quote": quote, "page": 1}], "obligations": []},
        [("look_again", {"contract": "vendor_1", "term": "liability_cap"})],
        compare_all(),
        [("finish", {"summary": "Some checks need you."})],
    ]
    done = run(client, base, check, contracts["Orbit Helpdesk"])
    assert sum("again for liability limit" in step["text"] for step in done["steps"]) == 1
    [item] = client.get(base + "/review").json()
    assert item["quote"] == quote
    found = next(f for f in done["findings"] if f["check"] == "liability")
    assert found["status"] == "unknown" and "To check" in found["impact"]


def test_choices_are_remembered_and_validated(client, base, contracts):
    check = start(client, base, contracts).json()
    url = f"{base}/checks/{check['id']}/run"
    assert client.post(url, json={"vendor_ids": []}).status_code == 422
    assert client.post(url, json={"vendor_ids": [contracts["Kavya Foods"]]}).status_code == 422
    run(client, base, check, contracts["Nimbus Hosting"])
    again = start(client, base, contracts).json()
    assert [v["name"] for v in again["vendors"] if v["suggested"]] == ["Nimbus Hosting"]
    latest = client.get(f"{base}/documents/{contracts['Meridian Retail']}/check").json()
    assert latest["id"] == again["id"]


def test_what_cannot_be_checked(client, base, contracts):
    assert start(client, base, contracts, "Nimbus Hosting").status_code == 422
    for name in ("Nimbus Hosting", "Orbit Helpdesk"):
        client.delete(f"{base}/documents/{contracts[name]}")
    response = start(client, base, contracts)
    assert response.status_code == 422 and "vendor contract first" in response.json()["detail"]


def test_checks_are_private_and_go_with_the_contract(client, base, contracts):
    check = start(client, base, contracts).json()
    other = base[:-1] + ("0" if base[-1] != "0" else "1")
    assert client.get(f"{other}/checks/{check['id']}").status_code == 404
    run(client, base, check, contracts["Nimbus Hosting"])
    assert client.delete(f"{base}/documents/{contracts['Nimbus Hosting']}").status_code == 204
    assert client.delete(f"{base}/documents/{contracts['Meridian Retail']}").status_code == 204
    assert client.get(f"{base}/checks/{check['id']}").status_code == 404


def test_result_is_marked_outdated_when_a_contract_changes(client, base, contracts):
    check = start(client, base, contracts).json()
    run(client, base, check, contracts["Nimbus Hosting"])
    url = f"{base}/documents/{contracts['Meridian Retail']}/check"
    assert client.get(url).json()["outdated"] is False
    client.delete(f"{base}/documents/{contracts['Orbit Helpdesk']}")
    assert client.get(url).json()["outdated"] is False
    client.delete(f"{base}/documents/{contracts['Nimbus Hosting']}")
    assert client.get(url).json()["outdated"] is True
