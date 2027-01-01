"""The five checks between a customer contract and a vendor contract. No AI is used here.

Every amount is worked out from proven terms. Amounts from different checks describe
different things, so they are never added together.
"""

from .models import Document, Term
from .schemas import Finding, Side
from .terms import TERMS, display

CHECKS = {
    "uptime": ("uptime_percent", "Uptime"),
    "breach": ("breach_notice_hours", "Data breach notice"),
    "payment": ("payment_days", "Payment time"),
    "exit": ("exit_notice_days", "Notice to leave"),
    "liability": ("liability_cap", "Liability limit"),
}
MONTH_MINUTES = 30 * 24 * 60


def term_of(document: Document, key: str) -> Term | None:
    return next((term for term in document.terms if term.key == key), None)


def proven(document: Document, key: str) -> Term | None:
    term = term_of(document, key)
    return term if term and not term.review_reason and term.number is not None else None


def money(amount: float, currency: str | None) -> str:
    return display("monthly_fee", text=None, number=amount, date_value=None, currency=currency)


def monthly_fee(document: Document) -> tuple[float, str | None] | None:
    if fee := proven(document, "monthly_fee"):
        return fee.number, fee.currency
    if fee := proven(document, "annual_fee"):
        return fee.number / 12, fee.currency
    return None


def duration(minutes: float) -> str:
    hours, rest = divmod(round(minutes), 60)
    parts = [f"{hours} hour{'s' * (hours != 1)}"] if hours else []
    if rest:
        parts.append(f"{rest} minute{'s' * (rest != 1)}")
    return " ".join(parts) or "0 minutes"


def _side(document: Document, key: str) -> Side:
    term = term_of(document, key)
    known = term is not None and (term.number is not None or term.text)
    return Side(
        document_id=document.id,
        company=document.counterparty,
        value=display(
            key,
            text=term.text,
            number=term.number,
            date_value=term.date_value,
            currency=term.currency,
        )
        if known
        else None,
        term=key,
        quote=term.quote if term else None,
        page=term.page if term else None,
    )


def compare(check: str, customer: Document, vendor: Document) -> Finding:
    key, title = CHECKS[check]
    yours, theirs = proven(customer, key), proven(vendor, key)
    result = {
        "check": check,
        "title": title,
        "yours": _side(customer, key),
        "theirs": _side(vendor, key),
    }

    def unknown(impact: str) -> Finding:
        return Finding(**result, status="unknown", impact=impact)

    for document in (customer, vendor):
        term = term_of(document, key)
        if term and term.review_reason:
            return unknown(
                f"The {document.counterparty} contract mentions this, but the value is not "
                "proven. Settle it in To check, then run this again."
            )
    label = TERMS[key].label.lower()
    if yours is None:
        if check in ("payment", "liability"):
            return unknown(f"No {label} was found in the {customer.counterparty} contract.")
        return Finding(
            **result,
            status="holds",
            impact=f"The {customer.counterparty} contract does not seem to promise this.",
        )
    if theirs is None:
        so = {
            "payment": "so there is nothing to compare.",
            "exit": "so you may not be able to leave early.",
            "liability": "so you cannot tell how much you could recover.",
        }.get(check, "so nothing shows that your promise is backed.")
        return unknown(f"No {label} was found in the {vendor.counterparty} contract, {so}")
    if check == "liability" and yours.currency != theirs.currency:
        return unknown("The two limits are in different currencies.")
    return Finding(**result, **_RULES[check](customer, vendor, yours, theirs))


def _uptime(customer: Document, vendor: Document, yours: Term, theirs: Term) -> dict:
    if yours.number <= theirs.number:
        return {
            "status": "holds",
            "impact": f"{vendor.counterparty} promises at least as much uptime as you do.",
        }
    low = MONTH_MINUTES * (100 - yours.number) / 100
    high = MONTH_MINUTES * (100 - theirs.number) / 100
    impact = (
        f"In a 30-day month, an outage between {duration(low)} and {duration(high)} breaks your "
        f"promise but not {vendor.counterparty}’s."
    )
    fee, percent = monthly_fee(customer), proven(customer, "credit_percent")
    found = {
        "status": "gap",
        "impact": impact,
        "fix": f"Promise {theirs.number:g}%, or get {yours.number:g}% from {vendor.counterparty} "
        "in writing before you sign.",
    }
    if fee and percent:
        owed = money(fee[0] * percent.number / 100, fee[1])
        found |= {
            "impact": f"{impact} You would owe {customer.counterparty} {owed} and could claim "
            f"{money(0, fee[1])} back.",
            "amount": owed,
            "amount_label": "owed for one bad month",
        }
    return found


def _breach(customer: Document, vendor: Document, yours: Term, theirs: Term) -> dict:
    if yours.number >= theirs.number:
        return {
            "status": "holds",
            "impact": f"{vendor.counterparty} must tell you within {theirs.number:g} hours, "
            f"inside the {yours.number:g} hours you promise.",
        }
    return {
        "status": "gap",
        "impact": f"{vendor.counterparty} can wait {theirs.number:g} hours before telling you. "
        f"{customer.counterparty} expects to hear within {yours.number:g}. Your clock may only "
        "start when you find out, so check that wording.",
        "fix": f"State that your {yours.number:g} hours start when you learn of the breach, or "
        f"ask {vendor.counterparty} for {yours.number:g}-hour notice.",
    }


def _payment(customer: Document, vendor: Document, yours: Term, theirs: Term) -> dict:
    days = yours.number - theirs.number
    if days <= 0:
        return {
            "status": "holds",
            "impact": f"{customer.counterparty} pays you no later than you pay "
            f"{vendor.counterparty}.",
        }
    found = {
        "status": "gap",
        "impact": f"{customer.counterparty} can pay you {days:g} days after you have to pay "
        f"{vendor.counterparty}.",
        "fix": f"Ask {customer.counterparty} to pay within {theirs.number:g} days, or ask for "
        "part of the fee in advance.",
    }
    if fee := monthly_fee(vendor):
        found |= {
            "amount": money(fee[0] * days / 30, fee[1]),
            "amount_label": "of your cash tied up",
        }
    return found


def _exit(customer: Document, vendor: Document, yours: Term, theirs: Term) -> dict:
    days = theirs.number - yours.number
    if days <= 0:
        return {
            "status": "holds",
            "impact": f"You can leave {vendor.counterparty} at least as fast as "
            f"{customer.counterparty} can leave you.",
        }
    found = {
        "status": "gap",
        "impact": f"{customer.counterparty} can leave with {yours.number:g} days’ notice, but "
        f"you need {theirs.number:g} days to leave {vendor.counterparty}. You could keep paying "
        f"for {days:g} days without this customer.",
        "fix": f"Ask {customer.counterparty} for {theirs.number:g} days’ notice, or add an early "
        "exit fee.",
    }
    if fee := monthly_fee(vendor):
        found |= {
            "amount": money(fee[0] * days / 30, fee[1]),
            "amount_label": "in vendor fees after they leave",
        }
    return found


def _liability(customer: Document, vendor: Document, yours: Term, theirs: Term) -> dict:
    short = yours.number - theirs.number
    if short <= 0:
        return {
            "status": "holds",
            "impact": f"{vendor.counterparty}’s limit is at least as high as yours.",
        }
    return {
        "status": "gap",
        "impact": f"If {vendor.counterparty} causes the loss, you could owe "
        f"{customer.counterparty} up to {money(yours.number, yours.currency)} but recover only "
        f"{money(theirs.number, theirs.currency)}.",
        "amount": money(short, yours.currency),
        "amount_label": "most you could have to cover",
        "fix": f"Lower your limit towards {money(theirs.number, theirs.currency)}, or check that "
        "your insurance covers the difference.",
    }


_RULES = {
    "uptime": _uptime,
    "breach": _breach,
    "payment": _payment,
    "exit": _exit,
    "liability": _liability,
}


def holds(check: str, customer: Document, vendor: Document, yours: Term, theirs: Term) -> bool:
    """Would this check pass with these two values?"""
    return _RULES[check](customer, vendor, yours, theirs)["status"] == "holds"
