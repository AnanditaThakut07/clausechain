"""Keep AI replies for a week, so the same request never uses the free AI limit twice.

The key is a fingerprint of the whole request, contracts included, so a reply is only found again
by someone who sends exactly the same text. Replies are checked every time they are used.
"""

import hashlib
import json
import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete
from sqlalchemy.exc import SQLAlchemyError

from .config import settings
from .db import SessionLocal
from .models import SavedReading

log = logging.getLogger("clausechain.ai")

_MARK = "reply:"
_KEEP = timedelta(days=7)


def remembered(request: list, make: Callable[[], dict]) -> dict:
    """Return the saved reply to this request, or make one and save it."""
    if not settings.keep_replies:
        return make()
    text = json.dumps(request, sort_keys=True, ensure_ascii=False)
    key = _MARK + hashlib.sha256(text.encode()).hexdigest()
    oldest = datetime.now(UTC) - _KEEP
    # Saving is a convenience. If the database refuses, the AI is asked as usual.
    try:
        with SessionLocal() as db:
            saved = db.get(SavedReading, key)
            if saved and saved.created_at.replace(tzinfo=UTC) > oldest:
                return saved.answer
    except SQLAlchemyError as error:
        log.warning("Saved replies cannot be read: %s", type(error).__name__)
    reply = make()
    try:
        with SessionLocal() as db:
            db.execute(
                delete(SavedReading).where(
                    SavedReading.key.startswith(_MARK), SavedReading.created_at < oldest
                )
            )
            db.merge(SavedReading(key=key, reader="saved", answer=reply))
            db.commit()
    except SQLAlchemyError as error:
        log.warning("The reply was not saved: %s", type(error).__name__)
    return reply
