"""Rules learned from reading real contracts: lengths of time, and terms the AI did not mention."""

import pytest
from app import ai
from app.quotes import lengths_in, problem_with
from app.reading import check
from app.second_look import SKIPPED, second_look


def claim(key, quote, **value):
    return ai.Claim(key=key, quote=quote, page=1, **value)


@pytest.mark.parametrize(
    ("text", "unit", "expected"),
    [
        ("a term of ten (10) years", "months", {120}),
        ("successive one-year terms", "months", {12}),
        ("twenty-four (24) months", "months", {24}),
        ("upon two weeks notice", "days", {14}),
        ("within ten (10) calendar days", "days", {10}),
        ("within two days", "hours", {48}),
        ("three months notice", "days", set()),
        ("signed in the year 2020", "months", set()),
    ],
)
def test_lengths_of_time_are_converted_only_when_exact(text, unit, expected):
    assert lengths_in(text, unit) == expected


def problem(unit, quote, number):
    return problem_with(
        "number", unit, quote, text=None, number=number, date_value=None, currency=None
    )


def test_years_prove_months_but_months_do_not_prove_days():
    assert problem("months", "The term shall be ten (10) years.", 120) is None
    assert problem("months", "The term shall be ten (10) years.", 60)
    assert "in months" in problem("days", "on three months prior written notice", 90)


def test_length_worked_out_from_two_dates_is_dropped():
    line = "This Agreement starts on 1 February 2027 and expires on 31 January 2028."
    terms = check(
        [claim("expiry_date", line, date="2028-01-31"), claim("term_months", line, number=12)],
        [line],
    )
    assert [term.key for term in terms] == ["expiry_date"]


def test_a_sentence_without_a_value_does_not_contradict_one_that_has_it():
    page = (
        "Total liability shall not exceed INR 500000.\n\n"
        "Neither party is liable for indirect damages of any kind."
    )
    terms = check(
        [
            claim(
                "liability_cap",
                "Total liability shall not exceed INR 500000.",
                number=500000,
                currency="INR",
            ),
            claim("liability_cap", "Neither party is liable for indirect damages of any kind."),
        ],
        [page],
    )
    assert terms[0].review_reason is None
    assert terms[1].review_reason


def test_force_majeure_is_not_a_way_to_leave_without_a_reason():
    line = (
        "Each party may terminate if a Force Majeure Event continues for more than ten (10) days."
    )
    [term] = check([claim("exit_notice_days", line, number=10)], [line])
    assert "force majeure" in term.review_reason


CONTRACT = """1. Term
This Agreement shall remain in force until ended by either party as set out below.

2. Leaving
Either party may terminate this Agreement at any time upon written notice to the other.

3. Limits
In no event shall the Supplier be liable for consequential damages of any kind."""


def test_second_look_hands_over_what_the_ai_skipped():
    found = second_look([], [CONTRACT])
    assert [term.key for term in found] == ["expiry_date", "exit_notice_days", "liability_cap"]
    for term in found:
        assert term.review_reason == SKIPPED
        assert term.number is None and term.date_value is None
        assert term.quote == CONTRACT[term.start : term.end]


def test_second_look_is_quiet_when_the_ai_did_its_job():
    line = "Either party may terminate this Agreement at any time upon written notice to the other."
    terms = check([claim("exit_notice_days", line)], [CONTRACT])
    assert "exit_notice_days" not in [term.key for term in second_look(terms, [CONTRACT])]


@pytest.mark.parametrize(
    "line",
    [
        "Either party may terminate this Agreement upon written notice of a material breach.",
        "The Subscriber may not terminate this Agreement at any time during a term.",
        "The Supplier shall keep liability insurance with limits that exceed INR 500000.",
    ],
)
def test_second_look_ignores_sentences_about_something_else(line):
    assert second_look([], [line]) == []
