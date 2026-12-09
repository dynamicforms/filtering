"""Relative values of `date`, `datetime` and `time` conditions (§2.3): seconds from the moment of filtering."""

import datetime as dt
import time

from typing import Any
from zoneinfo import ZoneInfo

from ..periods import DAY_MS, EPOCH_ORDINAL, MAX_ORDINAL, NEG_INF, POS_INF, zone_offset
from .duration import format_duration, read_magnitude, whole_seconds

RELATIVE_KINDS = frozenset({"date", "datetime", "time"})

_EPOCH = dt.datetime(1970, 1, 1, tzinfo=dt.UTC)
_FIRST_MS = (1 - EPOCH_ORDINAL) * DAY_MS
_LAST_MS = (MAX_ORDINAL + 1 - EPOCH_ORDINAL) * DAY_MS - 1


def is_relative(value: Any) -> bool:
    """Whether `value` is a relative value: `{"relative": n}` with an integral number `n`, |n| ≤ 2⁵³ − 1."""
    return isinstance(value, dict) and value.keys() == {"relative"} and whole_seconds(value["relative"]) is not None


def relative_seconds(value: dict[str, Any]) -> int:
    """The seconds of a relative value as an int (`{"relative": -60.0}` → -60)."""
    return whole_seconds(value["relative"])  # type: ignore[return-value]


def needs_relative_zone(condition: dict[str, Any]) -> bool:
    """Whether `condition` has a relative value of a kind that reads one, so the record needs a zone."""
    return condition.get("kind") in RELATIVE_KINDS and is_relative(condition.get("value"))


def read_relative(text: str, decimal: str) -> dict[str, int] | None:
    """The relative value of `+` or `-` followed by a duration text form (§5.5, without a bare number), or None."""
    if not text or text[0] not in "+-":
        return None
    seconds = read_magnitude(text[1:], decimal)
    if seconds is None:
        return None
    return {"relative": -seconds if text[0] == "-" else seconds}


def format_relative(value: dict[str, Any]) -> str:
    """A relative value as its sign and the shortest unit sequence (`+30min`, `-7d`, `+0s`)."""
    seconds = relative_seconds(value)
    return ("-" if seconds < 0 else "+") + format_duration(abs(seconds))


def epoch_ms(now: dt.datetime) -> int:
    """Epoch milliseconds of an aware `datetime`; raises `ValueError` for a naive one."""
    if now.utcoffset() is None:
        raise ValueError("now must be an aware datetime")
    return (now - _EPOCH) // dt.timedelta(milliseconds=1)


def now_of(context: Any) -> int:
    """The moment of filtering of `context` in epoch milliseconds: the executor's `now`, else the current time."""
    now = getattr(context, "now", None)
    return time.time_ns() // 1_000_000 if now is None else now


def _clamp(ms: int) -> int:
    return min(max(ms, _FIRST_MS), _LAST_MS)


def relative_instant(value: dict[str, Any], now: int) -> int:
    """The instant `now + value` in epoch milliseconds, clamped to 0001-01-01T00:00Z … 9999-12-31T23:59:59.999Z."""
    return _clamp(now + relative_seconds(value) * 1000)


def relative_wall(value: dict[str, Any], now: int, zone: ZoneInfo) -> int:
    """The wall-clock time of `now` in `zone` plus `value`, in wall-clock milliseconds (days since 1970-01-01 × day +
    time of day), clamped to 0001-01-01T00:00 … 9999-12-31T23:59:59.999. A day of wall-clock time is always 86 400 s,
    so `-1d` is the previous calendar day also across a DST change."""
    return _clamp(now + zone_offset(now, zone) + relative_seconds(value) * 1000)


def relative_instant_bounds(value: dict[str, Any], now: int) -> tuple[float, float]:
    """`[start, end)` of a relative `datetime` value: the millisecond of `now + value`; −∞ for a start at
    0001-01-01T00:00Z, +∞ for an end after 9999-12-31T23:59:59.999Z."""
    instant = relative_instant(value, now)
    return (NEG_INF if instant <= _FIRST_MS else instant), (POS_INF if instant >= _LAST_MS else instant + 1)


def relative_day_bounds(value: dict[str, Any], now: int, zone: ZoneInfo) -> tuple[int, int]:
    """`[start, end)` as day ordinals of a relative `date` value: the day of `relative_wall`."""
    day = relative_wall(value, now, zone) // DAY_MS + EPOCH_ORDINAL
    return day, day + 1


def relative_time_bounds(value: dict[str, Any], now: int, zone: ZoneInfo) -> tuple[int, int]:
    """`[start, end)` in milliseconds since midnight of a relative `time` value: the time of day of `now + value`."""
    instant = relative_instant(value, now)
    start = (instant + zone_offset(instant, zone)) % DAY_MS
    return start, start + 1
