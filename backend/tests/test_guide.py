from .test_agent import contracts, run, start  # noqa: F401

STEPS = ("read", "checked", "fixed", "decided")


def test_steps_are_ticked_by_what_the_user_has_done(client, base):
    def done():
        summary = client.get(base + "/summary").json()
        return [step for step in STEPS if summary[step]]

    assert client.get(base + "/summary").json()["contracts"] == 0 and done() == []
    found = {item["counterparty"]: item["id"] for item in client.post(base + "/samples").json()}
    summary = client.get(base + "/summary").json()
    assert (summary["contracts"], summary["unread"]) == (5, 5) and done() == []

    recorded = summary["recorded"]
    assert recorded == len(client.get(base + "/audit").json()["events"]) > 0
    client.post(f"{base}/documents/{found['Nimbus Hosting']}/read")
    assert client.get(base + "/summary").json()["recorded"] == recorded + 1
    assert done() == []  # one side of a promise is not enough
    for document_id in found.values():
        client.post(f"{base}/documents/{document_id}/read")
    assert done() == ["read"]

    check = start(client, base, found).json()
    assert done() == ["read"]
    assert client.get(base + "/summary").json()["unlinked"] == 3
    run(client, base, check, found["Nimbus Hosting"])
    assert client.get(base + "/summary").json()["unlinked"] == 2
    assert done() == ["read", "checked"]

    fixes = f"{base}/checks/{check['id']}/fixes"
    [first, *_] = client.post(fixes).json()["fixes"]
    assert done() == ["read", "checked"]
    client.patch(f"{fixes}/{first['id']}", json={"state": "approved"})
    assert done() == ["read", "checked", "fixed"]

    events = client.get(base + "/timeline").json()["events"]
    notice = next(event for event in events if event["kind"] == "notice")
    client.put(
        f"{base}/documents/{notice['document_id']}/renewal",
        json={"deadline": notice["date"], "choice": "renew"},
    )
    assert done() == list(STEPS)


def test_progress_belongs_to_one_workspace(client, base, contracts):  # noqa: F811
    other = client.get("/api/workspaces/00000000-0000-4000-8000-000000000000/summary").json()
    assert other["contracts"] == 0 and not other["read"]
