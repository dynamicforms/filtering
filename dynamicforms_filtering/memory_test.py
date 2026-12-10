import datetime as dt
import importlib.util

from dataclasses import dataclass

import pytest

from .errors import FilteringError
from .filtering import DEFAULT
from .memory import filter_rows, matcher

FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "tags", "label": "Tags", "kind": "text"},
    {"name": "age", "label": "Age", "kind": "number"},
]


def rows_of(text, rows, **options):
    record = DEFAULT.parse(text, FIELDS, locale="sl").record
    return [index for index, row in enumerate(rows) if matcher(record, FIELDS, **options)(row)]


def test_null_missing_and_wrong_types_match_no_condition():
    rows = [{"name": None}, {}, {"name": 5}, {"name": "ana"}]
    assert rows_of("name:a", rows) == [3]
    assert rows_of("!name:a", rows) == [0, 1, 2]
    assert rows_of('name:=""', rows) == [0, 1]


def test_lists_match_element_by_element():
    rows = [{"tags": ["red", "blue"]}, {"tags": []}, {"tags": [["red"]]}, {"tags": ("green", None)}]
    assert rows_of("tags:red", rows) == [0]
    assert rows_of("tags:red tags:blue", rows) == [0]
    assert rows_of('tags:=""', rows) == [1, 3]
    assert rows_of("!tags:red", rows) == [1, 2, 3]


def test_empty_counts_the_empty_string_for_text_only():
    rows = [{"name": "", "age": ""}, {"name": " ", "age": None}]
    assert rows_of('name:=""', rows) == [0]
    assert rows_of('age:=""', rows) == [1]


def test_objects_and_custom_accessors():
    @dataclass
    class Person:
        name: str

    assert rows_of("name:an", [Person("Ana"), Person("Bor")]) == [0]
    accessor = lambda row, field: row.get(field.name.upper())  # noqa: E731
    assert rows_of("name:an", [{"NAME": "Ana"}], value=accessor) == [0]


def test_filter_rows():
    rows = [{"name": "Ana"}, {"name": "Bor"}]
    assert filter_rows(None, FIELDS, rows) == rows
    record = DEFAULT.parse("bor", FIELDS, locale="sl").record
    assert filter_rows(record, FIELDS, iter(rows)) == [rows[1]]


def test_invalid_records_raise():
    with pytest.raises(FilteringError) as raised:
        matcher(
            {"version": 1, "locale": "sl", "where": {"field": "x", "kind": "text", "op": "eq", "value": "a"}}, FIELDS
        )
    assert raised.value.error["code"] == "filtering.unknown_field"


@pytest.mark.skipif(importlib.util.find_spec("icu") is not None, reason="PyICU installed")
def test_locale_collation_needs_pyicu_to_order_text():
    record = DEFAULT.parse("name:>m", FIELDS, locale="sl").record
    with pytest.raises(FilteringError) as raised:
        matcher(record, FIELDS)
    assert raised.value.error == {
        "code": "filtering.collation_unavailable",
        "params": {"collation": "locale"},
    }
    assert rows_of("name:an age:>1", [{"name": "Ana", "age": 2}]) == [0]
    assert matcher({"version": 1, "locale": "sl", "where": None}, FIELDS, collation="locale")({}) is True


def test_custom_collation():
    class Reverse:
        name = "reverse"

        def compare(self, a, b):
            return (a < b) - (a > b)

    assert rows_of("name:>m", [{"name": "a"}, {"name": "z"}], collation=Reverse()) == [0]


@pytest.mark.skipif(importlib.util.find_spec("icu") is None, reason="PyICU not installed")
def test_text_comparison_uses_the_locale_collation_by_default():
    rows = [{"name": name} for name in ("Babnik", "C", "Car", "Čeh", "Zupan")]
    assert rows_of("name:>c", rows) == [2, 3, 4]
    assert rows_of("name:>č", rows) == [3, 4]


def test_the_fold_collation_on_request():
    rows = [{"name": name} for name in ("Babnik", "C", "Car", "Čeh", "Zupan")]
    assert rows_of("name:>c", rows, collation="fold") == [2, 3, 4]
    assert rows_of("name:>č", rows, collation="fold") == [3]


def test_a_field_of_a_kind_the_instance_lacks_raises_value_error():
    fields = [{"name": "n", "label": "N", "kind": "app.parity"}]
    with pytest.raises(ValueError, match="app.parity") as raised:
        matcher({"version": 1, "locale": "en", "where": None}, fields)
    assert not isinstance(raised.value, FilteringError)


def test_relative_values_count_from_now():
    fields = [{"name": "at", "label": "At", "kind": "datetime"}]
    record = DEFAULT.parse("at:<+30min", fields, locale="sl", zone="UTC").record
    rows = [{"at": "2026-10-21T08:29Z"}, {"at": "2026-10-21T08:30Z"}]
    now = dt.datetime(2026, 10, 21, 10, tzinfo=dt.timezone(dt.timedelta(hours=2)))
    assert filter_rows(record, fields, rows, now=now) == rows[:1]
    assert filter_rows(record, fields, rows, now=now + dt.timedelta(minutes=1)) == rows
    assert filter_rows(record, fields, rows) == rows


def test_now_must_be_aware():
    fields = [{"name": "at", "label": "At", "kind": "datetime"}]
    record = DEFAULT.parse("at:<+30min", fields, locale="sl", zone="UTC").record
    with pytest.raises(ValueError, match="aware"):
        matcher(record, fields, now=dt.datetime(2026, 10, 21))  # noqa: DTZ001 - the naive value under test
