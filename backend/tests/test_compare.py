import pytest
from app.compare import compare, duration
from app.models import Document, Term


def document(name, review=(), **terms):
    return Document(
        id=name,
        counterparty=name,
        terms=[
            Term(
                key=key,
                number=value,
                currency="INR" if key.endswith(("fee", "cap")) else None,
                quote="q",
                page=1,
                review_reason="check" if key in review else None,
            )
            for key, value in terms.items()
        ],
    )


CUSTOMER = {
    "uptime_percent": 99.9, "credit_percent": 10, "monthly_fee": 1_000_000,
    "breach_notice_hours": 24, "payment_days": 60, "exit_notice_days": 30,
    "liability_cap": 5_000_000,
}  # fmt: skip
VENDOR = {
    "uptime_percent": 99.5, "monthly_fee": 200_000, "breach_notice_hours": 72,
    "payment_days": 30, "exit_notice_days": 90, "liability_cap": 500_000,
}  # fmt: skip


def check(name, customer=None, vendor=None, review=()):
    return compare(
        name,
        document("Meridian", review, **{**CUSTOMER, **(customer or {})}),
        document("Nimbus", **{**VENDOR, **(vendor or {})}),
    )


@pytest.mark.parametrize(
    ("name", "amount"),
    [
        ("uptime", "₹1,00,000"),
        ("breach", None),
        ("payment", "₹2,00,000"),
        ("exit", "₹4,00,000"),
        ("liability", "₹45,00,000"),
    ],
)
def test_every_gap_in_the_main_example(name, amount):
    found = check(name)
    assert (found.status, found.amount) == ("gap", amount)
    assert found.fix


def test_uptime_window_is_exact():
    assert "between 43 minutes and 3 hours 36 minutes" in check("uptime").impact
    assert duration(60) == "1 hour"


@pytest.mark.parametrize(
    ("name", "key"),
    [
        ("uptime", "uptime_percent"),
        ("breach", "breach_notice_hours"),
        ("payment", "payment_days"),
        ("exit", "exit_notice_days"),
        ("liability", "liability_cap"),
    ],
)
def test_equal_promises_hold(name, key):
    found = check(name, vendor={key: CUSTOMER[key]})
    assert (found.status, found.amount, found.fix) == ("holds", None, None)


def test_annual_vendor_fee_is_spread_over_the_year():
    vendor = document("V", exit_notice_days=90, annual_fee=1_200_000)
    found = compare("exit", document("C", **CUSTOMER), vendor)
    assert found.amount == "₹2,00,000"


def test_gap_without_a_known_fee_has_no_invented_amount():
    found = compare("uptime", document("C", uptime_percent=99.9), document("V", uptime_percent=99))
    assert (found.status, found.amount) == ("gap", None)


def test_missing_and_unproven_values_are_never_called_safe():
    empty = document("V")
    for name in ("uptime", "breach", "payment", "exit", "liability"):
        assert compare(name, document("C", **CUSTOMER), empty).status == "unknown"
    assert check("uptime", review=("uptime_percent",)).status == "unknown"
    assert compare("liability", empty, document("V", **VENDOR)).status == "unknown"


def test_promise_the_customer_contract_does_not_make():
    assert compare("uptime", document("C"), document("V", **VENDOR)).status == "holds"


def test_different_currencies_are_not_compared():
    customer, vendor = document("C", **CUSTOMER), document("V", **VENDOR)
    vendor.terms[-1].currency = "USD"
    assert compare("liability", customer, vendor).status == "unknown"
