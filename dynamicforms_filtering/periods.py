"""Date and time periods (§4.3, §4.4), instants in a zone (FLT-MCH-012) and the row values that carry them."""

import datetime as dt
import json
import re

from functools import cache, lru_cache
from importlib.resources import files
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .conventions import LocaleConventions

MAX_ORDINAL = dt.date.max.toordinal()
EPOCH_ORDINAL = dt.date(1970, 1, 1).toordinal()
DAY_MS = 86_400_000
NEG_INF = float("-inf")
POS_INF = float("inf")

_YEAR = re.compile(r"([0-9]{4})")
_QUARTER = re.compile(r"[qQ]([1-4])\.([0-9]{4})")
_WEEK = re.compile(r"[wW]([0-9]{1,2})\.([0-9]{4})")
_ISO = re.compile(r"([0-9]{4})-([0-9]{1,2})(?:-([0-9]{1,2}))?")
_FULL = re.compile(r"([0-9]{1,4})([./-])([0-9]{1,4})\2([0-9]{1,4})")
_MONTH_FIRST = re.compile(r"([0-9]{1,2})[./-]([0-9]{4})")
_YEAR_FIRST = re.compile(r"([0-9]{4})[./-]([0-9]{1,2})")

_CANONICAL_DATE = re.compile(r"([0-9]{4})(?:-Q([1-4])|-W([0-9]{2})|-([0-9]{2})(?:-([0-9]{2}))?)?")


def ordinal(year: int, month: int, day: int) -> int:
    """Proleptic Gregorian day number (0001-01-01 is 1); 10000-01-01 is allowed as an end bound."""
    if year == 10000 and month == 1:
        return MAX_ORDINAL + day
    return dt.date(year, month, day).toordinal()


def _valid_day(year: int, month: int, day: int) -> bool:
    if not 1 <= year <= 9999 or not 1 <= month <= 12 or day < 1:
        return False
    try:
        dt.date(year, month, day)
    except ValueError:
        return False
    return True


def _week_one_monday(year: int) -> int:
    january4 = ordinal(year, 1, 4)
    return january4 - (january4 - 1) % 7


def weeks_in_year(year: int) -> int:
    """52 or 53: the number of ISO weeks of the ISO week-year `year`."""
    return (_week_one_monday(year + 1) - _week_one_monday(year)) // 7


def _date_value(year: int, month: int | None = None, day: int | None = None) -> str | None:
    if not 1 <= year <= 9999:
        return None
    if month is None:
        return f"{year:04d}"
    if day is None:
        return f"{year:04d}-{month:02d}" if 1 <= month <= 12 else None
    return f"{year:04d}-{month:02d}-{day:02d}" if _valid_day(year, month, day) else None


def read_date(text: str, conventions: LocaleConventions) -> str | None:
    """The canonical date period of `text` in the date forms of the search syntax, or None."""
    if match := _YEAR.fullmatch(text):
        return _date_value(int(match[1]))
    if match := _QUARTER.fullmatch(text):
        year = int(match[2])
        return f"{year:04d}-Q{match[1]}" if 1 <= year <= 9999 else None
    if match := _WEEK.fullmatch(text):
        week, year = int(match[1]), int(match[2])
        return f"{year:04d}-W{week:02d}" if 1 <= year <= 9999 and 1 <= week <= weeks_in_year(year) else None
    if match := _ISO.fullmatch(text):
        day = None if match[3] is None else int(match[3])
        return _date_value(int(match[1]), int(match[2]), day)
    order = conventions.date_order
    if match := _FULL.fullmatch(text):
        parts = dict(zip(order, (match[1], match[3], match[4]), strict=True))
        if len(parts["Y"]) != 4 or len(parts["M"]) > 2 or len(parts["D"]) > 2:
            return None
        return _date_value(int(parts["Y"]), int(parts["M"]), int(parts["D"]))
    if order.index("M") < order.index("Y"):
        if match := _MONTH_FIRST.fullmatch(text):
            return _date_value(int(match[2]), int(match[1]))
    elif match := _YEAR_FIRST.fullmatch(text):
        return _date_value(int(match[1]), int(match[2]))
    return None


def is_date_value(value: object) -> bool:
    """Whether `value` is a canonical date period."""
    if not isinstance(value, str) or not (match := _CANONICAL_DATE.fullmatch(value)):
        return False
    year = int(match[1])
    if not 1 <= year <= 9999:
        return False
    if match[3] is not None:
        return 1 <= int(match[3]) <= weeks_in_year(year)
    if match[4] is not None:
        return _date_value(year, int(match[4]), None if match[5] is None else int(match[5])) == value
    return True


def date_bounds(value: str) -> tuple[int, int]:
    """The period `[start, end)` of a canonical date period, as day ordinals."""
    match = _CANONICAL_DATE.fullmatch(value)
    assert match is not None  # noqa: S101 - callers pass validated values
    year = int(match[1])
    if match[2] is not None:
        first = (int(match[2]) - 1) * 3 + 1
        end = ordinal(year + 1, 1, 1) if first == 10 else ordinal(year, first + 3, 1)
        return ordinal(year, first, 1), end
    if match[3] is not None:
        start = _week_one_monday(year) + (int(match[3]) - 1) * 7
        return start, start + 7
    if match[4] is not None:
        month = int(match[4])
        if match[5] is not None:
            start = ordinal(year, month, int(match[5]))
            return start, start + 1
        return ordinal(year, month, 1), ordinal(year + 1, 1, 1) if month == 12 else ordinal(year, month + 1, 1)
    return ordinal(year, 1, 1), ordinal(year + 1, 1, 1)


def format_date(value: str, conventions: LocaleConventions) -> str:
    """A canonical date period as text in the locale's forms, read back to the same period."""
    match = _CANONICAL_DATE.fullmatch(value)
    if match is None:
        return value
    year = match[1]
    if match[2] is not None:
        return f"Q{match[2]}.{year}"
    if match[3] is not None:
        return f"W{int(match[3])}.{year}"
    if match[4] is None:
        return year
    separator = conventions.date_separator
    parts = {"Y": year, "M": str(int(match[4])), "D": None if match[5] is None else str(int(match[5]))}
    order = [part for part in conventions.date_order if parts[part] is not None]
    return separator.join(parts[part] for part in order)  # type: ignore[misc]


# Times of day


_CLOCK = re.compile(r"([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))?")
_AMPM = re.compile(r"([0-9]{1,2})(?::([0-9]{2})(?::([0-9]{2}))?)?([aApP][mM])")
_CANONICAL_TIME = re.compile(r"([01][0-9]|2[0-3]):([0-5][0-9])(?::([0-5][0-9]))?")


def _time_value(hour: int, minute: int, second: str | None) -> str | None:
    if not 0 <= hour <= 23 or not 0 <= minute <= 59:
        return None
    if second is None:
        return f"{hour:02d}:{minute:02d}"
    return f"{hour:02d}:{minute:02d}:{second}" if int(second) <= 59 else None


def read_time(text: str) -> str | None:
    """The canonical time-of-day period of `text`, or None."""
    if match := _CLOCK.fullmatch(text):
        return _time_value(int(match[1]), int(match[2]), match[3])
    if match := _AMPM.fullmatch(text):
        hour = int(match[1])
        if not 1 <= hour <= 12:
            return None
        hour = hour % 12 + (12 if match[4].lower() == "pm" else 0)
        return _time_value(hour, int(match[2] or 0), match[3])
    return None


def is_time_value(value: object) -> bool:
    """Whether `value` is a canonical time-of-day period."""
    return isinstance(value, str) and _CANONICAL_TIME.fullmatch(value) is not None


def time_bounds(value: str) -> tuple[int, int]:
    """The period `[start, end)` of a canonical time of day, in milliseconds since midnight."""
    match = _CANONICAL_TIME.fullmatch(value)
    assert match is not None  # noqa: S101 - callers pass validated values
    start = (int(match[1]) * 3600 + int(match[2]) * 60 + int(match[3] or 0)) * 1000
    return start, start + (1000 if match[3] is not None else 60_000)


def format_time(value: str, conventions: LocaleConventions) -> str:
    """A canonical time of day as `H:MM[:SS]`, with `am`/`pm` when the locale uses the 12-hour clock."""
    match = _CANONICAL_TIME.fullmatch(value)
    if match is None:
        return value
    hour = int(match[1])
    rest = f":{match[2]}" + (f":{match[3]}" if match[3] is not None else "")
    if conventions.hour12:
        return f"{hour % 12 or 12}{rest}{'am' if hour < 12 else 'pm'}"
    return f"{hour}{rest}"


# Zones and instants


@cache
def _zone_table() -> tuple[frozenset[str], dict[str, str]]:
    data = json.loads((files(__package__) / "data" / "zones.json").read_text(encoding="utf-8"))
    return frozenset(data["zones"]), data["links"]


def canonical_zone(name: object) -> str | None:
    """The zone a name of the shipped IANA table (FLT-FMT-009) resolves to: the name itself or a link's target."""
    if not isinstance(name, str):
        return None
    zones, links = _zone_table()
    return name if name in zones else links.get(name)


@lru_cache(maxsize=256)
def zone_info(name: str) -> ZoneInfo | None:
    """The zone of a name of the shipped IANA table, or None when the name is not in it or the platform lacks its
    zone."""
    canonical = canonical_zone(name)
    if canonical is None:
        return None
    try:
        return ZoneInfo(canonical)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return None


def _utc_ms(naive_utc: dt.datetime) -> int:
    return (naive_utc.toordinal() - EPOCH_ORDINAL) * DAY_MS + _day_ms(naive_utc)


def _day_ms(value: dt.datetime | dt.time) -> int:
    return ((value.hour * 60 + value.minute) * 60 + value.second) * 1000 + value.microsecond // 1000


_EPOCH = dt.datetime(1970, 1, 1)
# Instants whose UTC date-time and wall-clock time in every zone `datetime` represents.
_OFFSET_RANGE = (_utc_ms(dt.datetime(1, 1, 2)), _utc_ms(dt.datetime(9999, 12, 30)))


def zone_offset(ms: int, zone: ZoneInfo) -> int:
    """Offset of `zone` from UTC at the instant `ms`, in milliseconds; an instant in the first day of year 1 or the
    last two days of 9999 (UTC) or outside them has the offset of the nearest instant inside."""
    seconds = min(max(ms, _OFFSET_RANGE[0]), _OFFSET_RANGE[1]) // 1000
    utc = (_EPOCH + dt.timedelta(seconds=seconds)).replace(tzinfo=zone)
    return zone.fromutc(utc).utcoffset() // dt.timedelta(milliseconds=1)  # type: ignore[operator]


def wall_ms_to_instant(wall: int, zone: ZoneInfo) -> int:
    """The instant of the wall-clock milliseconds `wall` (days since 1970-01-01 × day + time of day) in `zone`: a time
    in a gap is the first instant after the gap, a time in an overlap its first occurrence."""
    before = zone_offset(wall - DAY_MS, zone)
    after = zone_offset(wall + DAY_MS, zone)
    candidates = sorted(
        instant for instant in {wall - before, wall - after} if instant + zone_offset(instant, zone) == wall
    )
    if candidates:
        return candidates[0]
    low, high = sorted((wall - before, wall - after))
    low_offset = zone_offset(low, zone)
    while high - low > 1:
        middle = (low + high) // 2
        if zone_offset(middle, zone) == low_offset:
            low = middle
        else:
            high = middle
    return high


def wall_to_instant(wall: dt.datetime, zone: ZoneInfo) -> int:
    """Epoch milliseconds of the naive wall-clock time `wall` in `zone` (see `wall_ms_to_instant`)."""
    return wall_ms_to_instant(_utc_ms(wall.replace(tzinfo=None)), zone)


def day_start(day: int, zone: ZoneInfo) -> float:
    """Epoch milliseconds of 00:00 wall-clock time of the day ordinal `day` in `zone`; −∞ for 0001-01-01 and earlier,
    +∞ after 9999-12-31."""
    if day <= 1:
        return NEG_INF
    if day > MAX_ORDINAL:
        return POS_INF
    return wall_ms_to_instant((day - EPOCH_ORDINAL) * DAY_MS, zone)


_DATE = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})")
_DATETIME = re.compile(
    r"([0-9]{4})-([0-9]{2})-([0-9]{2})"
    r"(?:T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?(Z|[+-][0-9]{2}:?[0-9]{2})?)?"
)
_TIME = re.compile(r"([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?")


def row_date(value: object) -> int | None:
    """The day ordinal of a `date` row value (`YYYY-MM-DD` or `datetime.date`), or None."""
    if isinstance(value, dt.datetime):
        return None
    if isinstance(value, dt.date):
        return value.toordinal()
    if isinstance(value, str) and (match := _DATE.fullmatch(value)):
        year, month, day = int(match[1]), int(match[2]), int(match[3])
        return ordinal(year, month, day) if _valid_day(year, month, day) else None
    return None


def _wall(match: re.Match[str]) -> int | None:
    """Wall-clock milliseconds of a date-time text, or None when it is not a valid date-time."""
    year, month, day = int(match[1]), int(match[2]), int(match[3])
    if not _valid_day(year, month, day):
        return None
    hour, minute, second = int(match[4] or 0), int(match[5] or 0), int(match[6] or 0)
    if hour > 23 or minute > 59 or second > 59:
        return None
    millis = int((match[7] or "")[:3].ljust(3, "0"))
    return (ordinal(year, month, day) - EPOCH_ORDINAL) * DAY_MS + ((hour * 60 + minute) * 60 + second) * 1000 + millis


def _offset_ms(text: str) -> int | None:
    if text == "Z":
        return 0
    digits = text[1:].replace(":", "")
    hours, minutes = int(digits[:2]), int(digits[2:])
    if hours > 23 or minutes > 59:
        return None
    return (-1 if text[0] == "-" else 1) * (hours * 60 + minutes) * 60_000


def row_instant(value: object, zone: ZoneInfo) -> int | None:
    """Epoch milliseconds of a `datetime` row value; a value without an offset is wall-clock time in `zone`."""
    if isinstance(value, dt.datetime):
        offset = value.utcoffset()
        wall = _utc_ms(value.replace(tzinfo=None))
        if offset is None:
            return wall_ms_to_instant(wall, zone)
        return wall - offset // dt.timedelta(milliseconds=1)
    if isinstance(value, dt.date):
        return wall_ms_to_instant((value.toordinal() - EPOCH_ORDINAL) * DAY_MS, zone)
    if isinstance(value, str) and (match := _DATETIME.fullmatch(value)):
        wall = _wall(match)
        if wall is None:
            return None
        if match[8] is None:
            return wall_ms_to_instant(wall, zone)
        offset = _offset_ms(match[8])
        return None if offset is None else wall - offset
    return None


def row_time_of_day(value: object, zone: ZoneInfo) -> int | None:
    """Milliseconds since midnight of a `time` row value: a time of day, or a `datetime` row value's wall-clock time
    in `zone`."""
    if isinstance(value, dt.time):
        return _day_ms(value)
    if isinstance(value, str) and (match := _TIME.fullmatch(value)):
        hour, minute, second = int(match[1]), int(match[2]), int(match[3] or 0)
        if hour > 23 or minute > 59 or second > 59:
            return None
        return ((hour * 60 + minute) * 60 + second) * 1000 + int((match[4] or "")[:3].ljust(3, "0"))
    if isinstance(value, dt.datetime) and value.utcoffset() is None:
        return _day_ms(value)
    if isinstance(value, dt.date) and not isinstance(value, dt.datetime):
        return 0
    if isinstance(value, str) and (match := _DATETIME.fullmatch(value)) and match[8] is None:
        wall = _wall(match)
        return None if wall is None else wall % DAY_MS
    instant = row_instant(value, zone)
    return None if instant is None else (instant + zone_offset(instant, zone)) % DAY_MS
