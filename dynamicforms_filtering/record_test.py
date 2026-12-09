import json

import pytest

from .filtering import Filtering
from .record import dumps

FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "age", "label": "Age", "kind": "number"},
    {"name": "arrival", "label": "Arrival", "kind": ["datetime", "time"]},
    {
        "name": "status",
        "label": "Status",
        "kind": "choice",
        "options": {"choices": [{"value": "open", "label": "Open"}]},
    },
]
FILTERING = Filtering()


def record(where, **root):
    return {"version": 1, "locale": "sl", **root, "where": where}


def condition(field, kind, op, *value):
    node = {"field": field, "kind": kind, "op": op}
    if value:
        node["value"] = value[0]
    return node


def check(value):
    found = FILTERING.validate(value, FIELDS)
    return None if found is None else (found["code"].removeprefix("filtering."), found["path"], found["params"])


def test_valid_records():
    assert check(record(None)) is None
    assert check(record({"all": [], "term": {"text": "", "position": 0, "fields": None, "negated": True}})) is None
    assert check(record({"not": {"any": [condition("age", "number", "gt", "1.5")]}})) is None
    assert check(record(condition("arrival", "time", "lt", "09:00"), zone="Europe/Ljubljana")) is None
    assert check(record(condition("status", "choice", "in", ["open"]))) is None
    assert check(record(condition("name", "text", "empty"))) is None
    assert check({**record(None), "version": 1.0}) is None


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ([], ("invalid_record", "", {})),
        ({"version": 2, "anything": True}, ("unsupported_version", "/version", {"version": 2})),
        ({"version": "1", "locale": "sl", "where": None}, ("invalid_record", "/version", {})),
        ({"version": 1, "where": None}, ("invalid_record", "", {})),
        ({**record(None), "extra": 1}, ("invalid_record", "", {})),
        (record(None) | {"locale": "sl_SI"}, ("invalid_record", "/locale", {})),
        (record(None, zone=""), ("invalid_record", "/zone", {})),
        (record(None, zone="Mars/Olympus"), ("unknown_zone", "/zone", {"zone": "Mars/Olympus"})),
        (record({"all": {}}), ("invalid_record", "/where", {})),
        (record({"all": [], "any": []}), ("invalid_record", "/where", {})),
        (record({"not": condition("name", "text", "eq", "a"), "term": {}}), ("invalid_record", "/where", {})),
        (
            record({"any": [], "term": {"text": "", "position": -1, "fields": None}}),
            ("invalid_record", "/where", {}),
        ),
        (
            record({"any": [], "term": {"text": "", "position": 0, "fields": None, "negated": False}}),
            ("invalid_record", "/where", {}),
        ),
        (record({"all": [condition("x", "text", "eq", "a"), {"bad": 1}]}), ("invalid_record", "/where/all/1", {})),
        (record({"all": [condition("x", "text", "eq", "a")]}), ("unknown_field", "/where/all/0/field", {"field": "x"})),
        (
            record(condition("age", "text", "eq", "1")),
            ("unsupported_kind", "/where/kind", {"kind": "text", "field": "Age"}),
        ),
        (
            record(condition("age", "number", "contains", "1")),
            ("unsupported_operator", "/where/op", {"operator": "contains", "field": "Age"}),
        ),
        (record(condition("age", "number", "eq")), ("invalid_record", "/where", {})),
        (record(condition("name", "text", "empty", "")), ("invalid_record", "/where", {})),
        (
            record(condition("age", "number", "eq", "01")),
            ("invalid_value", "/where/value", {"value": "01", "field": "Age"}),
        ),
        (
            record(condition("age", "number", "eq", True)),
            ("invalid_value", "/where/value", {"value": "true", "field": "Age"}),
        ),
        (
            record(condition("arrival", "time", "eq", "9:00"), zone="UTC"),
            ("invalid_value", "/where/value", {"value": "9:00", "field": "Arrival"}),
        ),
        (record(condition("arrival", "time", "eq", "09:00")), ("zone_required", "/where/kind", {})),
        (record(condition("name", "text", "regex", "(a+)+")), ("invalid_regex", "/where/value", {})),
        (
            record(condition("status", "choice", "in", ["shut"])),
            ("invalid_value", "/where/value", {"value": "shut", "field": "Status"}),
        ),
    ],
)
def test_errors(value, expected):
    assert check(value) == expected


def test_structure_is_checked_before_the_conditions():
    value = record({"all": [condition("x", "text", "eq", "a"), condition("age", "number", "eq", float("nan"))]})
    assert check(value) == ("invalid_record", "/where/all/1", {})


def test_limits():
    filtering = Filtering(limits={"conditions": 1, "depth": 2})
    two = record({"all": [condition("age", "number", "eq", "1"), condition("age", "number", "eq", "2")]})
    assert filtering.validate(two, FIELDS)["path"] == "/where/all/1"
    deep = record({"all": [{"not": {"any": []}}]})
    assert filtering.validate(deep, FIELDS) == {
        "code": "filtering.too_complex",
        "path": "/where/all/0/not",
        "params": {"limit": 2},
    }


def test_a_record_of_any_depth_is_too_complex():
    where = condition("name", "text", "eq", "a")
    for level in range(200_000):
        where = {"not": where} if level % 2 else {"all": [where]}
    assert FILTERING.validate(record(where), FIELDS) == {
        "code": "filtering.too_complex",
        "path": "/where" + "/not/all/0" * 8,
        "params": {"limit": 16},
    }


def test_the_structure_of_a_record_of_any_depth_is_checked():
    where = {"field": "name", "kind": "text"}
    for _ in range(200_000):
        where = {"not": where}
    assert check(record(where)) == ("invalid_record", "/where" + "/not" * 200_000, {})


def test_a_value_of_any_depth_is_checked():
    value = float("nan")
    for level in range(200_000):
        value = [value] if level % 2 else {"v": value}
    assert check(record(condition("name", "text", "eq", value))) == ("invalid_record", "/where", {})


def test_a_json_value_of_any_depth_is_an_invalid_value():
    value = {"v": None, "w": [1, "č"]}
    for _ in range(200_000):
        value = [value, True]
    text = "[" * 200_000 + '{"v":null,"w":[1,"č"]}' + ",true]" * 200_000
    assert check(record(condition("name", "text", "eq", value))) == (
        "invalid_value",
        "/where/value",
        {"value": text, "field": "Name"},
    )


def test_dumps_writes_the_key_order_and_leaves_out_a_null_zone():
    value = {
        "where": {
            "term": {"fields": None, "position": 0, "text": "a"},
            "any": [{"value": "a", "op": "eq", "kind": "text", "field": "name"}],
        },
        "zone": None,
        "locale": "sl",
        "version": 1,
    }
    assert dumps(value) == (
        '{"version":1,"locale":"sl","where":{"any":[{"field":"name","kind":"text","op":"eq","value":"a"}],'
        '"term":{"text":"a","position":0,"fields":null}}}'
    )
    assert json.loads(dumps(record(condition("name", "text", "eq", "č")))) == record(
        condition("name", "text", "eq", "č")
    )
    assert "č" in dumps(record(condition("name", "text", "eq", "č")))
