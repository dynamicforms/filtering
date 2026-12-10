import re

import pytest

from .filtering import DEFAULT, Filtering, Limits, Operator
from .kinds import BaseKind, period_kind, scalar_kind
from .memory import matcher

_KM = re.compile(r"([0-9]+)km")


def _distance_row(value, _context):
    return value if isinstance(value, int) and not isinstance(value, bool) else None


DISTANCE = scalar_kind(
    "app.distance",
    read=lambda text, _field, _context: int(match[1]) if (match := _KM.fullmatch(text)) else None,
    key=lambda value, _context: value,
    row=_distance_row,
    format=lambda value, _context: f"{value}km",
    help=("units",),
)

DECADE = period_kind(
    "app.decade",
    read=lambda text, _field, _context: text if re.fullmatch(r"[0-9]{3}0s", text) else None,
    bounds=lambda value, _context: (int(value[:4]), int(value[:4]) + 10),
    row=lambda value, _context: value if isinstance(value, int) else None,
)


class NearKind(BaseKind):
    name = "app.near"
    syntax = ("near",)
    operators = ("near",)

    def read(self, text, _field, _context):
        return int(text) if text.isdigit() else None

    def match(self, condition, value, _context):
        return isinstance(value, int) and abs(value - condition["value"]) <= 1


FIELDS = [
    {"name": "trip", "label": "Trip", "kind": "app.distance"},
    {"name": "year", "label": "Year", "kind": ["app.decade", "app.near"]},
]


def test_extension_kinds_parse_validate_and_match():
    filtering = Filtering(kinds=[DISTANCE, DECADE, NearKind()], operators=[Operator("near", "~")])
    record = filtering.parse("trip:5km..10km year:1990s;~2001", FIELDS, locale="en").record
    assert record["where"]["all"][0]["any"] == [
        {
            "all": [
                {"field": "trip", "kind": "app.distance", "op": "gte", "value": 5},
                {"field": "trip", "kind": "app.distance", "op": "lte", "value": 10},
            ]
        }
    ]
    assert record["where"]["all"][1]["any"] == [
        {"field": "year", "kind": "app.decade", "op": "eq", "value": "1990s"},
        {"field": "year", "kind": "app.near", "op": "near", "value": 2001},
    ]
    assert filtering.validate(record, FIELDS) is None
    rows = [{"trip": 7, "year": 1995}, {"trip": 7, "year": 2002}, {"trip": 11, "year": 1990}, {"trip": 7, "year": 2003}]
    predicate = matcher(record, FIELDS, filtering=filtering)
    assert [index for index, row in enumerate(rows) if predicate(row)] == [0, 1]
    assert filtering.format("app.distance", 3, "en") == "3km"
    assert filtering.read("app.distance", "3km", "en") == 3


def test_extension_kind_help_comes_after_the_built_in_kinds():
    filtering = Filtering(kinds=[DISTANCE])
    sections = filtering.help([*FIELDS[:1], {"name": "n", "label": "N", "kind": "number"}], lambda key, _=None: key)
    assert [section["heading"] for section in sections] == [
        "filtering.help.syntax.heading",
        "filtering.help.kinds.number.heading",
        "filtering.help.kinds.app.distance.heading",
    ]


@pytest.mark.parametrize(
    "operator",
    [
        Operator("near", ""),
        Operator("near", ">~"),
        Operator("near", "!"),
        Operator("near", "~a"),
        Operator("near", "~1"),
        Operator("near", "~ "),
        Operator("near", '~"'),
        Operator("near", "~;"),
        Operator("near", ".."),
        Operator("near", "."),
        Operator("near", "-"),
        Operator("near", "~:"),
        Operator("near", ","),
        Operator("near", "~="),
        Operator("near", "~/"),
        Operator("near", "”"),
        Operator("near", "«"),
        Operator("eq", "~"),
        Operator("", "~"),
    ],
)
def test_invalid_operators(operator):
    with pytest.raises(ValueError, match="."):
        Filtering(operators=[operator])


@pytest.mark.parametrize("symbol", ["~", "≈", "~~", "\u001c"])
def test_valid_operator_symbols(symbol):
    assert Filtering(operators=[Operator("near", symbol)]).operators == {"near": symbol}


def test_conflicting_operators():
    with pytest.raises(ValueError, match="symbol"):
        Filtering(operators=[{"name": "a", "symbol": "~"}, {"name": "b", "symbol": "~"}])
    with pytest.raises(ValueError, match="name"):
        Filtering(operators=[{"name": "a", "symbol": "~"}, {"name": "a", "symbol": "~~"}])


def test_kind_registration_errors():
    with pytest.raises(ValueError, match="reserved"):
        Filtering(kinds=[scalar_kind("number", read=None, key=None, row=None)])
    with pytest.raises(ValueError, match="unknown syntax operator"):
        Filtering(kinds=[NearKind()])


@pytest.mark.parametrize(
    ("fields", "message"),
    [
        ([{"name": "a", "label": "A", "kind": "text"}] * 2, "Duplicate"),
        ([{"name": "a", "label": "", "kind": "text"}], "empty label"),
        ([{"name": "a", "label": "A", "kind": "app.x"}], "unregistered"),
        ([{"name": "a", "label": "A", "kind": "choice"}], "no choices"),
        (
            [{"name": "a", "label": "A", "kind": "choice", "options": {"choices": [{"value": "x", "label": "X"}] * 2}}],
            "duplicate",
        ),
        ([{"name": "a", "label": "A", "kind": "text", "bogus": 1}], "Unknown"),
    ],
)
def test_field_list_errors(fields, message):
    with pytest.raises(ValueError, match=message):
        DEFAULT.validate({"version": 1, "locale": "sl", "where": None}, fields)


def test_limits():
    assert Filtering().limits == Limits(1000, 500, 16, 200)
    assert Filtering(limits={"textLength": 10, "regex_length": 5}).limits == Limits(10, 500, 16, 5)
    with pytest.raises(ValueError, match="depth"):
        Filtering(limits={"depth": 0})
    with pytest.raises(ValueError, match="width"):
        Filtering(limits={"width": 3})


def test_read_takes_the_operand_as_plain():
    choices = {"choices": [{"value": "open", "label": "Open"}, {"value": "closed", "label": "Closed"}]}
    assert DEFAULT.read("choice", "o", "en", choices) == ["open", "closed"]
    assert DEFAULT.read("choice", "clos", "en", choices) == ["closed"]
    assert DEFAULT.read("text", "ab", "en") == "ab"
