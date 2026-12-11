"""The `duration` kind (§4.5, FLT-OPD-006, FLT-MCH-010)."""

import datetime as dt
import math
import re

from decimal import Decimal
from fractions import Fraction
from typing import Any

from ..fields import FieldDefinition
from .base import KindContext, MatchContext, ScalarKind

MAX_SAFE_INTEGER = 2**53 - 1
UNITS = {"d": 86400, "h": 3600, "min": 60, "s": 1}

_SEQUENCE = re.compile(r"(?:([0-9]+)d)?(?:([0-9]+)h)?(?:([0-9]+)min)?(?:([0-9]+)s)?", re.IGNORECASE | re.ASCII)
_HOURS_MINUTES = re.compile(r"([0-9]+)h([0-9]{2})", re.IGNORECASE | re.ASCII)
_CLOCK = re.compile(r"([0-9]+):([0-9]{2})(?::([0-9]{2}))?")
_ISO = re.compile(r"P(?:([0-9]+)D)?(?:T(?:([0-9]+)H)?(?:([0-9]+)M)?(?:([0-9]+)(?:\.([0-9]+))?S)?)?")
_CARRIES = (None, 24, 60, 60)


def _whole(seconds: Fraction) -> int | None:
    return int(seconds) if seconds.denominator == 1 and seconds >= 0 else None


def whole_seconds(value: Any) -> int | None:
    """`value` as an int when it is a whole number of seconds with a magnitude of at most 2⁵³ − 1: an int, or a float
    without a fraction (a JSON number such as `-60.0` or `1e3`); else None."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if isinstance(value, float) and not value.is_integer():
        return None
    return int(value) if abs(value) <= MAX_SAFE_INTEGER else None


def read_duration(text: str, decimal: str, unit: str | None = None) -> int | None:
    """Signed seconds of the duration `text`, with an optional leading `-`; `unit` is the unit of a bare
    number. None when it is not a duration or its seconds exceed `MAX_SAFE_INTEGER`."""
    if not text.startswith("-"):
        return read_magnitude(text, decimal, unit)
    seconds = read_magnitude(text[1:], decimal, unit)
    return None if seconds is None else -seconds


def read_magnitude(text: str, decimal: str, unit: str | None = None) -> int | None:
    """Seconds of the unsigned duration `text`; None when it is not one or exceeds `MAX_SAFE_INTEGER`."""
    seconds = _read_duration(text, decimal, unit)
    return seconds if seconds is None or seconds <= MAX_SAFE_INTEGER else None


def _read_duration(text: str, decimal: str, unit: str | None) -> int | None:
    if match := _SEQUENCE.fullmatch(text):
        parts = [
            (int(part), carry, seconds)
            for part, carry, seconds in zip(match.groups(), _CARRIES, UNITS.values(), strict=True)
            if part is not None
        ]
        if not parts:
            return None
        if any(carry is not None and value >= carry for value, carry, _ in parts[1:]):
            return None
        return sum(value * seconds for value, _, seconds in parts)
    if match := _HOURS_MINUTES.fullmatch(text):
        minutes = int(match[2])
        return int(match[1]) * 3600 + minutes * 60 if minutes <= 59 else None
    if match := _CLOCK.fullmatch(text):
        minutes, seconds = int(match[2]), int(match[3] or 0)
        return int(match[1]) * 3600 + minutes * 60 + seconds if minutes <= 59 and seconds <= 59 else None
    separator = re.escape(decimal)
    if match := re.fullmatch(rf"([0-9]+){separator}([0-9]+)(d|h|min|s)", text, re.IGNORECASE | re.ASCII):
        return _whole(Fraction(f"{match[1]}.{match[2]}") * UNITS[match[3].lower()])
    if unit in UNITS and (match := re.fullmatch(rf"([0-9]+)(?:{separator}([0-9]+))?", text)):
        return _whole(Fraction(f"{match[1]}.{match[2] or 0}") * UNITS[unit])
    return None


def _unit_parts(seconds: int) -> list[tuple[int, str]]:
    parts = []
    rest = abs(seconds)
    for unit, size in UNITS.items():
        count, rest = divmod(rest, size)
        if count:
            parts.append((count, unit))
    return parts


def format_duration(seconds: int) -> str:
    """`seconds` as `-` for a negative value and a unit sequence without zero parts (`1h30min`, `-2min`); `0s` for
    zero."""
    text = "".join(f"{count}{unit}" for count, unit in _unit_parts(seconds))
    return ("-" if seconds < 0 else "") + (text or "0s")


def describe_duration(seconds: int, zero_unit: str = "s") -> str:
    """`seconds` as a description shows them: a space between each number and its unit (`1 h 30 min`, `-2 min`);
    zero in `zero_unit` (`0 min`)."""
    text = " ".join(f"{count} {unit}" for count, unit in _unit_parts(seconds))
    return ("-" if seconds < 0 else "") + (text or f"0 {zero_unit}")


def row_seconds(value: Any, value_unit: str = "s") -> Fraction | None:
    """Seconds of a duration row value: a number in `value_unit`, an ISO 8601 duration or a `timedelta`."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float, Decimal)):
        if isinstance(value, float) and not math.isfinite(value * UNITS.get(value_unit, 1)):
            return None
        if isinstance(value, Decimal) and not value.is_finite():
            return None
        return Fraction(value) * UNITS.get(value_unit, 1)
    if isinstance(value, dt.timedelta):
        return Fraction(value.days * 86400 + value.seconds) + Fraction(value.microseconds, 1_000_000)
    if isinstance(value, str) and (match := _ISO.fullmatch(value)) and value not in ("P", "PT"):
        if value.endswith("T"):
            return None
        days, hours, minutes, seconds, fraction = match.groups()
        total = Fraction(int(days or 0) * 86400 + int(hours or 0) * 3600 + int(minutes or 0) * 60 + int(seconds or 0))
        return total + (Fraction(f"0.{fraction}") if fraction else 0)
    return None


class DurationKind(ScalarKind):
    name = "duration"
    help = ("units", "short", "clock", "negative")

    def field_help(self, field: FieldDefinition) -> tuple[str, dict] | None:
        """The help item naming the unit of a bare number of `field`; None without the `unit` option."""
        unit = field.options.get("unit")
        if not isinstance(unit, str) or unit not in UNITS:
            return None
        return f"filtering.help.kinds.duration.fieldUnit.{unit}", {"field": field.label}

    def read(self, text: str, field: FieldDefinition, context: KindContext) -> Any:
        return read_duration(text, context.conventions.decimal, field.options.get("unit"))

    def is_value(self, value: Any, _field: FieldDefinition, _context: KindContext) -> bool:
        return whole_seconds(value) is not None

    def key(self, value: Any, _context: KindContext) -> Any:
        return whole_seconds(value)

    def format(self, value: Any, _context: KindContext) -> str:
        return format_duration(whole_seconds(value))  # type: ignore[arg-type]

    def row(self, value: Any, context: MatchContext) -> Any:
        unit = context.field.options.get("valueUnit", "s") if context.field else "s"
        return row_seconds(value, unit)
