import pytest
from app import ai
from app.compare import CHECKS
from app.redraft import _asks, _plain, problems_with

from .test_agent import contracts, model, run, start  # noqa: F401
from .test_compare import CUSTOMER, VENDOR, document


@pytest.fixture
def url(client, base, contracts):  # noqa: F811
    """A finished check on Meridian Retail with Nimbus Hosting: five gaps."""
    check = start(client, base, contracts).json()
    run(client, base, check, contracts["Nimbus Hosting"])
    return f"{base}/checks/{check['id']}"


GOOD = {
    "gap": "gap_1",
    "ask": "customer",
    "why": "This contract has not started.",
    "clause": "The Provider shall keep the platform available for at least 99.5% of each "
    "calendar month.",
    "reason": "We want to promise uptime that we can be sure to keep.",
}


def one(client, url, check="uptime"):
    return next(f for f in client.get(url + "/fixes").json()["fixes"] if f["check"] == check)


def change(client, url, fix, **body):
    return client.patch(f"{url}/fixes/{fix['id']}", json=body)


def test_without_ai_every_gap_still_gets_proven_wording(client, url):
    fixes = client.post(url + "/fixes").json()["fixes"]
    assert [f["check"] for f in fixes] == list(CHECKS)
    assert {f["written_by"] for f in fixes} == {"template"}
    assert all("Closes the gap" in f["proof"] for f in fixes)
    uptime = fixes[0]
    assert "99.5%" in uptime["clause"] and "99.9" not in uptime["clause"]
    assert "5,00,000" in fixes[-1]["clause"] and "50,00,000" not in fixes[-1]["clause"]


def test_ai_wording_is_checked_and_sent_back_once(client, url, model):  # noqa: F811
    bad = GOOD | {"clause": GOOD["clause"].replace("99.5", "99.9")}
    model += [{"fixes": [bad]}, {"fixes": [GOOD]}]
    client.post(url + "/fixes")
    fix = one(client, url)
    assert (fix["written_by"], fix["tries"], fix["clause"]) == ("ai", 2, GOOD["clause"])
    assert one(client, url, "breach")["written_by"] == "template"


@pytest.mark.parametrize(
    "broken",
    [
        {"clause": GOOD["clause"] + " A fee of 500 applies."},
        {"reason": "Nimbus only promises us this."},
        {"reason": "Our supplier allows 216 minutes."},
        {"clause": ""},
        {"ask": "somebody"},
    ],
)
def test_wording_that_keeps_failing_is_replaced(client, url, model, broken):  # noqa: F811
    model += [{"fixes": [GOOD | broken]}] * 2
    client.post(url + "/fixes")
    fix = one(client, url)
    assert fix["written_by"] == "template" and "Nimbus" not in fix["reason"]


def test_the_user_can_ask_the_other_company(client, url, contracts):  # noqa: F811
    client.post(url + "/fixes")
    body = {"check": "uptime", "vendor_id": contracts["Nimbus Hosting"], "side": "vendor"}
    client.post(url + "/fixes", json=body)
    fix = one(client, url)
    assert (fix["company"], fix["old_value"], fix["new_value"]) == (
        "Nimbus Hosting",
        "99.5%",
        "99.9%",
    )
    assert len(client.get(url + "/fixes").json()["fixes"]) == 5


def test_from_draft_to_agreed(client, base, url, contracts):  # noqa: F811
    client.post(url + "/fixes")
    assert client.get(url + "/fixes").json()["letters"] == []
    for name in ("uptime", "breach"):
        change(client, url, one(client, url, name), state="approved")
    [letter] = client.get(url + "/fixes").json()["letters"]
    assert (letter["company"], letter["changes"]) == ("Meridian Retail", 2)
    assert letter["body"].startswith("Hello Meridian Retail team,")
    assert one(client, url)["clause"] in letter["body"]
    assert "Nimbus" not in letter["body"]
    # Nothing can be agreed before it was sent.
    assert change(client, url, one(client, url), state="agreed").status_code == 422
    sent = client.post(f"{url}/letters/{contracts['Meridian Retail']}/sent").json()
    assert sent["letters"] == []  # the next email holds only new changes
    assert [f["state"] for f in sent["fixes"]].count("sent") == 2
    change(client, url, one(client, url), state="agreed")
    assert one(client, url)["state"] == "agreed"
    event = client.get(base + "/audit").json()["events"][0]
    assert (event["action"], event["detail"]["decision"]) == ("fix_changed", "agreed")
    # Writing again leaves finished work alone.
    client.post(url + "/fixes")
    assert one(client, url)["state"] == "agreed"


def test_edits_must_still_close_the_gap(client, url):
    client.post(url + "/fixes")
    fix = one(client, url)
    refused = change(client, url, fix, clause="We promise 99.9% uptime.")
    assert refused.status_code == 422 and "99.5%" in refused.json()["detail"]
    assert change(client, url, fix, clause="We promise 99.5% uptime.").status_code == 200
    assert one(client, url)["written_by"] == "person"
    change(client, url, fix, state="approved")
    assert change(client, url, fix, clause="Uptime is 99.5%.").status_code == 422


def test_fixes_need_an_up_to_date_check(client, base, url, contracts):  # noqa: F811
    client.post(url + "/fixes")
    client.delete(f"{base}/documents/{contracts['Nimbus Hosting']}")
    assert client.post(url + "/fixes").status_code == 422
    assert client.get(url + "/fixes").json() == {"fixes": [], "letters": []}
    assert client.get(base[:-2] + "00/checks/" + url.split("/")[-1] + "/fixes").status_code == 404


def test_one_customer_clause_fits_every_vendor():
    first, second = document("A", **VENDOR), document("B", **VENDOR | {"uptime_percent": 99})
    asks = _asks(document("C", **CUSTOMER), {"A": first, "B": second})
    assert asks["uptime", "A"]["customer"].target == 99
    assert asks["uptime", "A"]["vendor"].target == 99.9


def test_numbers_written_as_words_get_standard_wording():
    customer = document("C", **CUSTOMER)
    for term in customer.terms:
        term.quote = "within sixty (60) days"
    ask = _asks(customer, {"V": document("V", **VENDOR)})["payment", "V"]["customer"]
    clause, _ = _plain(ask)
    assert clause.startswith("The customer shall pay") and not problems_with(ask, clause)
    assert ai.settings.gemini_api_key == ""
