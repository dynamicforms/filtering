import pytest

from .filtering import Filtering, Operator
from .parse import tokenize

FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "surname", "label": "Surname", "kind": "text"},
    {"name": "age", "label": "Age", "kind": "number"},
    {"name": "created", "label": "Date created", "kind": "date"},
    {"name": "walk", "label": "Walk", "aliases": ["hoja"], "kind": "duration", "options": {"unit": "min"}},
    {"name": "arrival", "label": "Arrival", "kind": ["datetime", "time"], "search": False},
    {"name": "stevilka", "label": "Številka", "kind": "text", "search": False},
]
FILTERING = Filtering()


def parse(text, locale="en-GB", zone="Europe/Ljubljana", fields=FIELDS, filtering=FILTERING):
    return filtering.parse(text, fields, locale=locale, zone=zone)


def terms(text, **options):
    result = parse(text, **options)
    assert result.error is None, result.error
    return result.record["where"]["all"]


def error(text, **options):
    result = parse(text, **options)
    assert result.record is None
    return result.error["code"].removeprefix("filtering."), result.error.get("position"), result.error["params"]


def test_blank_text_selects_every_row():
    assert parse("").record == {"version": 1, "locale": "en-GB", "zone": "Europe/Ljubljana", "where": None}
    assert parse(" \t　 ", zone=None).record == {"version": 1, "locale": "en-GB", "where": None}
    assert parse('"" ;;').record["where"] is None


def test_terms_carry_their_text_and_position():
    found = terms(' novak  12\tbled "Cesta svobode"')
    assert [(term["term"]["text"], term["term"]["position"]) for term in found] == [
        ("novak", 1),
        ("12", 8),
        ("bled", 11),
        ('"Cesta svobode"', 16),
    ]
    assert found[3]["any"][0] == {"field": "name", "kind": "text", "op": "contains", "value": "Cesta svobode"}


def test_positions_count_code_points():
    assert error("😀😀 age:x") == ("invalid_value", 7, {"value": "x", "field": "Age"})
    assert terms("𝒜 b")[1]["term"]["position"] == 2


def test_free_text_resolves_every_searchable_field_and_kind_in_order():
    any_ = terms("12")[0]["any"]
    assert any_ == [
        {"field": "name", "kind": "text", "op": "contains", "value": "12"},
        {"field": "surname", "kind": "text", "op": "contains", "value": "12"},
        {"field": "age", "kind": "number", "op": "eq", "value": "12"},
        {"field": "walk", "kind": "duration", "op": "eq", "value": 720},
    ]


def test_free_text_without_resolution_matches_nothing():
    assert terms("/x/", fields=FIELDS[2:4])[0]["any"] == []


def test_prefix_matches_every_label_containing_it():
    term = terms("NAME:novak")[0]
    assert term["term"]["fields"] == ["name", "surname"]
    assert [node["field"] for node in term["any"]] == ["name", "surname"]


def test_quoted_prefix_matches_the_whole_label():
    assert terms('"name":x')[0]["term"]["fields"] == ["name"]
    assert terms('"Date created":2026')[0]["term"]["fields"] == ["created"]
    assert terms("„Name“:x")[0]["term"]["fields"] == ["name"]
    assert terms("»Name«:x")[0]["term"]["fields"] == ["name"]


def test_prefix_ignores_diacritics_and_matches_aliases():
    assert terms("stev:1")[0]["term"]["fields"] == ["stevilka"]
    assert terms("hoja:<30")[0]["any"] == [{"field": "walk", "kind": "duration", "op": "lt", "value": 1800}]


def test_prefix_without_a_field_is_part_of_the_value():
    assert terms("12:30")[0]["any"][0]["value"] == "12:30"
    assert terms("foo:")[0]["any"][0]["value"] == "foo:"
    assert terms(":name")[0]["any"][0]["value"] == ":name"
    assert terms("name:a:b")[0]["any"][0]["value"] == "a:b"


@pytest.mark.parametrize(
    ("text", "op", "value"),
    [
        ("name:x", "contains", "x"),
        ("name:=x", "eq", "x"),
        ("name:>x", "gt", "x"),
        ("name:>=x", "gte", "x"),
        ("name:<x", "lt", "x"),
        ("name:<=x", "lte", "x"),
        ("name:/^x/", "regex", "^x"),
        ('name:/"a;b"/', "regex", "a;b"),
        ("name:a>5", "contains", "a>5"),
        ("name:==x", "eq", "=x"),
        ("name://", "contains", "//"),
        ("name:/abc/def", "contains", "/abc/def"),
        ('name:">x"', "contains", ">x"),
    ],
)
def test_syntax_operators(text, op, value):
    assert terms(text)[0]["any"][0] == {"field": "name", "kind": "text", "op": op, "value": value}


def test_empty_and_ranges():
    assert terms('age:=""')[0]["any"] == [{"field": "age", "kind": "number", "op": "empty"}]
    assert terms("age:1..5")[0]["any"] == [
        {
            "all": [
                {"field": "age", "kind": "number", "op": "gte", "value": "1"},
                {"field": "age", "kind": "number", "op": "lte", "value": "5"},
            ]
        }
    ]
    assert terms("age:..5")[0]["any"] == [{"field": "age", "kind": "number", "op": "lte", "value": "5"}]


def test_negation_and_alternatives():
    node = terms("!name:novak;;>=m")[0]
    assert node["not"]["term"] == {
        "text": "!name:novak;;>=m",
        "position": 0,
        "fields": ["name", "surname"],
        "negated": True,
    }
    assert [(item["field"], item["op"]) for item in node["not"]["any"]] == [
        ("name", "contains"),
        ("name", "gte"),
        ("surname", "contains"),
        ("surname", "gte"),
    ]
    assert terms("!!x")[0]["not"]["any"][0]["value"] == "!x"


def test_multi_kind_field():
    assert terms("arrival:21.10.2026")[0]["any"] == [
        {"field": "arrival", "kind": "datetime", "op": "eq", "value": "2026-10-21"}
    ]
    assert terms("arrival:<9:00")[0]["any"] == [{"field": "arrival", "kind": "time", "op": "lt", "value": "09:00"}]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ('novak "Cesta svobode', ("unterminated_quote", 6, {})),
        ('„a"', ("unterminated_quote", 0, {})),
        ('> "x', ("missing_operand", 0, {})),
        ("name:>", ("missing_operand", 5, {})),
        ("=", ("missing_operand", 0, {})),
        ('name:>=""', ("missing_operand", 5, {})),
        ("a ..", ("empty_range", 2, {})),
        ("name:", ("empty_value", 4, {})),
        ('name:"";;', ("empty_value", 4, {})),
        ("!name:", ("empty_value", 5, {})),
        ("!", ("empty_negation", 0, {})),
        ('x !""', ("empty_negation", 2, {})),
        ("/(a+)+/", ("invalid_regex", 0, {})),
        ("age:abc", ("invalid_value", 4, {"value": "abc", "field": "Age"})),
        ("age:1..x", ("invalid_value", 4, {"value": "1..x", "field": "Age"})),
        ("age:1...5", ("invalid_value", 4, {"value": "1...5", "field": "Age"})),
        ("age:/1/", ("unsupported_operator", 4, {"operator": "regex", "field": "Age"})),
        ("age:1;x;/1/", ("invalid_value", 6, {"value": "x", "field": "Age"})),
        ("age:>;x", ("missing_operand", 4, {})),
    ],
)
def test_errors(text, expected):
    assert error(text) == expected


def test_zone_errors():
    assert error("arrival:9:00", zone=None) == ("zone_required", 0, {})
    assert error("x arrival:>;9:00", zone=None) == ("missing_operand", 10, {})
    assert error("x", zone="Mars/Olympus") == ("unknown_zone", None, {"zone": "Mars/Olympus"})
    assert parse("age:1", zone=None).error is None


def test_limits():
    small = Filtering(limits={"text_length": 5, "conditions": 3})
    assert error("abcdef", filtering=small) == ("too_long", 5, {"limit": 5})
    assert error("a b", filtering=small) == ("too_complex", 2, {"limit": 3})
    assert error("name:/abc/", filtering=Filtering(limits={"regexLength": 2})) == ("invalid_regex", 5, {})
    assert error("x", filtering=Filtering(limits={"depth": 1})) == ("too_complex", 0, {"limit": 1})


def test_extension_operator_is_recognised_before_range():
    filtering = Filtering(operators=[Operator("near", "~"), Operator("far", "~~")])
    tokens, _ = tokenize("name:~~a..b")
    assert len(tokens) == 1
    parser_result = filtering.parse("name:~~a..b", FIELDS, locale="en", zone=None)
    assert parser_result.error == {
        "code": "filtering.unsupported_operator",
        "position": 5,
        "params": {"operator": "far", "field": "Name"},
    }


def test_malformed_locale_and_fields_raise():
    with pytest.raises(ValueError, match="BCP 47"):
        parse("x", locale="en_GB")
    with pytest.raises(ValueError, match="Duplicate"):
        parse("x", fields=FIELDS + FIELDS[:1])
