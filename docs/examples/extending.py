from typing import Any

from dynamicforms_filtering import Alternative, FieldDefinition, Filtering, KindContext, Operator, period_kind
from dynamicforms_filtering.kinds import condition
from dynamicforms_filtering.kinds.duration import read_duration
from dynamicforms_filtering.memory import filter_rows
from dynamicforms_filtering.periods import row_time_of_day

# region daypart
HOUR = 3_600_000
DAYPARTS = {"morning": (6 * HOUR, 12 * HOUR), "afternoon": (12 * HOUR, 18 * HOUR), "evening": (18 * HOUR, 22 * HOUR)}


def read_daypart(text: str, _field: FieldDefinition, _context: KindContext) -> str | None:
    name = text.lower()
    return name if name in DAYPARTS else None


def time_of_day(value: Any, context: Any) -> int | None:
    zone = context.zone_info
    return None if zone is None else row_time_of_day(value, zone)


# A part of the day as a period of the time of day: `morning` is [06:00, 12:00).
daypart_kind = period_kind(
    "app.daypart",
    read=read_daypart,
    bounds=lambda value, _context: DAYPARTS[value],
    row=time_of_day,
    needs_zone=True,
)
# endregion daypart


# region about
class AboutKind:
    """`~30min`: a duration within 10 % of the operand, as a range of `duration` conditions."""

    name = "app.about"
    syntax = ("about",)
    operators = ()
    needs_zone = False
    help = ()

    def resolve(self, alternative: Alternative, field: FieldDefinition, context: KindContext) -> Any:
        seconds = read_duration(alternative.operands[0] or "", context.conventions.decimal, field.options.get("unit"))
        if seconds is None:
            return None
        tolerance = abs(seconds) // 10
        return {
            "all": [
                condition(field.name, "duration", "gte", seconds - tolerance),
                condition(field.name, "duration", "lte", seconds + tolerance),
            ]
        }

    def validate(self, _condition: Any, _field: FieldDefinition, _context: KindContext) -> None:
        return None

    def format(self, value: Any, _context: KindContext) -> str:
        return str(value)

    def match(self, _condition: Any, _value: Any, _context: Any) -> bool:
        return False

    def describe(self, _condition: Any, _field: FieldDefinition, _context: KindContext) -> None:
        return None


# endregion about


# region registering
filtering = Filtering(kinds=[daypart_kind, AboutKind()], operators=[Operator("about", "~")])

FIELDS = [
    FieldDefinition("departure", "Departure", ("time", "app.daypart")),
    FieldDefinition("walk", "Walking time", ("duration", "app.about"), options={"unit": "min", "valueUnit": "min"}),
]

JOURNEYS = [
    {"id": 1, "departure": "07:40", "walk": 31},
    {"id": 2, "departure": "13:05", "walk": 30},
    {"id": 3, "departure": "08:15", "walk": 45},
]


def search(text: str) -> list[int]:
    result = filtering.parse(text, FIELDS, locale="en-GB", zone="Europe/Ljubljana")
    if result.error is not None:
        raise ValueError(result.error["code"])
    return [journey["id"] for journey in filter_rows(result.record, FIELDS, JOURNEYS, filtering=filtering)]


# search("departure:morning")          → [1, 3]
# search("departure:morning walk:~30") → [1]
# search("departure:<8:00")            → [1]
# endregion registering
