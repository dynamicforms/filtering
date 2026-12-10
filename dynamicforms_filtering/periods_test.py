import datetime as dt

import pytest

from .conventions import conventions
from .periods import (
    canonical_zone,
    date_bounds,
    day_start,
    format_date,
    format_time,
    is_date_value,
    MAX_ORDINAL,
    ordinal,
    read_date,
    read_time,
    row_instant,
    row_time_of_day,
    time_bounds,
    wall_to_instant,
    weeks_in_year,
    zone_info,
)

SL, EN, EN_GB, JA = (conventions(tag) for tag in ("sl", "en", "en-GB", "ja"))


@pytest.mark.parametrize(
    ("text", "locale", "expected"),
    [
        ("2026", SL, "2026"),
        ("Q1.2026", SL, "2026-Q1"),
        ("q4.2026", EN, "2026-Q4"),
        ("W32.2026", SL, "2026-W32"),
        ("w1.2026", SL, "2026-W01"),
        ("W53.2026", SL, "2026-W53"),
        ("2026-08", JA, "2026-08"),
        ("2026-8", SL, "2026-08"),
        ("2026-10-21", EN, "2026-10-21"),
        ("21.10.2026", SL, "2026-10-21"),
        ("21/10/2026", SL, "2026-10-21"),
        ("21-10-2026", SL, "2026-10-21"),
        ("1.2.2026", SL, "2026-02-01"),
        ("21/10/2026", EN_GB, "2026-10-21"),
        ("10/21/2026", EN, "2026-10-21"),
        ("2026/10/21", JA, "2026-10-21"),
        ("2026.10.21", JA, "2026-10-21"),
        ("8.2026", SL, "2026-08"),
        ("08.2026", SL, "2026-08"),
        ("8/2026", EN, "2026-08"),
        ("2026/8", JA, "2026-08"),
        ("29.2.2028", SL, "2028-02-29"),
        ("0001", SL, "0001"),
    ],
)
def test_date_forms(text, locale, expected):
    assert read_date(text, locale) == expected


@pytest.mark.parametrize(
    ("text", "locale"),
    [
        ("0000", SL),
        ("202", SL),
        ("20266", SL),
        ("26", SL),
        ("31.02.2026", SL),
        ("29.2.2026", SL),
        ("0.1.2026", SL),
        ("1.0.2026", SL),
        ("2026-02-30", SL),
        ("2026-13", SL),
        ("0.2026", SL),
        ("13.2026", SL),
        ("2026.8", SL),
        ("2026/8", EN),
        ("8/2026", JA),
        ("21.10/2026", SL),
        ("21.10.26", SL),
        ("21.10", SL),
        ("021.10.2026", SL),
        ("10/21/2026", EN_GB),
        ("W53.2025", SL),
        ("W0.2026", SL),
        ("Q5.2026", SL),
        ("Q1/2026", SL),
        ("٢٠٢٦", SL),
    ],
)
def test_not_dates(text, locale):
    assert read_date(text, locale) is None


def test_weeks_and_bounds():
    assert weeks_in_year(2026) == 53
    assert weeks_in_year(2025) == 52
    assert date_bounds("2026-W01") == (ordinal(2025, 12, 29), ordinal(2026, 1, 5))
    assert date_bounds("2026-Q4") == (ordinal(2026, 10, 1), ordinal(2027, 1, 1))
    assert date_bounds("2026-12") == (ordinal(2026, 12, 1), ordinal(2027, 1, 1))
    assert date_bounds("9999") == (ordinal(9999, 1, 1), ordinal(10000, 1, 1))
    assert is_date_value("2026-W53")
    assert not is_date_value("2025-W53")
    assert not is_date_value("2026-8")
    assert not is_date_value("2026-02-30")


@pytest.mark.parametrize(
    ("value", "locale", "text"),
    [
        ("2026", SL, "2026"),
        ("2026-Q1", EN, "Q1.2026"),
        ("2026-W05", SL, "W5.2026"),
        ("2026-08", SL, "8.2026"),
        ("2026-08", EN, "8/2026"),
        ("2026-08", JA, "2026/8"),
        ("2026-08-05", SL, "5.8.2026"),
        ("2026-08-05", EN, "8/5/2026"),
        ("2026-08-05", EN_GB, "5/8/2026"),
        ("2026-08-05", conventions("root"), "2026-8-5"),
    ],
)
def test_format_date_parses_back(value, locale, text):
    assert format_date(value, locale) == text
    assert read_date(text, locale) == value


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("9:00", "09:00"),
        ("09:05:30", "09:05:30"),
        ("23:59", "23:59"),
        ("0:00", "00:00"),
        ("9am", "09:00"),
        ("12am", "00:00"),
        ("12pm", "12:00"),
        ("1:30PM", "13:30"),
        ("11:59:59pm", "23:59:59"),
        ("24:00", None),
        ("9:60", None),
        ("9:0", None),
        ("0am", None),
        ("13pm", None),
        ("9 am", None),
        ("9", None),
    ],
)
def test_time_forms(text, expected):
    assert read_time(text) == expected


def test_time_bounds_and_format():
    assert time_bounds("23:59") == (86_340_000, 86_400_000)
    assert time_bounds("09:00:30") == (32_430_000, 32_431_000)
    assert format_time("00:00", EN) == "12:00am"
    assert format_time("13:05:09", EN) == "1:05:09pm"
    assert format_time("09:00", SL) == "9:00"


def test_wall_clock_in_a_gap_is_the_first_instant_after_it():
    santiago = zone_info("America/Santiago")
    instant = wall_to_instant(dt.datetime(2026, 9, 6), santiago)
    assert instant == row_instant("2026-09-06T04:00:00Z", santiago)
    assert wall_to_instant(dt.datetime(2026, 9, 6, 0, 30), santiago) == instant


def test_wall_clock_in_an_overlap_is_its_first_occurrence():
    ljubljana = zone_info("Europe/Ljubljana")
    assert wall_to_instant(dt.datetime(2026, 10, 25, 2, 30), ljubljana) == row_instant(
        "2026-10-25T02:30:00+02:00", ljubljana
    )


@pytest.mark.parametrize("value", ["2026-02-30", "2026-01-01T24:00", "2026-01-01T10:60", "2026-01-01 10:00", "x", 5])
def test_invalid_datetime_row_values(value):
    assert row_instant(value, zone_info("UTC")) is None


def test_datetime_row_values():
    utc = zone_info("UTC")
    assert row_instant("1970-01-01T00:00:01.9999Z", utc) == 1999
    assert row_instant("1970-01-01T01:00+0100", utc) == 0
    assert row_instant(dt.date(1970, 1, 2), utc) == 86_400_000
    assert row_instant(dt.datetime(1970, 1, 1, tzinfo=dt.UTC), utc) == 0


def test_time_of_day_row_values():
    ljubljana = zone_info("Europe/Ljubljana")
    assert row_time_of_day("09:30", ljubljana) == 34_200_000
    assert row_time_of_day("2026-07-01T07:00:00Z", ljubljana) == 32_400_000
    assert row_time_of_day("2026-07-01T09:00", ljubljana) == 32_400_000
    assert row_time_of_day(dt.time(9, 0, 0, 1500), ljubljana) == 32_400_001
    assert row_time_of_day("9:30", ljubljana) is None


def test_zone_names():
    assert zone_info("Europe/Ljubljana") is not None
    assert zone_info("Mars/Olympus") is None
    assert zone_info("/etc/localtime") is None
    assert zone_info("") is None


@pytest.mark.parametrize(
    ("name", "canonical"),
    [
        ("America/Santiago", "America/Santiago"),
        ("Europe/Ljubljana", "Europe/Belgrade"),
        ("Asia/Calcutta", "Asia/Kolkata"),
        ("Europe/Kiev", "Europe/Kyiv"),
        ("US/Pacific", "America/Los_Angeles"),
        ("EST", "America/Panama"),
        ("UTC", "Etc/UTC"),
    ],
)
def test_names_of_the_zone_table_resolve_to_their_zone(name, canonical):
    assert canonical_zone(name) == canonical
    assert zone_info(name) is not None


@pytest.mark.parametrize("name", ["localtime", "posixrules", "Factory", "EST5EDT", "right/UTC", "utc", None, 42])
def test_names_outside_the_zone_table(name):
    assert canonical_zone(name) is None
    if isinstance(name, str):
        assert zone_info(name) is None


def test_datetime_row_values_at_the_year_limits():
    santiago = zone_info("America/Santiago")
    ljubljana = zone_info("Europe/Ljubljana")
    assert row_instant("9999-12-31T23:59:59", santiago) == 253_402_311_599_000
    assert row_instant("0001-01-01T00:00", ljubljana) == -62_135_601_720_000
    assert row_instant("0001-01-01T00:30+05:00", ljubljana) == -62_135_613_000_000
    assert row_time_of_day("0001-01-01T00:30+05:00", zone_info("Etc/GMT-14")) == 34_200_000
    assert row_time_of_day("9999-12-31T23:30-05:00", zone_info("Etc/GMT-14")) == 66_600_000


def test_the_first_and_last_day_have_open_ends():
    utc = zone_info("UTC")
    assert day_start(1, utc) == float("-inf")
    assert day_start(MAX_ORDINAL, utc) == 253_402_214_400_000
    assert day_start(MAX_ORDINAL + 1, utc) == float("inf")
