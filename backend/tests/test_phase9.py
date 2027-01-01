"""Short summaries, new versions of a contract, and questions."""

import json
from dataclasses import replace
from datetime import date

import pytest
from app import ai
from app.documents import SAMPLES
from app.quotes import unproven

NEWER = (SAMPLES.parent / "versions" / "meridian-retail-version-2.pdf").read_bytes()


@pytest.fixture
def ids(client, base):
    found = {item["counterparty"]: item["id"] for item in client.post(base + "/samples").json()}
    for item in found.values():
        client.post(f"{base}/documents/{item}/read")
    return found


@pytest.fixture
def reply(monkeypatch):
    """Let the AI say exactly this, in order. The last answer is repeated."""

    def say(*answers):
        queue = list(answers)
        monkeypatch.setattr(ai, "settings", replace(ai.settings, gemini_api_key="x"))

        def call(*_):
            answer = queue.pop(0) if len(queue) > 1 else queue[0]
            return {"parts": [{"text": json.dumps(answer)}]}

        monkeypatch.setattr(ai, "call_gemini", call)

    return say


def compare(client, base, document, data=NEWER):
    return client.post(f"{base}/documents/{document}/version", files={"file": ("new.pdf", data)})


def by_term(version):
    return {item["term"]: item for item in version["changes"] if item["term"]}


# Versions


def test_every_change_is_found_and_nothing_else(client, base, ids):
    version = compare(client, base, ids["Meridian Retail"]).json()
    terms = by_term(version)
    assert {
        key: (item["before"], item["after"], item["better"]) for key, item in terms.items()
    } == {
        "uptime_percent": ("99.9%", "99.5%", True),
        "credit_percent": ("10%", "25%", False),
        "breach_notice_hours": ("24 hours", "72 hours", True),
        "liability_cap": ("₹50,00,000", "₹75,00,000", False),
    }
    [courts] = [item for item in version["changes"] if not item["term"]]
    assert "Bengaluru" in courts["old_text"] and "New Delhi" in courts["new_text"]
    assert courts["clause"] == "Clause 9.1" and courts["better"] is None
    assert all(item["boxes"] and item["page"] for item in version["changes"])
    # Nothing was asked for yet, so nothing is called unasked.
    assert all(item["asked"] is None for item in version["changes"])


def ask_for_changes(client, base, ids):
    check = client.post(f"{base}/documents/{ids['Meridian Retail']}/check").json()
    vendors = [ids["Nimbus Hosting"]]
    client.post(f"{base}/checks/{check['id']}/run", json={"vendor_ids": vendors})
    fixes = client.post(f"{base}/checks/{check['id']}/fixes").json()["fixes"]
    for fix in fixes:
        if fix["side"] == "vendor":
            one = {"check": fix["check"], "vendor_id": fix["vendor_id"], "side": "customer"}
            client.post(f"{base}/checks/{check['id']}/fixes", json=one)
    for fix in client.get(f"{base}/checks/{check['id']}/fixes").json()["fixes"]:
        path = f"{base}/checks/{check['id']}/fixes/{fix['id']}"
        assert client.patch(path, json={"state": "approved"}).status_code == 200
    return check


def test_asked_and_unasked_changes_are_told_apart(client, base, ids):
    ask_for_changes(client, base, ids)
    version = compare(client, base, ids["Meridian Retail"]).json()
    terms = by_term(version)
    assert terms["uptime_percent"]["asked"] and terms["breach_notice_hours"]["asked"]
    assert terms["credit_percent"]["asked"] is False
    # They were asked for a lower limit and raised it.
    assert terms["liability_cap"]["asked"] is False
    assert terms["liability_cap"]["wanted"] == "₹5,00,000"
    missing = {item["title"]: (item["wanted"], item["still"]) for item in version["missing"]}
    assert missing["Payment due"] == ("30 days", "60 days")
    assert (version["gaps_before"], version["gaps_after"]) == (5, 3)


def test_accepting_a_version_replaces_the_contract_everywhere(client, base, ids):
    meridian = ids["Meridian Retail"]
    check = ask_for_changes(client, base, ids)
    old = client.get(f"{base}/documents/{meridian}").json()
    compare(client, base, meridian)
    new = client.post(f"{base}/documents/{meridian}/version/accept").json()
    assert new["id"] == meridian and new["file"] != old["file"]
    assert {t["key"]: t["value"] for t in new["terms"]}["uptime_percent"] == "99.5%"
    assert client.get(f"{base}/documents/{meridian}/version").json() is None
    assert client.get(f"{base}/documents/{meridian}/check").json()["outdated"]
    links = client.get(base + "/map").json()["links"]
    assert len(next(item for item in links if item["customer_id"] == meridian)["gaps"]) == 3
    assert client.get(f"{base}/checks/{check['id']}/fixes").status_code == 200
    actions = [event["action"] for event in client.get(base + "/audit").json()["events"]]
    assert "version_accepted" in actions and "version_compared" in actions


def test_dropping_a_version_changes_nothing(client, base, ids):
    meridian = ids["Meridian Retail"]
    old = client.get(f"{base}/documents/{meridian}").json()
    compare(client, base, meridian)
    assert client.get(f"{base}/documents/{meridian}/version/pages/1.webp").status_code == 200
    assert client.delete(f"{base}/documents/{meridian}/version").status_code == 204
    assert client.get(f"{base}/documents/{meridian}/version").json() is None
    assert client.get(f"{base}/documents/{meridian}").json() == old


def test_files_that_are_not_a_new_version_are_refused(client, base, ids):
    meridian = ids["Meridian Retail"]
    same = (SAMPLES / "meridian-retail-draft.pdf").read_bytes()
    orbit = (SAMPLES / "orbit-helpdesk-subscription.pdf").read_bytes()
    assert "same file" in compare(client, base, meridian, same).json()["detail"]
    assert "already in your workspace" in compare(client, base, meridian, orbit).json()["detail"]
    client.delete(f"{base}/documents/{ids['Orbit Helpdesk']}")
    assert "different contract" in compare(client, base, meridian, orbit).json()["detail"]
    assert compare(client, base, meridian, b"hello").status_code == 422


def test_only_the_sample_has_a_sample_version(client, base, ids):
    path = f"{base}/documents/{{}}/version/sample"
    assert client.post(path.format(ids["Meridian Retail"])).status_code == 201
    assert client.post(path.format(ids["Kavya Foods"])).status_code == 404
    listed = client.get(base + "/documents").json()
    assert [d["counterparty"] for d in listed if d["sample_version"]] == ["Meridian Retail"]


def test_versions_are_private(client, base, ids):
    compare(client, base, ids["Meridian Retail"])
    other = (
        f"/api/workspaces/00000000-0000-4000-8000-000000000000/documents/{ids['Meridian Retail']}"
    )
    for path in ("/version", "/version/pages/1.webp"):
        assert client.get(other + path).status_code == 404


# Questions

BREACH = "within 48 hours of becoming aware of it."


def say(answer, *quotes, found=True, facts=(), contract="contract_4", advice=False):
    sources = [{"contract": contract, "page": 1, "quote": quote} for quote in quotes]
    return {
        "found": found,
        "answer": answer,
        "sources": sources,
        "facts": list(facts),
        "advice": advice,
    }


def ask(client, base, question="How fast must I report a breach to Kavya Foods?"):
    response = client.post(base + "/questions", json={"question": question})
    assert response.status_code == 200
    return response.json()


def test_an_answer_comes_with_the_full_sentence(client, base, ids, reply):
    reply(say("Within 48 hours.", BREACH))
    found = ask(client, base)
    assert found["status"] == "proven" and found["answer"] == "Within 48 hours."
    [source] = found["sources"]
    assert source["company"] == "Kavya Foods" and source["label"] == "Clause 6.1"
    assert source["quote"].startswith("6.1 The Provider shall notify") and source["boxes"]
    assert source["row"].startswith("term-")


@pytest.mark.parametrize(
    "answer",
    [
        say("Within 24 hours.", BREACH),  # a number that the quote does not have
        say("By 3 March 2027.", BREACH),  # a date that the quote does not have
        say("48 hours, longer than the others.", BREACH),  # a comparison nobody checked
    ],
)
def test_a_wrong_number_is_never_shown(client, base, ids, reply, answer):
    reply(answer)
    found = ask(client, base)
    assert found["status"] == "unproven" and answer["answer"] not in found["answer"]
    assert found["sources"]


def test_the_ai_gets_one_more_try(client, base, ids, reply):
    reply(say("Within 24 hours.", BREACH), say("Within 48 hours.", BREACH))
    assert ask(client, base)["status"] == "proven"


@pytest.mark.parametrize(
    "answer",
    [
        say("", found=False),
        say("Within 48 hours.", "They must tell you about it in 48 hours."),  # invented quote
        say("Within 48 hours.", BREACH, contract="contract_99"),
    ],
)
def test_no_proof_means_no_answer(client, base, ids, reply, answer):
    reply(answer)
    found = ask(client, base)
    assert found["status"] == "none" and not found["sources"]


def test_advice_is_never_given(client, base, ids, reply):
    reply(say("Yes, sign it.", BREACH, advice=True))
    found = ask(client, base, "Should I sign this?")
    assert found["status"] == "advice" and "your decision" in found["answer"]


def test_facts_from_code_can_be_used(client, base, ids, monkeypatch):
    def answer(_, prompt, __):
        facts = json.loads(prompt)["facts"]
        used = [code for code, text in facts.items() if text.startswith("Orbit Helpdesk renews")]
        return say("Orbit Helpdesk, on 10 March 2027.", facts=used)

    monkeypatch.setattr("app.questions.today_in_india", lambda: date(2027, 1, 1))
    monkeypatch.setattr(ai, "ask", answer)
    found = ask(client, base, "Which contract renews next?")
    assert found["status"] == "proven"
    assert [source["company"] for source in found["sources"]] == ["Orbit Helpdesk"]


def test_questions_need_a_contract_and_an_ai(client, base):
    assert client.post(base + "/questions", json={"question": "Hello there?"}).status_code == 422
    client.post(base + "/samples")
    first = client.get(base + "/documents").json()[0]["id"]
    client.post(f"{base}/documents/{first}/read")
    assert client.post(base + "/questions", json={"question": "Hello there?"}).status_code == 503


# Summaries


def test_a_plain_summary_is_used_without_ai(client, base, ids):
    gist = client.get(f"{base}/documents/{ids['Kavya Foods']}").json()["gist"]
    assert (
        gist["written_by"] == "code" and gist["text"] == "₹6,00,000 a month, ends 31 August 2027."
    )
    assert [source["label"] for source in gist["sources"]] == ["Clause 3.1", "Clause 2.1"]


@pytest.mark.parametrize("fee, by", [("₹2,00,000", "ai"), ("₹3,00,000", "code")])
def test_a_summary_with_a_wrong_number_is_replaced(client, base, reply, fee, by):
    quote = "The Client shall pay a monthly charge of ₹2,00,000, excluding applicable taxes."
    term = {"key": "monthly_fee", "number": 200000, "currency": "INR", "quote": quote, "page": 1}
    gist = {"text": f"Hosting for {fee} a month.", "quotes": [{"quote": quote, "page": 1}]}
    reply({"terms": [term], "obligations": [], "gist": gist})
    nimbus = client.post(base + "/samples").json()[0]["id"]
    found = client.post(f"{base}/documents/{nimbus}/read").json()["gist"]
    assert found["written_by"] == by and "₹2,00,000" in found["text"]


def test_numbers_and_dates_need_proof():
    assert not unproven("Ends 31 August 2027", "expires on August 31, 2027")
    assert unproven("Ends 30 August 2027", "expires on August 31, 2027")
    assert unproven("Pay within 45 days", "within 30 days")
