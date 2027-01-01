"""The contract terms ClauseChain looks for, and how each one is shown."""

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class TermType:
    label: str
    kind: str  # text | date | number | money
    hint: str
    unit: str = ""
    many: bool = False


TERMS: dict[str, TermType] = {
    "party": TermType("Party", "text", "Full legal name of one signing party", many=True),
    "effective_date": TermType("Starts", "date", "Date the contract takes effect"),
    "term_months": TermType(
        "Length",
        "number",
        "Length of the first term in months, only if a length is written. 1 year is 12",
        "months",
    ),
    "expiry_date": TermType("Ends", "date", "Date the current term ends"),
    "renewal_date": TermType("Renews", "date", "Date of automatic renewal, only if written"),
    "renewal_months": TermType(
        "Renews for", "number", "Length of each automatic renewal in months", "months"
    ),
    "renewal_notice_days": TermType(
        "Notice to stop renewal",
        "number",
        "Days of notice needed to stop the contract renewing, and nothing else",
        "days",
    ),
    "monthly_fee": TermType("Monthly fee", "money", "Recurring fee per month"),
    "annual_fee": TermType("Annual fee", "money", "Recurring fee per year"),
    "payment_days": TermType("Payment due", "number", "Days allowed to pay an invoice", "days"),
    "uptime_percent": TermType("Uptime promised", "number", "Availability promised", "%"),
    "credit_percent": TermType(
        "Credit if uptime is missed", "number", "Service credit as a percentage of the fee", "%"
    ),
    "credit_claim_days": TermType(
        "Time to claim the credit", "number", "Days allowed to claim a service credit", "days"
    ),
    "breach_notice_hours": TermType(
        "Data breach notice", "number", "Hours allowed to report a data breach", "hours"
    ),
    "exit_notice_days": TermType(
        "Notice to leave early",
        "number",
        "Days of notice to end the contract without a reason, so not for a breach or force majeure",
        "days",
    ),
    "liability_cap": TermType(
        "Liability limit",
        "money",
        "Most that one party can owe the other, or any other limit on it",
    ),
}


def group_indian(amount: int) -> str:
    """1000000 -> 10,00,000"""
    digits = str(amount)
    head, tail = digits[:-3], digits[-3:]
    while head:
        head, tail = head[:-2], f"{head[-2:]},{tail}"
    return tail


def display(
    key: str,
    *,
    text: str | None,
    number: float | None,
    date_value: date | None,
    currency: str | None,
) -> str:
    term = TERMS[key]
    if term.kind == "date" and date_value:
        return f"{date_value.day} {date_value:%b %Y}"
    if term.kind == "money" and number is not None:
        if currency == "INR":
            return f"₹{group_indian(round(number))}"
        return f"{currency or ''} {number:,.0f}".strip()
    if term.kind == "number" and number is not None:
        gap = "" if term.unit == "%" else " "
        unit = term.unit[:-1] if number == 1 and term.unit.endswith("s") else term.unit
        return f"{number:g}{gap}{unit}"
    return text or "Not stated as an exact value"
