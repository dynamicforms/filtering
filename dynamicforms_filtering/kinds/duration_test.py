import datetime as dt

from decimal import Decimal

import pytest

from ..filtering import DEFAULT
from .duration import describe_duration, format_duration, read_duration, row_seconds, whole_seconds


@pytest.mark.parametrize(
    ("text", "decimal", "unit", "seconds"),
    [
        ("90min", ".", None, 5400),
        ("1h30min", ".", None, 5400),
        ("2d", ".", None, 172800),
        ("1h30min15s", ".", None, 5415),
        ("1H30MIN", ".", None, 5400),
        ("25h", ".", None, 90000),
        ("1h30", ".", None, 5400),
        ("1,5h", ",", None, 5400),
        ("1.5h", ".", None, 5400),
        ("0,5min", ",", None, 30),
        ("1:30", ".", None, 5400),
        ("0:45:30", ".", None, 2730),
        ("100:00", ".", None, 360000),
        ("30", ".", "min", 1800),
        ("1,5", ",", "h", 5400),
        ("0s", ".", None, 0),
        ("-5min", ".", None, -300),
        ("-1h30min", ".", None, -5400),
        ("-1,5h", ",", None, -5400),
        ("-1:30", ".", None, -5400),
        ("-5", ".", "min", -300),
        ("-0s", ".", None, 0),
    ],
)
def test_duration_forms(text, decimal, unit, seconds):
    assert read_duration(text, decimal, unit) == seconds


@pytest.mark.parametrize(
    ("text", "decimal", "unit"),
    [
        ("1h90min", ".", None),
        ("1d24h", ".", None),
        ("30min1h", ".", None),
        ("1h60", ".", None),
        ("1h5", ".", None),
        ("1.5h", ",", None),
        ("0,3s", ",", None),
        ("1:60", ".", None),
        ("30", ".", None),
        ("+5min", ".", None),
        ("--5min", ".", None),
        ("-", ".", "min"),
        ("- 5min", ".", None),
        ("30m", ".", None),
        ("", ".", None),
        ("h", ".", None),
    ],
)
def test_not_durations(text, decimal, unit):
    assert read_duration(text, decimal, unit) is None


def test_format_is_the_unit_sequence_without_zero_parts():
    assert format_duration(5400) == "1h30min"
    assert format_duration(90061) == "1d1h1min1s"
    assert format_duration(0) == "0s"
    assert format_duration(-5400) == "-1h30min"
    assert DEFAULT.read("duration", format_duration(-120), "sl") == -120
    assert DEFAULT.read("duration", format_duration(90000), "sl") == 90000


def test_description_has_a_space_between_number_and_unit():
    assert describe_duration(5400) == "1 h 30 min"
    assert describe_duration(90061) == "1 d 1 h 1 min 1 s"
    assert describe_duration(-120) == "-2 min"
    assert describe_duration(0) == "0 s"
    assert describe_duration(0, "min") == "0 min"


def test_row_seconds():
    assert row_seconds(30, "min") == 1800
    assert row_seconds(-2, "min") == -120
    assert row_seconds(dt.timedelta(minutes=-2)) == -120
    assert row_seconds(Decimal("1.5"), "h") == 5400
    assert row_seconds(dt.timedelta(minutes=30)) == 1800
    assert row_seconds("PT30M") == 1800
    assert row_seconds("P1DT0.5S") == Decimal("86400.5")
    assert row_seconds("PT") is None
    assert row_seconds("P") is None
    assert row_seconds(True) is None
    assert row_seconds(float("inf")) is None


@pytest.mark.parametrize(("value", "seconds"), [(60, 60), (-60.0, -60), (-0.0, 0), (1e3, 1000), (2**53 - 1, 2**53 - 1)])
def test_whole_seconds_are_ints(value, seconds):
    assert whole_seconds(value) == seconds
    assert type(whole_seconds(value)) is int


@pytest.mark.parametrize("value", [1.5, 2**53, 2.0**53, float("inf"), float("nan"), True, "60", None, Decimal(60)])
def test_whole_seconds_refuses_other_values(value):
    assert whole_seconds(value) is None
