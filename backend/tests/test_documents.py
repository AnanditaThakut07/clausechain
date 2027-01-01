import io
import uuid
import zipfile

import pytest
from app import main
from app.documents import SAMPLES
from docx import Document as new_docx

PDF = (SAMPLES / "meridian-retail-draft.pdf").read_bytes()


def upload(client, base, data=PDF, name="contract.pdf", role="customer", party="Meridian"):
    return client.post(
        f"{base}/documents",
        files={"file": (name, data)},
        data={"role": role, "counterparty": party},
    )


def docx_bytes():
    document = new_docx()
    document.add_paragraph(
        "The Provider shall keep the platform available for 99.9% of each month."
    )
    table = document.add_table(rows=1, cols=2)
    table.rows[0].cells[0].text, table.rows[0].cells[1].text = "Monthly fee", "₹10,00,000"
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def test_health(client):
    assert client.get("/api/health").json()["status"] == "ok"


def test_pdf_text_keeps_the_numbers_that_matter(client, base):
    created = upload(client, base)
    assert created.status_code == 201
    detail = client.get(f"{base}/documents/{created.json()['id']}").json()
    text = " ".join(" ".join(page["text"] for page in detail["pages"]).split())
    for expected in ("at least 99.9% of each calendar month", "₹10,00,000", "within 24 hours"):
        assert expected in text


def test_docx_paragraphs_and_tables_are_read(client, base):
    created = upload(client, base, docx_bytes(), "contract.docx").json()
    assert created["kind"] == "docx"
    detail = client.get(f"{base}/documents/{created['id']}").json()
    assert "99.9%" in detail["pages"][0]["text"]
    assert "Monthly fee | ₹10,00,000" in detail["pages"][0]["text"]
    assert client.get(f"{base}/documents/{created['id']}/pages/1.webp").status_code == 404


def test_page_image(client, base):
    document = upload(client, base).json()
    image = client.get(f"{base}/documents/{document['id']}/pages/1.webp")
    assert image.headers["content-type"] == "image/webp" and image.content[:4] == b"RIFF"
    assert client.get(f"{base}/documents/{document['id']}/pages/99.webp").status_code == 404
    assert client.get(f"{base}/documents/{document['id']}/pages/0.webp").status_code == 404


def test_only_sample_pages_are_kept(client, base, monkeypatch):
    drawn = []
    monkeypatch.setattr(main, "sample_pages", {})
    monkeypatch.setattr(main, "render_page", lambda data, number: drawn.append(number) or b"RIFF")
    own = upload(client, base).json()["id"]
    samples = client.post(f"{base}/samples").json()
    sample = next(d["id"] for d in samples if d["is_sample"])
    for document in (own, own, sample, sample):
        assert client.get(f"{base}/documents/{document}/pages/1.webp").content == b"RIFF"
    assert len(drawn) == 3 and len(main.sample_pages) == 1


def fake_zip():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("word/document.xml", "not xml")
    return buffer.getvalue()


@pytest.mark.parametrize("data", [b"", b"hello", b"%PDF-1.7 broken", b"PK broken", fake_zip()])
def test_bad_files_are_refused_with_a_message(client, base, data):
    response = upload(client, base, data)
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], str)
    assert client.get(f"{base}/documents").json() == []


def test_size_limit(client, base):
    assert upload(client, base, b"%PDF-" + b"0" * (10 * 1024 * 1024)).status_code == 413


def test_duplicate_is_refused(client, base):
    upload(client, base)
    assert upload(client, base).status_code == 409
    assert len(client.get(f"{base}/documents").json()) == 1


def test_role_and_name_are_validated(client, base):
    assert upload(client, base, role="friend").status_code == 422
    assert upload(client, base, party="   ").status_code == 422


def test_filename_is_reduced_to_its_name(client, base):
    assert upload(client, base, name="../../etc/passwd.pdf").json()["filename"] == "passwd.pdf"


def test_samples_load_once(client, base):
    first = client.post(f"{base}/samples").json()
    assert {d["role"] for d in first} == {"vendor", "customer"} and len(first) == 5
    assert len(client.post(f"{base}/samples").json()) == 5


def test_workspaces_cannot_see_each_other(client, base):
    document = upload(client, base).json()
    other = f"/api/workspaces/{uuid.uuid4()}"
    path = f"{other}/documents/{document['id']}"
    assert client.get(f"{other}/documents").json() == []
    assert client.get(path).status_code == 404
    assert client.get(f"{path}/pages/1.webp").status_code == 404
    assert client.delete(path).status_code == 404
    assert client.get(f"{other}/audit").json()["events"] == []


def test_audit_survives_deletion(client, base):
    document = upload(client, base).json()
    assert client.delete(f"{base}/documents/{document['id']}").status_code == 204
    events = client.get(f"{base}/audit").json()["events"]
    assert [event["action"] for event in events] == ["contract_deleted", "contract_added"]
    assert events[0]["detail"]["counterparty"] == "Meridian"
