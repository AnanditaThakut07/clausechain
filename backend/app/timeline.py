"""Work out the dates that matter from proven terms. Plain date arithmetic, no AI."""

import calendar
import re
from datetime import UTC, date, datetime, timedelta, timezone

from .models import Document, Term
from .schemas import TimelineEvent

ALERT_DAYS = (30, 14, 7, 1)

ONE_DAY = timedelta(days=1)


def today_in_india() -> date:
    return datetime.now(UTC).astimezone(timezone(timedelta(hours=5, minutes=30))).date()


def add_months(day: date, months: int) -> date:
    years, month = divmod(day.month - 1 + months, 12)
    year, month = day.year + years, month + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def show(day: date) -> str:
    return f"{day.day} {day:%B %Y}"


def needs_attention(kind: str, day: date, today: date) -> bool:
    return kind in ("notice", "end", "claim") and 0 <= (day - today).days <= max(ALERT_DAYS)


def events_for(document: Document, today: date) -> list[TimelineEvent]:
    # A term that still needs a person to check it must not drive a deadline.
    terms: dict[str, Term] = {term.key: term for term in document.terms if not term.review_reason}
    name = document.counterparty
    choices = {choice.deadline: choice.choice for choice in document.renewal_choices}
    events: list[TimelineEvent] = []

    def add(kind: str, day: date, title: str, why: str, source: Term) -> None:
        events.append(
            TimelineEvent(
                document_id=document.id,
                kind=kind,
                date=day,
                title=title,
                why=why,
                term=source.key,
                quote=source.quote,
                page=source.page,
                choice=choices.get(day) if kind == "notice" else None,
                alert=needs_attention(kind, day, today)
                and not (kind == "notice" and day in choices),
            )
        )

    start, expiry = terms.get("effective_date"), terms.get("expiry_date")
    length, renewal = terms.get("term_months"), terms.get("renewal_date")
    period, notice = terms.get("renewal_months"), terms.get("renewal_notice_days")

    if start:
        add("start", start.date_value, f"{name} starts", "The contract takes effect.", start)

    # Find the last day of the current term, and the term that proves it.
    if expiry:
        last_day, source = expiry.date_value, expiry
    elif renewal:
        last_day, source = renewal.date_value - ONE_DAY, renewal
    elif start and length:
        last_day = add_months(start.date_value, int(length.number)) - ONE_DAY
        source = length
    else:
        return events

    renews = bool(renewal or period)
    rolled = False
    while period and period.number >= 1 and last_day < today:
        last_day = add_months(last_day + ONE_DAY, int(period.number)) - ONE_DAY
        rolled = True
    renews_on = last_day + ONE_DAY if rolled or not renewal else renewal.date_value
    assumed = " This assumes it renewed at the end of its earlier term." if rolled else ""

    if not renews:
        add("end", last_day, f"{name} ends", "This is the last day of the contract.", source)
        return events

    if notice:
        # Contracts count back from either the last day or the renewal day.
        from_end = re.search(r"expir|end of|ends", notice.quote, re.I) and not re.search(
            r"before the renewal", notice.quote, re.I
        )
        base = last_day if from_end else renews_on
        days = int(notice.number)
        add(
            "notice",
            base - timedelta(days=days),
            f"Last day to stop {name} renewing",
            f"{days} days before {show(base)}.{assumed}",
            notice,
        )
    how = f"Renews by itself for {int(period.number)} months" if period else "Renews by itself"
    add(
        "renewal",
        renews_on,
        f"{name} renews",
        f"{how} unless someone gives notice in time.{assumed}",
        renewal or period,
    )
    return events


def _escape(text: str) -> str:
    return re.sub(r"([\\\\;,])", r"\\\1", text).replace("\n", "\\n")


def _fold(line: str) -> str:
    """Calendar files limit lines to 75 bytes; longer ones continue after a space."""
    parts, current = [], ""
    for char in line:
        if len((current + char).encode()) > 73:
            parts.append(current)
            current = ""
        current += char
    return "\r\n ".join([*parts, current])


def calendar_file(events: list[TimelineEvent]) -> str:
    """An .ics file with reminders, so alerts arrive even when ClauseChain is closed."""
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ClauseChain//Contract dates//EN"]
    for event in events:
        lines += [
            "BEGIN:VEVENT",
            f"UID:{event.claim_id or event.document_id}-{event.kind}@clausechain",
            f"DTSTAMP:{stamp}",
            f"DTSTART;VALUE=DATE:{event.date:%Y%m%d}",
            f"DTEND;VALUE=DATE:{event.date + ONE_DAY:%Y%m%d}",
            f"SUMMARY:{_escape(event.title)}",
            f"DESCRIPTION:{_escape(f'{event.why} Contract wording: {event.quote}')}",
            "TRANSP:TRANSPARENT",
        ]
        if event.kind in ("notice", "end", "claim") and not event.choice:
            for days in ALERT_DAYS:
                lines += [
                    "BEGIN:VALARM",
                    "ACTION:DISPLAY",
                    f"DESCRIPTION:{_escape(event.title)}",
                    # 9 AM, this many days before. The event itself starts at midnight.
                    f"TRIGGER:-P{days - 1}DT15H",
                    "END:VALARM",
                ]
        lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    return "\r\n".join(map(_fold, lines)) + "\r\n"
