"""Check what a reader claims against the contract itself. No AI is used here.

A quote must appear in the contract word for word, and the value must appear in the
quote. Anything else is sent to a person, with the reason.
"""

import contextlib
import re
import unicodedata
from dataclasses import dataclass
from datetime import date

_SAME = str.maketrans("“”‘’–—‑−", "\"\"''----")
_INVISIBLE = {"\u00ad", "\u200b", "\ufeff", "\x02", "\ufffe"}
_MIN_QUOTE = 8


@dataclass(frozen=True)
class Found:
    page: int
    start: int
    end: int


def normalise(text: str) -> tuple[str, list[int]]:
    """Flatten spacing and typography, remembering where each character came from."""
    out: list[str] = []
    origin: list[int] = []
    for index, raw in enumerate(text):
        if raw in _INVISIBLE:
            continue
        for char in unicodedata.normalize("NFKC", raw.translate(_SAME)).lower():
            if char.isspace():
                # A line break after a hyphen splits one word, so the space is dropped.
                if not out or out[-1] in " -":
                    continue
                char = " "
            out.append(char)
            origin.append(index)
    return "".join(out), origin


def locate(quote: str, pages: list[str], hint: int | None = None) -> Found | None:
    needle = normalise(quote)[0].strip()
    if len(needle) < _MIN_QUOTE:
        return None
    order = sorted(range(1, len(pages) + 1), key=lambda number: number != hint)
    for number in order:
        haystack, origin = normalise(pages[number - 1])
        at = haystack.find(needle)
        if at >= 0:
            return Found(number, origin[at], origin[at + len(needle) - 1] + 1)
    return None


# "2.1 The", "(a) ", "3) " and bullets start a new clause. "2026 (the" and "30 days" do not.
_NEW_ITEM = re.compile(r"\s*(?:\d+(?:\.\d+)+\s|\d{1,2}[.)]\s|\([a-z\d]{1,4}\)\s|[•●▪]\s)", re.I)
_MAX_SENTENCE = 700


def join_lines(text: str) -> str:
    """Undo the line breaks of the printed page, so that a sentence is in one piece.

    A break is a wrap when the line before it is nearly full and the next one does not start
    a new clause. Each break becomes one space, so every character keeps its position.
    """
    lines = text.split("\n")
    full = 0.75 * max(len(line) for line in lines)
    out = lines[0]
    for before, line in zip(lines, lines[1:], strict=False):
        wrapped = len(before) >= full and line.strip() and not _NEW_ITEM.match(line)
        out += (" " if wrapped else "\n") + line
    return out


def sentence_around(found: Found, pages: list[str]) -> tuple[str, Found]:
    """Widen a quote that stops early to the full sentence printed in the contract."""
    text = join_lines(pages[found.page - 1])
    stops = [0, *(match.end() for match in re.finditer(r"\n|(?<=[.;])\s", text)), len(text)]
    start = max(stop for stop in stops if stop <= found.start)
    end = min(stop for stop in stops if stop >= found.end)
    wide = text[start:end]
    if len(wide) > _MAX_SENTENCE:
        return text[found.start : found.end], found
    start += len(wide) - len(wide.lstrip())
    wide = wide.strip()
    return wide, Found(found.page, start, start + len(wide))


_WORDS = dict(
    zip(
        [
            "one",
            "two",
            "three",
            "four",
            "five",
            "six",
            "seven",
            "eight",
            "nine",
            "ten",
            "eleven",
            "twelve",
            "thirteen",
            "fourteen",
            "fifteen",
            "sixteen",
            "seventeen",
            "eighteen",
            "nineteen",
        ],
        range(1, 20),
        strict=True,
    )
) | dict(
    zip(
        ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"],
        range(20, 100, 10),
        strict=True,
    )
)
_SCALE = {"lakh": 1e5, "lakhs": 1e5, "lac": 1e5, "crore": 1e7, "crores": 1e7, "million": 1e6}


def numbers_in(text: str) -> set[float]:
    text = normalise(text)[0]
    found: set[float] = set()
    for digits, scale in re.findall(
        r"(?<![\w.])(\d[\d,]*(?:\.\d+)?)(?:\s*(lakhs?|lac|crores?|million)\b)?", text
    ):
        value = float(digits.replace(",", ""))
        found.add(round(value * _SCALE.get(scale, 1), 4))
    for match in re.finditer(r"\b([a-z]+)(?:-([a-z]+))?\b", text):
        first, second = match.groups()
        if first in _WORDS:
            found.add(float(_WORDS[first] + _WORDS.get(second or "", 0)))
    # "₹10,00,000" has no word boundary problem, but "Rs.10,00,000" does.
    for digits in re.findall(r"rs\.\s*(\d[\d,]*)", text):
        found.add(float(digits.replace(",", "")))
    return found


# Only conversions that are always exact. Three months is not always ninety days.
_EXACT = {
    "hours": {"hour": 1, "day": 24},
    "days": {"day": 1, "week": 7},
    "months": {"month": 1, "year": 12},
}


def lengths_in(text: str, unit: str) -> set[float]:
    """Lengths of time written in the text, in the given unit: "ten (10) years" is 120 months."""
    flat = normalise(text)[0]
    found: set[float] = set()
    for name, times in _EXACT[unit].items():
        # "ten (10) years", "10 calendar years" and "one-year" all lead with the amount.
        pattern = (
            r"\b([a-z]+(?:-[a-z]+)?|\d+)(?:\s*\(\d+\)|\))?[\s-]*"
            rf"(?:(?:calendar|consecutive|full) )?{name}(?:s|ly)?\b"
        )
        for amount in re.findall(pattern, flat):
            found |= {value * times for value in numbers_in(amount.removesuffix(f"-{name}"))}
    return found


_MONTHS = {
    name: number
    for number, name in enumerate(
        ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1
    )
}
_MONTH = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"


def clause_label(text: str, start: int) -> str | None:
    """The number of the clause that a position belongs to, such as 4.1."""
    found = re.findall(r"(?:^|\n)\s*(\d{1,2}(?:\.\d{1,2})+)\s", text[: start + 8])
    return found[-1] if found else None


def unproven(text: str, evidence: str) -> bool:
    """Does the text contain a number or a date that the evidence does not?"""
    certain, unsure = dates_in(text)
    known, maybe = dates_in(evidence)
    numbers = numbers_in(text) - numbers_in(evidence)
    return bool(numbers or (certain | unsure) - known - maybe)


def dates_in(text: str) -> tuple[set[date], set[date]]:
    """Return the dates that are certain, and those such as 03/04/2027 that are not."""
    text = normalise(text)[0]
    certain: set[date] = set()
    unsure: set[date] = set()

    def add(target: set[date], year, month, day) -> None:
        with contextlib.suppress(ValueError):
            target.add(date(int(year), int(month), int(day)))

    for day, month, year in re.findall(
        rf"\b(\d{{1,2}})(?:st|nd|rd|th)?(?:\s+day\s+of)?[\s-]*{_MONTH}[\s,-]*(\d{{4}})\b", text
    ):
        add(certain, year, _MONTHS[month], day)
    for month, day, year in re.findall(
        rf"\b{_MONTH}\s*(\d{{1,2}})(?:st|nd|rd|th)?,?\s*(\d{{4}})\b", text
    ):
        add(certain, year, _MONTHS[month], day)
    for year, month, day in re.findall(r"\b(\d{4})-(\d{2})-(\d{2})\b", text):
        add(certain, year, month, day)
    for first, second, year in re.findall(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b", text):
        both = int(first) <= 12 and int(second) <= 12 and first != second
        add(unsure if both else certain, year, second, first)
        add(unsure if both else certain, year, first, second)
    return certain, unsure


_CURRENCY = {
    "INR": r"₹|\brs\b|\binr\b|rupee",
    "USD": r"\$|\busd\b|dollar",
    "EUR": r"€|\beur\b|euro",
    "GBP": r"£|\bgbp\b|pound",
}


def problem_with(
    kind: str,
    unit: str,
    quote: str,
    *,
    text: str | None,
    number: float | None,
    date_value: date | None,
    currency: str | None,
) -> str | None:
    """Say why a value is not proven by its quote, or return None if it is."""
    flat = normalise(quote)[0]
    if kind == "text":
        if not text or normalise(text)[0].strip() not in flat:
            return "This name does not appear in the quoted text."
        return None
    if kind == "date":
        if date_value is None:
            return "The contract does not give an exact date."
        certain, unsure = dates_in(quote)
        if date_value in certain:
            return None
        if date_value in unsure:
            return "This date can be read as day/month or month/day."
        return "This date does not appear in the quoted text."
    if number is None:
        return "The contract does not give an exact number."
    if unit in _EXACT and round(number, 4) in lengths_in(quote, unit):
        return None
    allowed = numbers_in(quote)
    if unit == "hours" and re.search(r"\bdays?\b", flat) and "hour" not in flat:
        allowed = {value * 24 for value in allowed}
    if round(number, 4) not in allowed:
        if unit == "days" and "month" in flat:
            return "The contract counts this in months, so the exact days are not fixed."
        return "This number does not appear in the quoted text."
    if unit in ("days", "months", "hours") and not re.search(
        rf"\b{unit[:-1]}" if unit != "hours" else r"\b(hour|day)", flat
    ):
        return f"The quoted text does not say {unit}."
    if kind == "money" and not re.search(_CURRENCY.get(currency or "", r"(?!)"), flat):
        return "The currency is not clear from the quoted text."
    return None
