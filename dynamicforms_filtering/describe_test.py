import json

from importlib.resources import files
from pathlib import Path

import pytest

from .catalogue import simple_translator
from .describe import escape_html
from .filtering import Filtering
from .vectors import VectorRunner

FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "surname", "label": "Surname", "kind": "text"},
    {"name": "age", "label": "Age", "kind": "number"},
    {"name": "walk", "label": "Walk", "kind": "duration", "options": {"unit": "min"}},
    {"name": "arrival", "label": "Arrival", "kind": ["datetime", "time"]},
    {
        "name": "status",
        "label": "Status",
        "kind": "choice",
        "options": {"choices": [{"value": "o", "label": "Open"}, {"value": "d", "label": "Draft"}]},
    },
]
FILTERING = Filtering()


def echo(key, params=None):
    """A translator that shows the key and the parameters."""
    return key.rsplit(".", 1)[-1] + (json.dumps(params, sort_keys=True, ensure_ascii=False) if params else "")


def described(text, locale="en", t=None):
    result = FILTERING.parse(text, FIELDS, locale=locale, zone="Europe/Ljubljana")
    return FILTERING.describe(result.record, FIELDS, t or simple_translator(locale))


@pytest.mark.parametrize(
    ("text", "locale", "expected"),
    [
        ("", "en", ""),
        ("name:novak", "en", "Name or Surname contains “novak”"),
        ("12", "en", "Any field contains “12” or is 12 or 12 min"),
        ("!name:novak;>=m", "en", "Not (Name or Surname contains “novak” or ≥ m)"),
        ("age:1..3 age:>1,5", "sl", "Age je med 1 in 3 in Age > 1,5"),
        ("walk:<90min arrival:<9:00", "en", "Walk < 1 h 30 min and Arrival < 9:00am"),
        ("arrival:08.2026", "sl", "Arrival je 8.2026"),
        ("status:o", "en", "Status is Open"),
        ("status:o;d", "en", "Status is Open or Draft"),
        ('status:=""', "sl", "Status nima vrednosti"),
        ("name:/^a/", "en", "Name or Surname matches /^a/"),
    ],
)
def test_descriptions_of_parsed_records(text, locale, expected):
    assert described(text, locale) == expected


def test_distinct_phrases_in_order_of_first_appearance():
    assert described("name:a;a") == "Name or Surname contains “a”"


def test_same_operator_phrases_merge_in_a_term():
    assert described("arrival:9:00;2026;>1:00;10:00") == "Arrival is 2026 or 9:00am or 10:00am or > 1:00am"
    assert described("name:a;b;=c") == "Name or Surname contains “a” or contains “b” or is c"
    assert described("age:1;1..3;1") == "Age is 1 or is between 1 and 3"


def test_a_gte_lte_pair_in_an_all_is_a_range():
    age = [
        {"field": "age", "kind": "number", "op": "gte", "value": "1"},
        {"field": "age", "kind": "number", "op": "lte", "value": "2"},
    ]
    name = {"field": "name", "kind": "text", "op": "eq", "value": "a"}
    t = simple_translator("en")
    assert FILTERING.describe({"version": 1, "locale": "en", "where": {"all": age}}, FIELDS, t) == (
        "Age is between 1 and 2"
    )
    where = {"any": [name, {"all": [name, *age]}, {"all": [age[1], age[0]]}]}
    assert FILTERING.describe({"version": 1, "locale": "en", "where": where}, FIELDS, t) == (
        "Name is a or (Name is a and Age is between 1 and 2) or (Age ≤ 2 and Age ≥ 1)"
    )


def test_describe_vectors():
    runner = VectorRunner(Path(__file__).parent.parent / "tests" / "vectors")
    results = [runner.run(case) for case in runner.cases() if case.group == "describe"]
    assert results
    assert [(result.case.id, result.message) for result in results if result.status != "passed"] == []


def test_generic_records():
    where = {
        "any": [
            {
                "all": [
                    {"field": "age", "kind": "number", "op": "gte", "value": "1"},
                    {"field": "age", "kind": "number", "op": "lte", "value": "5"},
                ]
            },
            {
                "not": {
                    "any": [
                        {"field": "name", "kind": "text", "op": "eq", "value": "a"},
                        {"field": "status", "kind": "choice", "op": "in", "value": ["o", "x"]},
                    ]
                }
            },
            {"all": [{"field": "name", "kind": "text", "op": "empty"}]},
        ]
    }
    record = {"version": 1, "locale": "en", "where": where}
    assert FILTERING.describe(record, FIELDS, simple_translator("en")) == (
        "Age is between 1 and 5 or not (Name is a or Status is Open or x) or Name is empty"
    )
    record["where"] = {"all": [where["any"][1], where["any"][0]]}
    assert FILTERING.describe(record, FIELDS, simple_translator("en")) == (
        "Not (Name is a or Status is Open or x) and Age is between 1 and 5"
    )


def test_descriptions_use_only_catalogue_keys():
    assert described("age:1", t=echo) == 'Term{"condition": "eq{\\"value\\": \\"1\\"}", "field": "Age"}'


def test_error_text_adds_the_column():
    error = {"code": "filtering.missing_operand", "position": 4, "params": {}}
    assert FILTERING.error_text(error, simple_translator("en")) == "The comparison at character 5 has no value."
    assert FILTERING.error_text({"code": "app.too_far", "params": {"km": 3}}, echo) == 'too_far{"km": 3}'


def test_help_sections_follow_the_kinds_in_use():
    sections = FILTERING.help(FIELDS[:1] + FIELDS[4:5], echo)
    assert [section["heading"] for section in sections] == ["heading"] * 4
    t = simple_translator("en")
    headings = [section["heading"] for section in FILTERING.help(FIELDS, t)]
    assert headings == ["How to search", "Text", "Numbers", "Dates", "Times of day", "Durations", "Choices"]
    assert len(FILTERING.help(FIELDS, t)[0]["items"]) == 10


def test_help_states_the_unit_of_a_bare_number_per_duration_field():
    fields = [
        {"name": "walk", "label": "Walk", "kind": "duration", "options": {"unit": "min"}},
        {"name": "stay", "label": "Stay", "kind": "duration"},
        {"name": "trip", "label": "Trip", "kind": ["duration", "number"], "options": {"unit": "h"}},
        {"name": "rest", "label": "Rest", "kind": "duration", "options": {"unit": "week"}},
    ]
    assert FILTERING.help(fields, simple_translator("en"))[2] == {
        "heading": "Durations",
        "items": [
            "Write a duration with the units d (days), h (hours), min (minutes) and s (seconds): 90min, 1h30min, 2d, "
            "1h30min15s. After a column name, spaces may separate the numbers and units: delay:>1 h 30 min.",
            "1h30 is 1 hour 30 minutes; 1.5h is the same duration with a decimal fraction.",
            "1:30 and 0:45:30: hours, minutes and seconds as on a clock.",
            "A negative value is earlier or less: delay:<-2min finds arrivals more than 2 minutes early.",
            "Walk: a number without a unit is minutes.",
            "Trip: a number without a unit is hours.",
        ],
    }
    assert FILTERING.help(fields, simple_translator("sl"))[2]["items"][4:] == [
        "Walk: število brez enote pomeni minute.",
        "Trip: število brez enote pomeni ure.",
    ]


def test_help_states_per_text_field_that_keeps_diacritics_significant():
    fields = [
        {"name": "name", "label": "Name", "kind": "text"},
        {"name": "code", "label": "Code", "kind": "text", "options": {"foldDiacritics": False}},
    ]
    assert FILTERING.help(fields, simple_translator("en"))[1] == {
        "heading": "Text",
        "items": [
            "Text is found anywhere inside the column's text. Letters with and without diacritics are the same letter: "
            "kovac finds Kovač, and kovač finds Kovac.",
            "Comparisons and ranges on text follow alphabetical order: name:a..m.",
            "Code: letters with diacritics are different letters: kovac does not find Kovač.",
        ],
    }
    assert FILTERING.help(fields, simple_translator("sl"))[1]["items"][2] == (
        "Code: črke z diakritičnimi znaki so druge črke: kovac ne najde Kovač."
    )


def test_help_states_per_time_field_what_a_relative_operand_means():
    fields = [
        {"name": "planned", "label": "Planned", "kind": "time"},
        {"name": "arrival", "label": "Arrival", "kind": ["time", "datetime"]},
        {"name": "day", "label": "Day", "kind": ["date", "datetime", "time"]},
    ]
    assert FILTERING.help(fields, lambda key, _params=None: key)[2]["items"] == [
        "filtering.help.kinds.time.items.clock",
        "filtering.help.kinds.time.items.ampm",
        "filtering.help.kinds.time.items.period",
        "filtering.help.kinds.time.fieldRelative.timeOfDay",
        "filtering.help.kinds.time.fieldRelative.moment",
        "filtering.help.kinds.time.fieldRelative.day",
    ]
    assert FILTERING.help(fields[1:2], simple_translator("en"))[2]["items"][3:] == [
        "Arrival: +30min, -1h: a moment counted from now, not a time of day: -10min..+1h finds the last 10 minutes "
        "and the next hour. After the column name, spaces may separate the numbers and units: >-1 h 30 min.",
    ]


def test_help_html_escapes_every_text():
    html = FILTERING.help_html(FIELDS[:1], lambda key, _params=None: f"<{key}> & \"'")
    assert html.startswith("<p><strong>&#60;filtering.help.syntax.heading&#62; &#38; &#34;&#39;</strong></p><ul><li>")
    assert escape_html("a&b") == "a&#38;b"


def test_catalogues_have_the_same_keys():
    def keys(tree, prefix=""):
        for key, value in tree.items():
            if isinstance(value, dict):
                yield from keys(value, f"{prefix}{key}.")
            else:
                yield f"{prefix}{key}"

    def load(name):
        return json.loads((files("dynamicforms_filtering") / "data" / "locales" / f"{name}.json").read_text("utf-8"))

    assert sorted(keys(load("en"))) == sorted(keys(load("sl")))
