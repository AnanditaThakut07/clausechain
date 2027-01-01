"""Generate the fictional sample contracts. Run: python samples/make_samples.py

Every company here is invented. The numbers are chosen so that the contracts look
reasonable one at a time but clash when read together.
"""

import json
from pathlib import Path

from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate

OUT = Path(__file__).parent / "contracts"
FONTS = "/usr/share/fonts/truetype/crosextra/Carlito-"  # Needs a font that contains ₹
US = "Kitebase Software Private Limited"


def customer(name, effective, expires, uptime, fee, credit, breach, pay, exit_days, cap,
             courts="Bengaluru"):
    return {
        "title": "SOFTWARE SERVICES AGREEMENT",
        "intro": f"This Software Services Agreement is made between {US} (the “Provider”) and "
        f"{name} (the “Customer”) and takes effect on {effective} (the “Effective Date”).",
        "clauses": [
            ("Services", "The Provider shall supply its order management platform to the Customer "
             "and shall provide email support between 9:00 AM and 7:00 PM IST on business days. "
             "The Customer shall keep its user accounts secure and give the Provider accurate "
             "information needed to run the services."),
            ("Term", f"This Agreement starts on the Effective Date and expires on {expires}. It "
             f"renews only if both parties agree in writing."),
            ("Fees and payment", f"The Customer shall pay a monthly fee of ₹{fee}, excluding "
             f"applicable taxes. The Customer shall pay each undisputed invoice within {pay} days "
             f"of receiving it."),
            ("Availability", f"The Provider shall keep the platform available for at least {uptime}% "
             f"of each calendar month. Scheduled maintenance announced 48 hours in advance does "
             f"not count as downtime."),
            ("Service credits", f"If availability in a calendar month falls below {uptime}%, the "
             f"Provider shall credit the Customer {credit}% of that month’s fee against the next "
             f"invoice."),
            ("Data protection", f"The Provider shall notify the Customer of any personal data "
             f"breach affecting the Customer’s data within {breach} hours of becoming aware of it."),
            ("Liability", f"Each party’s total liability under this Agreement in any contract year "
             f"shall not exceed ₹{cap}."),
            ("Termination", f"The Customer may terminate this Agreement for convenience by giving "
             f"{exit_days} days’ written notice. Either party may terminate if the other commits a "
             f"material breach and does not fix it within 15 days of written notice."),
            ("Governing law", f"This Agreement is governed by the laws of India. The courts at "
             f"{courts} have exclusive jurisdiction."),
        ],
        "parties": [US, name],
    }


NIMBUS = "Nimbus Hosting Services LLP"
ORBIT = "Orbit Helpdesk Technologies Private Limited"
CONTRACTS = {
    "nimbus-hosting-agreement.pdf": ("vendor", "Nimbus Hosting", {
        "title": "CLOUD HOSTING AGREEMENT",
        "intro": f"This Cloud Hosting Agreement is made between {NIMBUS} (the “Supplier”) and {US} "
        "(the “Client”) and takes effect on 1 July 2026 (the “Effective Date”).",
        "clauses": [
            ("Hosting services", "The Supplier shall host the Client’s production servers and "
             "databases in its Mumbai data centre and shall back up the Client’s data once a day."),
            ("Term and renewal", "This Agreement starts on the Effective Date and expires on "
             "30 June 2027. It renews automatically for further periods of 12 months unless either "
             "party gives written notice of non-renewal at least 90 days before the expiry date."),
            ("Charges", "The Client shall pay a monthly charge of ₹2,00,000, excluding applicable "
             "taxes. The Client shall pay each invoice within 30 days of the invoice date."),
            ("Service level", "The Supplier shall keep each hosted server available for at least "
             "99.5% of each calendar month."),
            ("Service credits", "If availability in a calendar month falls below 99.5%, the Client "
             "may claim a credit of 10% of that month’s charge. The Client must submit the claim in "
             "writing within 30 days of the end of the affected month, or the credit is lost. "
             "Credits are the Client’s only remedy for missed service levels."),
            ("Security incidents", "The Supplier shall notify the Client of any personal data breach "
             "affecting the Client’s data within 72 hours of becoming aware of it."),
            ("Limit of liability", "The Supplier’s total liability under this Agreement in any "
             "contract year shall not exceed ₹5,00,000."),
            ("Termination", "The Client may terminate this Agreement for convenience by giving "
             "90 days’ written notice. Charges remain payable during the notice period."),
            ("Governing law", "This Agreement is governed by the laws of India. The courts at Mumbai "
             "have exclusive jurisdiction."),
        ],
        "parties": [NIMBUS, US],
    }),
    "orbit-helpdesk-subscription.pdf": ("vendor", "Orbit Helpdesk", {
        "title": "SUBSCRIPTION AGREEMENT",
        "intro": f"This Subscription Agreement is made between {ORBIT} (the “Vendor”) and {US} (the "
        "“Subscriber”) and takes effect on 10 March 2026 (the “Effective Date”).",
        "clauses": [
            ("Subscription", "The Vendor shall provide the Subscriber with access to its customer "
             "support software for up to 25 users."),
            ("Term and renewal", "The initial term ends on 9 March 2027. On 10 March 2027 this "
             "Agreement renews automatically for 12 months unless the Subscriber gives written "
             "notice at least 60 days before the renewal date."),
            ("Fees", "The Subscriber shall pay an annual fee of ₹5,00,000 in advance. Each invoice "
             "is due within 15 days of the invoice date. The Vendor may increase the annual fee by "
             "up to 8% at each renewal."),
            ("Support", "The Vendor shall respond to critical support requests within 4 business "
             "hours."),
            ("Termination", "The Subscriber may not terminate for convenience during a term. Fees "
             "already paid are not refundable."),
            ("Governing law", "This Agreement is governed by the laws of India. The courts at Pune "
             "have exclusive jurisdiction."),
        ],
        "parties": [ORBIT, US],
    }),
    "meridian-retail-draft.pdf": ("customer", "Meridian Retail", customer(
        "Meridian Retail Limited", "1 February 2027", "31 January 2028",
        "99.9", "10,00,000", 10, 24, 60, 30, "50,00,000")),
    "kavya-foods-agreement.pdf": ("customer", "Kavya Foods", customer(
        "Kavya Foods Private Limited", "1 September 2026", "31 August 2027",
        "99.9", "6,00,000", 10, 48, 45, 60, "20,00,000")),
    "lumen-clinics-agreement.pdf": ("customer", "Lumen Clinics", customer(
        "Lumen Clinics LLP", "15 October 2026", "14 October 2027",
        "99.7", "8,00,000", 5, 72, 30, 90, "25,00,000")),
}


# What Meridian Retail sends back after the user asks for changes. It accepts the new uptime and
# breach notice, ignores the payment time, and quietly changes three other things.
VERSIONS = {
    "meridian-retail-version-2.pdf": customer(
        "Meridian Retail Limited", "1 February 2027", "31 January 2028",
        "99.5", "10,00,000", 25, 72, 60, 30, "75,00,000", courts="New Delhi"),
}


def footer(canvas, doc):
    canvas.setFont("Body", 8)
    canvas.setFillGray(0.4)
    canvas.drawString(25 * mm, 12 * mm, "Fictional sample contract for ClauseChain. Not a real agreement.")
    canvas.drawRightString(A4[0] - 25 * mm, 12 * mm, f"Page {doc.page}")


def build(path, contract):
    body = ParagraphStyle("b", fontName="Body", fontSize=11, leading=16.5, spaceAfter=7)
    head = ParagraphStyle("h", parent=body, fontName="Body-Bold", spaceBefore=6, spaceAfter=3,
                          keepWithNext=True)
    title = ParagraphStyle("t", parent=head, fontSize=15, leading=20, alignment=TA_CENTER, spaceAfter=16)
    story = [Paragraph(contract["title"], title), Paragraph(contract["intro"], body)]
    for number, (heading, text) in enumerate(contract["clauses"], 1):
        story += [Paragraph(f"{number}. {heading}", head), Paragraph(f"{number}.1 {text}", body)]
    for party in contract["parties"]:
        story.append(Paragraph(f"<br/>Signed for {party}: ______________________", body))
    SimpleDocTemplate(
        str(path), pagesize=A4, leftMargin=25 * mm, rightMargin=25 * mm,
        topMargin=24 * mm, bottomMargin=24 * mm, title=contract["title"].title(),
        invariant=1,  # same bytes on every run, so regenerating causes no git changes
    ).build(story, onFirstPage=footer, onLaterPages=footer)


if __name__ == "__main__":
    pdfmetrics.registerFont(TTFont("Body", FONTS + "Regular.ttf"))
    pdfmetrics.registerFont(TTFont("Body-Bold", FONTS + "Bold.ttf"))
    OUT.mkdir(exist_ok=True)
    for filename, (_, _, contract) in CONTRACTS.items():
        build(OUT / filename, contract)
    newer = OUT.parent / "versions"
    newer.mkdir(exist_ok=True)
    for filename, contract in VERSIONS.items():
        build(newer / filename, contract)
    (OUT / "manifest.json").write_text(json.dumps(
        [{"filename": f, "role": r, "counterparty": c} for f, (r, c, _) in CONTRACTS.items()],
        indent=2) + "\n")
