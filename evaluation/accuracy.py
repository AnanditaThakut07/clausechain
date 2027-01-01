"""Measure how well ClauseChain reads real contracts, against answers marked by lawyers.

The contracts are from CUAD v1 by The Atticus Project (CC BY 4.0): 510 commercial contracts that
companies filed with the US SEC. Lawyers marked the sentences that hold the dates, the renewal
terms, the liability limit and more.

    python evaluation/accuracy.py read practice    # contracts used to improve the reader
    python evaluation/accuracy.py read test        # other contracts, used only for the score
    python evaluation/accuracy.py score test

Run it with GEMINI_API_KEY or GROQ_API_KEY set. Answers are saved, so a run can be continued.
"""

import io
import json
import random
import re
import statistics
import sys
import time
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import httpx

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "backend"))

from app import ai  # noqa: E402
from app.quotes import dates_in, join_lines, normalise  # noqa: E402
from app.reading import NOT_FOUND, check  # noqa: E402
from app.second_look import SKIPPED, second_look  # noqa: E402

SOURCE = "https://raw.githubusercontent.com/TheAtticusProject/cuad/main/data.zip"
DATA = HERE / "data" / "CUADv1.json"
SHOWN = HERE.parent / "frontend" / "src" / "accuracy.json"
SEED = 2027
SIZES = {"practice": 15, "test": 50}
SHORTEST, LONGEST = 3_000, 60_000  # characters: about one to twenty pages
PAGE = 3_000

# What ClauseChain calls a term, and what the lawyers called it.
SAME = {
    "party": ("Parties",),
    "effective_date": ("Effective Date", "Agreement Date"),
    "expiry_date": ("Expiration Date",),
    "term_months": ("Expiration Date", "Renewal Term"),
    "renewal_date": ("Renewal Term", "Expiration Date"),
    "renewal_months": ("Renewal Term",),
    "renewal_notice_days": ("Notice Period To Terminate Renewal", "Renewal Term"),
    "exit_notice_days": ("Termination For Convenience",),
    "liability_cap": ("Cap On Liability",),
}
# The questions a user has, and the terms that answer them.
QUESTIONS = {
    "Who signed it": ("Parties", ("party",)),
    "When it starts": ("Effective Date", ("effective_date",)),
    "When it ends": ("Expiration Date", ("expiry_date", "term_months", "renewal_date")),
    "How it renews": ("Renewal Term", ("renewal_months", "renewal_date", "renewal_notice_days")),
    "Notice to stop renewal": ("Notice Period To Terminate Renewal", ("renewal_notice_days",)),
    "Notice to leave early": ("Termination For Convenience", ("exit_notice_days",)),
    "Liability limit": ("Cap On Liability", ("liability_cap",)),
}


def contracts(name: str) -> list[dict]:
    if not DATA.exists():
        DATA.parent.mkdir(exist_ok=True)
        reply = httpx.get(SOURCE, follow_redirects=True, timeout=120).raise_for_status()
        with zipfile.ZipFile(io.BytesIO(reply.content)) as archive:
            DATA.write_bytes(archive.read("CUADv1.json"))
    found = []
    for item in json.loads(DATA.read_text())["data"]:
        paragraph = item["paragraphs"][0]
        text = paragraph["context"]
        if SHORTEST <= len(text) <= LONGEST:
            marks = {
                answer["id"].split("__")[-1]: [
                    (a["answer_start"], a["answer_start"] + len(a["text"]))
                    for a in answer["answers"]
                ]
                for answer in paragraph["qas"]
            }
            found.append({"title": item["title"], "text": text, "marks": marks})
    random.Random(SEED).shuffle(found)
    start = 0 if name == "practice" else SIZES["practice"]
    return found[start : start + SIZES[name]]


def split(text: str) -> tuple[list[str], list[int]]:
    """The set has no page breaks, so cut between lines. Also returns where each page starts."""
    pages, starts, at = [], [], 0
    while at < len(text):
        end = at + PAGE
        if end < len(text):
            end = max(text.rfind("\n\n", at + PAGE // 2, end), 0) or (
                max(text.rfind("\n", at + PAGE // 2, end), text.rfind(" ", at, end)) + 1 or end
            )
        pages.append(text[at:end])
        starts.append(at)
        at = end
    return pages, starts


def read(name: str) -> None:
    folder = HERE / "answers" / name
    folder.mkdir(parents=True, exist_ok=True)

    def one(numbered: tuple[int, dict]) -> None:
        number, contract = numbered
        path = folder / f"{number:02}.json"
        if path.exists():
            return
        pages, _ = split(contract["text"])
        for wait in (5, 20, 40, None):
            began = time.monotonic()
            try:
                who, answer = ai.read(pages)
            except ai.AiUnavailable as error:
                if wait is None:
                    print(number, "FAILED", error)
                    return
                time.sleep(wait)
                continue
            seconds = round(time.monotonic() - began, 1)
            saved = {"title": contract["title"], "reader": who, "seconds": seconds}
            saved["answer"] = answer.model_dump(mode="json")
            path.write_text(json.dumps(saved, indent=1, ensure_ascii=False))
            print(number, who, f"{seconds}s", contract["title"][:60], flush=True)
            return

    with ThreadPoolExecutor(3) as pool:
        list(pool.map(one, enumerate(contracts(name))))


def _words(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", normalise(text)[0].lower()).strip()


def overlaps(term, contract: dict, starts: list[int]) -> list[tuple[int, int]]:
    """The marked words that this fact's quote touches."""
    begin, end = starts[term.page - 1] + term.start, starts[term.page - 1] + term.end
    marks = [mark for label in SAME[term.key] for mark in contract["marks"][label]]
    return [(a, b) for a, b in marks if a < end and b > begin]


def agrees(term, contract: dict, starts: list[int]) -> bool:
    """Is this fact in the words the lawyers marked, with the same value?"""
    text = contract["text"]
    if term.key == "party":
        wanted = _words(term.text or "")
        marks = contract["marks"]["Parties"]
        return any(wanted and wanted in _words(text[a:b]) for a, b in marks) or any(
            (marked := _words(text[a:b])) and len(marked) > 5 and marked in wanted for a, b in marks
        )
    near = overlaps(term, contract, starts)
    if not near:
        return False
    # check() has already proven numbers against the quote. Dates can be read two ways, so they
    # are compared with the marked words as well.
    if term.date_value:
        certain, unsure = dates_in(join_lines(" ".join(text[a:b] for a, b in near)))
        return term.date_value in certain | unsure
    return term.number is not None


def score(name: str) -> dict:
    shown, right, asked, found, person = (Counter() for _ in range(5))
    added = flagged = invented = claims = read_count = 0
    seconds, misses, wrong = [], [], []
    everything = contracts(name)
    for number, contract in enumerate(everything):
        path = HERE / "answers" / name / f"{number:02}.json"
        if not path.exists():
            continue
        saved = json.loads(path.read_text())
        assert saved["title"] == contract["title"]
        read_count += 1
        seconds.append(saved["seconds"])
        pages, starts = split(contract["text"])
        terms = check(ai.Answer.model_validate(saved["answer"]).terms, pages)
        claims += len(terms)
        extra = second_look(terms, pages)
        added += len(extra)
        terms += extra
        good: set[str] = set()
        handed: set[str] = set()
        for term in terms:
            invented += term.review_reason == NOT_FOUND
            flagged += bool(term.review_reason)
            if term.key not in SAME:
                continue
            if term.review_reason:
                if term.page and overlaps(term, contract, starts):
                    handed.add(term.key)
                elif term.review_reason == SKIPPED:
                    wrong.append((number, "SECOND LOOK", term.key, " ".join(term.quote.split())))
                continue
            shown[term.key] += 1
            if agrees(term, contract, starts):
                right[term.key] += 1
                good.add(term.key)
            else:
                value = term.text or term.number or term.date_value
                wrong.append((number, term.key, str(value), " ".join(term.quote.split())))
        for question, (label, keys) in QUESTIONS.items():
            if contract["marks"][label]:
                asked[question] += 1
                if good & set(keys):
                    found[question] += 1
                elif handed & set(keys):
                    person[question] += 1
                else:
                    a, b = contract["marks"][label][0]
                    words = " ".join(contract["text"][a:b].split())
                    given = [
                        (t.key, str(t.number or t.date_value or t.text), t.review_reason)
                        for t in terms
                        if t.key in keys
                    ]
                    misses.append((number, question, words, given))
    return {
        "set": name,
        "contracts": read_count,
        "of": len(everything),
        "median_characters": round(statistics.median(len(c["text"]) for c in everything)),
        "median_seconds": statistics.median(seconds),
        "facts_from_ai": claims,
        "quotes_not_in_contract": invented,
        "sent_to_a_person": flagged,
        "found_by_second_look": added,
        "shown": dict(shown),
        "right": dict(right),
        "asked": dict(asked),
        "found": dict(found),
        "shown_to_a_person": dict(person),
        "date": date.today().isoformat(),
        "wrong": wrong,
        "misses": misses,
    }


if __name__ == "__main__":
    action, chosen = sys.argv[1], sys.argv[2]
    if action == "read":
        read(chosen)
    else:
        result = score(chosen)
        if "--details" in sys.argv:
            for kind in ("wrong", "misses"):
                print(f"\n{kind.upper()}")
                for row in result[kind]:
                    print("-", *(str(cell)[:260] for cell in row), sep=" | ")
        rows = {key: value for key, value in result.items() if key not in ("wrong", "misses")}
        if chosen == "test":
            # The front page shows this file, so the numbers there are always the measured ones.
            SHOWN.write_text(json.dumps(rows, indent=1) + "\n")
        print(json.dumps(rows, indent=1))
