from dynamicforms_filtering import describe, error_text, FieldDefinition, parse
from dynamicforms_filtering.i18n import translator
from dynamicforms_filtering.memory import filter_rows

FIELDS = [
    FieldDefinition("walk", "Walking time", "duration", options={"unit": "min", "valueUnit": "min"}),
    FieldDefinition("transfers", "Transfers", "number"),
]

JOURNEYS = [
    {"id": 1, "walk": 25, "transfers": 0},
    {"id": 2, "walk": 40, "transfers": 0},
    {"id": 3, "walk": 10, "transfers": 2},
    {"id": 4, "walk": 12, "transfers": 1},
]


def quick_start() -> dict:
    t = translator("en-GB")
    result = parse("walk:<30min transfers:<=1", FIELDS, locale="en-GB")
    if result.error is not None:
        raise ValueError(error_text(result.error, t))

    matching = filter_rows(result.record, FIELDS, JOURNEYS)
    return {
        "ids": [journey["id"] for journey in matching],  # [1, 4]
        "description": describe(result.record, FIELDS, t),  # "Walking time < 30 min and Transfers ≤ 1"
    }
