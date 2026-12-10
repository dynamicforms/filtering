from decimal import Decimal

import pytest

from ..filtering import DEFAULT

match_number = DEFAULT.kind("number").match


@pytest.mark.parametrize(
    ("text", "locale", "value"),
    [
        ("12", "sl", "12"),
        ("-12", "sl", "-12"),
        ("12,5", "sl", "12.5"),
        ("-0,25", "sl", "-0.25"),
        ("-0,50", "de", "-0.5"),
        ("12.5", "en", "12.5"),
        ("007", "en", "7"),
        ("-0", "en", "0"),
        ("0.000", "en", "0"),
        ("12.5", "sl", None),
        ("12,5", "en", None),
        ("1.000", "sl", None),
        ("1 000", "sl", None),
        ("+5", "en", None),
        ("5-", "en", None),
        (".5", "en", None),
        ("5.", "en", None),
        ("1e5", "en", None),
        ("--1", "en", None),
        ("١٢", "en", None),
    ],
)
def test_number_forms(text, locale, value):
    assert DEFAULT.read("number", text, locale) == value


def test_format_writes_the_locale_separator():
    assert DEFAULT.format("number", "-0.5", "sl") == "-0,5"
    assert DEFAULT.format("number", "12", "en") == "12"


def _context():
    from .base import FoldCollation, MatchContext

    base = DEFAULT.context("en")
    return MatchContext(base.locale, base.conventions, None, DEFAULT, collation=FoldCollation("en"))


@pytest.mark.parametrize(
    ("op", "value", "row", "expected"),
    [
        ("eq", "12", 12, True),
        ("eq", "12", 12.0, True),
        ("eq", "0.1", 0.1, True),
        ("eq", "0.1", Decimal("0.1"), True),
        ("gt", "1.5", 2, True),
        ("lte", "1.5", Decimal("1.50"), True),
        ("eq", "1", True, False),
        ("eq", "1", "1", False),
        ("gt", "1", float("inf"), False),
        ("lt", "1", float("nan"), False),
        ("eq", "1", Decimal("NaN"), False),
    ],
)
def test_number_matching(op, value, row, expected):
    condition = {"field": "n", "kind": "number", "op": op, "value": value}
    assert match_number(condition, row, _context()) is expected


@pytest.mark.parametrize(
    ("value", "text"),
    [
        (12, "12"),
        (12.5, "12.5"),
        (-0.25, "-0.25"),
        (-0.0, "0"),
        (0.1, "0.1"),
        (1e21, "1000000000000000000000"),
        (1.5e-7, "0.00000015"),
        (123456789.125, "123456789.125"),
        ("7", "7"),
    ],
)
def test_decimal_text_of_a_json_number(value, text):
    from .number import decimal_text

    assert decimal_text(value) == text


def test_a_json_number_is_read_like_its_decimal_string():
    from .number import is_number_value

    assert all(is_number_value(value) for value in (1, 12.5, -0.25, 0, 1e21, "12.5"))
    assert not any(is_number_value(value) for value in (float("nan"), float("inf"), "1.50", True, None))
    assert DEFAULT.format("number", -0.5, "sl") == "-0,5"
    condition = {"field": "n", "kind": "number", "op": "eq", "value": 0.1}
    assert match_number(condition, Decimal("0.1"), _context()) is True
    assert match_number(condition, 0.1, _context()) is True
    assert match_number({**condition, "op": "gt", "value": 12}, 12.5, _context()) is True
