"""Read common wording with fixed patterns, for when no AI service can be reached.

It finds less than AI does, and the screen says so.
"""

import re

from .quotes import dates_in, numbers_in

_DATE = r"(\d{1,2}(?:st|nd|rd|th)? [A-Z][a-z]+,? \d{4}|[A-Z][a-z]+ \d{1,2}, \d{4})"
_MONEY = r"((?:₹|Rs\.?|INR)\s*[\d,]+(?:\.\d+)?)"
_N = r"([\d.]+)"

PATTERNS: dict[str, str] = {
    "effective_date": rf"(?:takes effect|effective|commences) (?:on|from|as of) {_DATE}",
    "expiry_date": rf"(?:expires|ends|valid until|terminates)(?: on)? {_DATE}",
    "renewal_date": rf"[Oo]n {_DATE},? this Agreement renews",
    "term_months": rf"(?:initial )?term (?:of|is) {_N} months",
    "renewal_months": rf"renews? automatically .{{0,40}}?{_N} months",
    "renewal_notice_days": rf"renews? automatically .*?at least {_N} days",
    "monthly_fee": rf"monthly (?:fee|charge) of {_MONEY}",
    "annual_fee": rf"annual (?:fee|charge) of {_MONEY}",
    "payment_days": rf"(?:pay .{{0,60}}?|invoice is due )within {_N} days",
    "uptime_percent": rf"(?:availab|uptime).{{0,40}}?(?:at least|of) {_N}%",
    "credit_percent": rf"credit (?:of |the \w+ ){_N}%",
    "credit_claim_days": rf"submit the claim .{{0,40}}?within {_N} days",
    "breach_notice_hours": rf"data breach .*?within {_N} hours",
    "exit_notice_days": rf"terminate this Agreement for convenience by giving {_N} days",
    "liability_cap": rf"liability .*?shall not exceed {_MONEY}",
}
_PARTIES = re.compile(r"between (.{3,120}?) \((?:the )?[“\"].+?\) and (.{3,120}?) \((?:the )?[“\"]")


def _sentences(text: str) -> list[str]:
    flat = re.sub(r"\s+", " ", text)
    # Break at sentence ends and before clause numbers such as "7.1", which drops headings.
    return re.split(r"(?<=[.;]) (?=[A-Z])| (?=\d+\.\d+ [A-Z])", flat)


_SIDES = {
    "supplier": "Provider|Supplier|Vendor|Service Provider",
    "buyer": "Customer|Client|Subscriber",
    "both": "Each party|Either party|Both parties",
}


def _duty(quote: str) -> dict | None:
    for side, names in _SIDES.items():
        if re.match(rf"(?:The )?(?:{names}) (?:shall|must|agrees to|may not)\b", quote):
            return {"side": side, "summary": quote}
    return None


def read(pages: list[str]) -> dict:
    found: list[dict] = []
    duties: list[dict] = []
    done: set[str] = set()
    for number, text in enumerate(pages, 1):
        for sentence in _sentences(text):
            quote = re.sub(r"^(?:\d+\.\d* ?)+", "", sentence).strip()
            quote = re.sub(r"(?<=[.;]) \d+\.$", "", quote)  # the next heading's number
            # Drop the title and any page footer that run into the opening sentence.
            quote = re.sub(r"^.*?(?=This [A-Z][\w ]* is made )", "", quote)
            if (names := _PARTIES.search(quote)) and "party" not in done:
                done.add("party")
                found += [
                    {"key": "party", "text": name, "quote": quote, "page": number}
                    for name in names.groups()
                ]
            if duty := _duty(quote):
                duties.append({**duty, "quote": quote, "page": number})
            for key, pattern in PATTERNS.items():
                if key in done or not (match := re.search(pattern, quote)):
                    continue
                item = {"key": key, "quote": quote, "page": number}
                if key.endswith("_date"):
                    certain, _ = dates_in(match[1])
                    item["date"] = min(certain).isoformat() if certain else None
                else:
                    item["number"] = max(numbers_in(match[1]), default=None)
                    if "%" not in match[0] and re.match(r"₹|Rs|INR", match[1]):
                        item["currency"] = "INR"
                done.add(key)
                found.append(item)
    return {"terms": found, "obligations": duties}
