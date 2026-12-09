"""The `date`, `datetime` and `time` kinds (§5.3, §5.4, FLT-MCH-011 to FLT-MCH-014)."""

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

DATE_HELP = ("year", "month", "day", "iso", "quarter", "week", "period")


class DateKind(PeriodKind):
    name = "date"
    help = DATE_HELP

    def read(self, text: str, _field: FieldDefinition, context: KindContext) -> Any:
        return read_date(text, context.conventions)

    def is_value(self, value: Any, _field: FieldDefinition, _context: KindContext) -> bool:
        return is_date_value(value)

    def format(self, value: Any, context: KindContext) -> str:
        return format_date(value, context.conventions)

    def bounds(self, value: Any, _context: KindContext) -> tuple[Any, Any]:
        return date_bounds(value)

    def row(self, value: Any, _context: MatchContext) -> Any:
        return row_date(value)


class DatetimeKind(DateKind):
    name = "datetime"
    needs_zone = True
    help_section = "filtering.help.kinds.date"

    def bounds(self, value: Any, context: KindContext) -> tuple[Any, Any]:
        start, end = date_bounds(value)
        zone = context.zone_info
        return day_start(start, zone), day_start(end, zone)  # type: ignore[arg-type]

    def row(self, value: Any, context: MatchContext) -> Any:
        zone = context.zone_info
        return None if zone is None else row_instant(value, zone)


class TimeKind(PeriodKind):
    name = "time"
    needs_zone = True
    help = ("clock", "ampm", "period")

    def read(self, text: str, _field: FieldDefinition, _context: KindContext) -> Any:
        return read_time(text)

    def is_value(self, value: Any, _field: FieldDefinition, _context: KindContext) -> bool:
        return is_time_value(value)

    def format(self, value: Any, context: KindContext) -> str:
        return format_time(value, context.conventions)

    def bounds(self, value: Any, _context: KindContext) -> tuple[Any, Any]:
        return time_bounds(value)

    def row(self, value: Any, context: MatchContext) -> Any:
        zone = context.zone_info
        return None if zone is None else row_time_of_day(value, zone)
