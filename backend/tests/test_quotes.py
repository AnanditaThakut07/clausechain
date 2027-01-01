from datetime import date

import pytest
from app.quotes import (
    dates_in,
    join_lines,
    locate,
    normalise,
    numbers_in,
    problem_with,
    sentence_around,
)

PAGES = [
    "1. Term\nThis Agreement ends on 30 June 2027.",
    "The Supplier’s total liability shall\nnot exceed ₹5,00,000 in any non-\nrenewal year.",
]


def prove(kind="number", unit="days", quote="", text=None, number=None, day=None, currency=None):
    return problem_with(
        kind, unit, quote, text=text, number=number, date_value=day, currency=currency
    )


def test_quote_is_found_across_line_breaks_and_curly_quotes():
    found = locate("The Supplier's total liability shall not exceed ₹5,00,000", PAGES, 2)
    assert found.page == 2
    assert PAGES[1][found.start : found.end].endswith("₹5,00,000")


def test_wrong_page_number_is_corrected():
    assert locate("ends on 30 June 2027", PAGES, 2).page == 1


@pytest.mark.parametrize(
    "quote", ["ends on 30 June 2028", "total liability ... ₹5,00,000", "2027", ""]
)
def test_changed_shortened_or_tiny_quotes_are_rejected(quote):
    assert locate(quote, PAGES) is None


def test_hyphen_at_line_end_still_matches():
    assert locate("in any non-renewal year", PAGES)


def test_normalise_keeps_positions():
    text, origin = normalise("a  “b”")
    assert text == 'a "b"'
    assert [origin[0], origin[2], origin[-1]] == [0, 3, 5]


@pytest.mark.parametrize(
    ("text", "value"),
    [
        ("₹10,00,000", 1_000_000),
        ("Rs.2,50,000", 250_000),
        ("Rs 50 lakh", 5_000_000),
        ("1.5 crore", 15_000_000),
        ("99.95%", 99.95),
        ("thirty (30) days", 30),
        ("forty-five days", 45),
        ("$1,250,000", 1_250_000),
    ],
)
def test_numbers(text, value):
    assert value in numbers_in(text)


def test_number_is_not_read_from_inside_another():
    assert 5 not in numbers_in("99.5%")
    assert 99 not in numbers_in("99.5%")


@pytest.mark.parametrize(
    "text",
    ["9 January 2027", "9th day of January, 2027", "January 9, 2027", "2027-01-09", "9-Jan-2027"],
)
def test_dates(text):
    assert dates_in(text) == ({date(2027, 1, 9)}, set())


def test_ambiguous_date_is_sent_to_a_person():
    reason = prove("date", "", "ends on 03/04/2027", day=date(2027, 4, 3))
    assert "day/month or month/day" in reason
    assert prove("date", "", "ends on 25/04/2027", day=date(2027, 4, 25)) is None


def test_number_must_be_in_the_quote():
    assert prove(quote="within 30 days of receipt", number=30) is None
    assert prove(quote="within 30 days of receipt", number=45)
    assert prove(quote="within a reasonable time")


def test_unit_must_be_in_the_quote():
    assert prove(quote="by giving 3 months' notice", number=3)


def test_breach_notice_given_in_days_is_converted():
    assert prove("number", "hours", "notify within 3 days", number=72) is None
    assert prove("number", "hours", "notify within 72 hours", number=1728)


def test_currency_must_be_clear():
    assert prove("money", "", "a fee of ₹5,000", number=5000, currency="INR") is None
    assert prove("money", "", "a fee of $5,000", number=5000, currency="INR")
    assert prove("money", "", "a fee of 5,000", number=5000)


def test_party_must_be_in_the_quote():
    assert prove("text", "", "between Acme LLP and Zed Ltd", text="Acme LLP") is None
    assert prove("text", "", "between Acme LLP and Zed Ltd", text="Acme Limited")


WRAPPED = [
    "2. Security\n"
    "2.1 The Provider shall notify the Customer of any personal data breach affecting the\n"
    "Customer's data within 24 hours of becoming aware of it. It shall help the Customer for\n"
    "90 days.\n"
    "2.2 The Provider shall keep a log for 12 months."
]


def test_printed_lines_are_joined_but_clauses_are_not():
    joined = join_lines(WRAPPED[0])
    assert len(joined) == len(WRAPPED[0])
    assert joined.split("\n")[0] == "2. Security" and len(joined.split("\n")) == 3
    assert "Customer for 90 days." in joined


def test_a_quote_cut_at_the_line_end_grows_to_its_own_sentence_only():
    found = locate("any personal data breach affecting the", WRAPPED)
    sentence, place = sentence_around(found, WRAPPED)
    assert sentence.startswith("2.1 The Provider") and sentence.endswith("becoming aware of it.")
    assert locate(sentence, WRAPPED) == place
    assert numbers_in(sentence) & {24.0, 90.0, 12.0} == {24.0}
