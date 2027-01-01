"""Look again for important terms the AI did not mention. No AI is used here.

If the AI skips a subject, a person would think the contract does not deal with it. So plain
search looks for the sentence. It never reads a value from it: it only hands it to a person.
"""

import re

from .models import Term
from .quotes import Found, join_lines, normalise

SKIPPED = "The AI did not mention this, but a search found this sentence. Please read it."

_DEAL = r"(?:agreement|contract|amendment|engagement|term)"
_ENDS = r"(?:terminat\w+|cancel\w*|end)"
# Subject -> the terms that cover it, words that mark it, and words that mean something else.
_SUBJECTS: list[tuple[str, set[str], str, str]] = [
    (
        "expiry_date",
        {"expiry_date", "term_months", "renewal_date"},
        rf"\bthis {_DEAL}\b.{{0,160}}\b(?:(?:remain|continue|be)\b.{{0,40}}\b(?:force|effect|until|"
        rf"effective)|commence|expires?\b|shall end)|\bterm of this {_DEAL}\b.{{0,80}}\b(?:shall|"
        r"will|is|begins?|commences?)\b",
        r"surviv|arbitrat|amend(?:ed|ment) (?:only|except)",
    ),
    (
        "exit_notice_days",
        {"exit_notice_days"},
        rf"\b(?:may|right to|option to)\b.{{0,40}}\b{_ENDS}\b.{{0,160}}\b(?:at any time|any reason|"
        r"no reason|without cause|for convenience|(?:written|prior|advance|days['’]?) notice)|"
        r"\bupon\b.{0,60}\bnotice of termination\b",
        r"breach|default|insolven|bankrupt|force majeure|fails? to|failure|violat|non-?payment|"
        r"not (?:terminate|cancel|end)|pursuant to this section",
    ),
    (
        "liability_cap",
        {"liability_cap"},
        r"\bliab(?:le|ility)\b.{0,200}\b(?:exceed|limited to|consequential|indirect|incidental)\b|"
        r"\b(?:claims|damages|losses)\b.{0,80}\blimited to\b",
        r"insurance|including,? but not limited to",
    ),
]


def _sentences(text: str):
    """Each sentence with its place. Numbered headings such as "8.1" stay with their text."""
    at = 0
    for stop in re.finditer(r"\n\s*\n|(?<=[a-z)\]][.;])\s+(?=[A-Z(\d])|\Z", text):
        yield text[at : stop.start()], at
        at = stop.end()


def second_look(terms: list[Term], pages: list[str]) -> list[Term]:
    """Return one unproven term for each important subject that is in the contract but not in
    the reading."""
    have = {term.key for term in terms}
    found: list[Term] = []
    for key, covered_by, wanted, other in _SUBJECTS:
        if have & covered_by:
            continue
        place = next(
            (
                Found(number, at + len(sentence) - len(sentence.lstrip()), at + len(sentence))
                for number, page in enumerate(pages, 1)
                for sentence, at in _sentences(join_lines(page))
                if 30 <= len(sentence) <= 1500
                and re.search(wanted, flat := normalise(sentence)[0])
                and not re.search(other, flat)
            ),
            None,
        )
        if place:
            quote = pages[place.page - 1][place.start : place.end]
            found.append(
                Term(
                    key=key,
                    quote=quote,
                    review_reason=SKIPPED,
                    page=place.page,
                    start=place.start,
                    end=place.end,
                )
            )
    return found
