"""Mock-exam time authority (BR-311 / CR-31 / ST-302).

The server owns the hard deadline. The client countdown is display only.

Three phases for a timed exam:

1. answering window: ``now <= deadline_at``;
2. grace: ``deadline_at < now <= deadline_at + grace_seconds`` — only answer
   payloads *produced before the deadline* may still be synced; new answers,
   edits and flags are refused;
3. collection: ``now > deadline_at + grace_seconds`` — the server finalises the
   paper from the answers it already holds, whether or not a page is open.

An untimed exam has no deadline, no grace and no automatic collection. It only
becomes expired after a long inactivity period; the learner must still choose
to submit or abandon (it is never auto-graded).

``is_expired`` is derived, never persisted (ST-302).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

DEFAULT_GRACE_SECONDS = 60
DEFAULT_INACTIVITY_DAYS = 30


def parse_time(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=timezone.utc)


def effective_deadline(session: dict) -> datetime | None:
    """The server-held hard deadline, or ``None`` for an untimed exam.

    New sessions persist ``deadline_at``. Legacy active timed rows predate the
    column, so their deadline is derived once from the original start time.
    """
    if str(session.get("mode") or "").upper() != "EXAM":
        return None
    stored = parse_time(session.get("deadline_at"))
    if stored is not None:
        return stored
    try:
        limit_minutes = int(session.get("time_limit") or 0)
    except (TypeError, ValueError):
        return None
    if limit_minutes <= 0:
        return None
    created = parse_time(session.get("created_at"))
    if created is None:
        return None
    return created + timedelta(minutes=limit_minutes)


def grace_seconds(session: dict) -> int:
    try:
        value = int(session.get("grace_seconds"))
    except (TypeError, ValueError):
        return DEFAULT_GRACE_SECONDS
    return max(0, value)


def grace_ends_at(session: dict) -> datetime | None:
    deadline = effective_deadline(session)
    if deadline is None:
        return None
    return deadline + timedelta(seconds=grace_seconds(session))


def is_timed(session: dict) -> bool:
    return effective_deadline(session) is not None


def is_expired(session: dict, now: datetime | None = None) -> bool:
    """Whether the exam no longer accepts new answering activity.

    Timed: after the deadline plus grace. Untimed: after the inactivity window.
    ``is_expired`` is not a terminal state (ST-302): explicit completion and
    report reads stay available.
    """
    if session.get("mode") != "EXAM":
        return False
    now = now or datetime.now(timezone.utc)
    deadline = effective_deadline(session)
    if deadline is not None:
        return now > deadline + timedelta(seconds=grace_seconds(session))
    return untimed_inactive(session, now)


def in_grace(session: dict, now: datetime | None = None) -> bool:
    if session.get("mode") != "EXAM":
        return False
    deadline = effective_deadline(session)
    if deadline is None:
        return False
    now = now or datetime.now(timezone.utc)
    return deadline < now <= deadline + timedelta(seconds=grace_seconds(session))


def untimed_inactive(session: dict, now: datetime | None = None) -> bool:
    """Long-inactivity expiry for an untimed exam (default 30 days)."""
    if str(session.get("mode") or "").upper() != "EXAM" or effective_deadline(session) is not None:
        return False
    try:
        days = int(session.get("inactivity_days") or DEFAULT_INACTIVITY_DAYS)
    except (TypeError, ValueError):
        days = DEFAULT_INACTIVITY_DAYS
    if days <= 0:
        return False
    last_activity = parse_time(session.get("updated_at")) or parse_time(session.get("created_at"))
    if last_activity is None:
        return False
    now = now or datetime.now(timezone.utc)
    return now - last_activity > timedelta(days=days)


def remaining_seconds(session: dict, now: datetime | None = None) -> int | None:
    deadline = effective_deadline(session)
    if deadline is None:
        return None
    now = now or datetime.now(timezone.utc)
    return max(0, int((deadline - now).total_seconds()))


def answer_time(value: Any, answer_times: dict | None = None, question_id: str | None = None) -> datetime | None:
    """The time an answer payload was produced, as *client evidence*.

    EasyExam is a personal study tool: this timestamp is not a security proof
    and is never presented as one. It only decides whether an answer sync that
    arrives during grace belongs to the answering window.
    """
    raw = None
    if isinstance(value, dict):
        raw = value.get("answered_at") or value.get("saved_at") or value.get("produced_at")
    if raw is None and answer_times and question_id:
        raw = answer_times.get(question_id)
    return parse_time(raw)


def answer_is_in_window(
    value: Any,
    *,
    session: dict,
    existing_value: Any = None,
    answer_times: dict | None = None,
    question_id: str | None = None,
    now: datetime | None = None,
) -> bool:
    """Whether this answer may be written in the current phase.

    - answering window: anything;
    - grace: an unchanged re-sync, or a payload explicitly stamped at/before
      the deadline (client evidence);
    - collection: nothing.
    """
    now = now or datetime.now(timezone.utc)
    deadline = effective_deadline(session)
    if deadline is None:
        # Untimed: answering stays open until the long-inactivity expiry, and
        # even then only an explicit submit/abandon may finalise it.
        return not untimed_inactive(session, now)
    if now <= deadline:
        return True
    if now > deadline + timedelta(seconds=grace_seconds(session)):
        return False
    if _same_answer(value, existing_value):
        return True
    produced = answer_time(value, answer_times, question_id)
    return produced is not None and produced <= deadline


def _raw(value: Any) -> Any:
    if isinstance(value, dict):
        return value.get("user_answer", value.get("answer"))
    return value


def _blank(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    if isinstance(value, (list, tuple, set, dict)):
        return len(value) == 0
    return False


def _same_answer(left: Any, right: Any) -> bool:
    left_raw, right_raw = _raw(left), _raw(right)
    if _blank(left_raw) and _blank(right_raw):
        return True
    if isinstance(left_raw, (list, tuple, set)) or isinstance(right_raw, (list, tuple, set)):
        def norm(v):
            items = v if isinstance(v, (list, tuple, set)) else [v]
            return tuple(sorted(str(x).strip().upper() for x in items if x is not None))
        return norm(left_raw) == norm(right_raw)
    return str(left_raw).strip().upper() == str(right_raw).strip().upper()
