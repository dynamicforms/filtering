"""The `date`, `datetime` and `time` kinds (§5.3, §5.4, FLT-MCH-011 to FLT-MCH-014, FLT-MCH-018)."""

from typing import Any

from ..fields import FieldDefinition
from ..periods import (
    date_bounds,
    day_start,
    format_date,
    format_time,
    is_date_value,
    is_time_value,
    read_date,
    read_time,
    row_date,
    row_instant,
    row_time_of_day,
    time_bounds,
)
from .base import KindContext, MatchContext, PeriodKind
from .relative import (
    format_relative,
    is_relative,
    now_of,
    read_relative,
    relative_day_bounds,
    relative_instant_bounds,
    relative_time_bounds,
)

DATE_HELP = ("year", "month", "day", "iso", "quarter", "week", "period", "relative")


class DateKind(PeriodKind):
    name = "date"
    help = DATE_HELP

    def read(self, text: str, _field: FieldDefinition, context: KindContext) -> Any:
        return read_relative(text, context.conventions.decimal) or read_date(text, context.conventions)

    def is_value(self, value: Any, _field: FieldDefinition, _context: KindContext) -> bool:
        return is_relative(value) or is_date_value(value)

    def format(self, value: Any, context: KindContext) -> str:
        return format_relative(value) if is_relative(value) else format_date(value, context.conventions)

    def bounds(self, value: Any, context: KindContext) -> tuple[Any, Any]:
        if is_relative(value):
            return relative_day_bounds(value, now_of(context), context.zone_info)  # type: ignore[arg-type]
        return date_bounds(value)

    def row(self, value: Any, _context: MatchContext) -> Any:
        return row_date(value)


class DatetimeKind(DateKind):
    name = "datetime"
    needs_zone = True
    help_section = "filtering.help.kinds.date"

    def bounds(self, value: Any, context: KindContext) -> tuple[Any, Any]:
        if is_relative(value):
            return relative_instant_bounds(value, now_of(context))
        start, end = date_bounds(value)
        zone = context.zone_info
        return day_start(start, zone), day_start(end, zone)  # type: ignore[arg-type]

    def row(self, value: Any, context: MatchContext) -> Any:
        zone = context.zone_info
        return None if zone is None else row_instant(value, zone)


RELATIVE_HELP = {"date": "day", "datetime": "moment"}


def dates_kind(field: FieldDefinition) -> str | None:
    """The field's first kind of dates, which reads a relative operand: as a day for `date`, as a moment for
    `datetime`; None when the field has none and a relative operand is a time of day."""
    return next((kind for kind in field.kinds if kind in RELATIVE_HELP), None)


class TimeKind(PeriodKind):
    name = "time"
    needs_zone = True
    help = ("clock", "ampm", "period")

    def field_help(self, field: FieldDefinition) -> tuple[str, dict]:
        """The help item stating what a relative operand means on `field`."""
        meaning = RELATIVE_HELP.get(dates_kind(field) or "", "timeOfDay")
        return f"filtering.help.kinds.time.fieldRelative.{meaning}", {"field": field.label}

    def read(self, text: str, field: FieldDefinition, context: KindContext) -> Any:
        dated = dates_kind(field) is not None
        return (None if dated else read_relative(text, context.conventions.decimal)) or read_time(text)

    def is_value(self, value: Any, _field: FieldDefinition, _context: KindContext) -> bool:
        return is_relative(value) or is_time_value(value)

    def format(self, value: Any, context: KindContext) -> str:
        return format_relative(value) if is_relative(value) else format_time(value, context.conventions)

    def bounds(self, value: Any, context: KindContext) -> tuple[Any, Any]:
        if is_relative(value):
            return relative_time_bounds(value, now_of(context), context.zone_info)  # type: ignore[arg-type]
        return time_bounds(value)

    def row(self, value: Any, context: MatchContext) -> Any:
        zone = context.zone_info
        return None if zone is None else row_time_of_day(value, zone)
