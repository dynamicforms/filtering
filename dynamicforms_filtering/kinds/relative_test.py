import datetime as dt

from zoneinfo import ZoneInfo

import pytest

from ..periods import NEG_INF, ordinal, POS_INF
from .relative import (
    epoch_ms,
    format_relative,
    is_relative,
    needs_relative_zone,
    read_relative,
    relative_day_bounds,
    relative_instant_bounds,
    relative_seconds,
    relative_time_bounds,
)

NOW = epoch_ms(dt.datetime(2026, 10, 21, 8, 0, tzinfo=dt.UTC))
LJUBLJANA = ZoneInfo("Europe/Ljubljana")


class TestRead:
    @pytest.mark.parametrize(
        ("text", "seconds"),
        [("+30min", 1800), ("-7d", -604800), ("-1h30", -5400), ("+1,5h", 5400), ("-0:45", -2700), ("-0s", 0)],
    )
    def test_reads_a_sign_and_a_duration(self, text, seconds):
        assert read_relative(text, ",") == {"relative": seconds}

    @pytest.mark.parametrize("text", ["", "+", "30min", "+30", "+-5min", "+ 5min", "+1.5h"])
    def test_declines_other_texts(self, text):
        assert read_relative(text, ",") is None

    def test_formats_the_sign_and_the_shortest_sequence(self):
        assert format_relative({"relative": 5400}) == "+1h30min"
        assert format_relative({"relative": -604800}) == "-7d"
        assert format_relative({"relative": 0}) == "+0s"


class TestValue:
    @pytest.mark.parametrize("value", [{"relative": 0}, {"relative": -60}, {"relative": 2**53 - 1}])
    def test_accepts_integer_seconds(self, value):
        assert is_relative(value)

    @pytest.mark.parametrize(("seconds", "whole"), [(1.0, 1), (-0.0, 0), (1e3, 1000), (-60.0, -60)])
    def test_accepts_numbers_without_a_fraction_as_ints(self, seconds, whole):
        assert is_relative({"relative": seconds})
        assert relative_seconds({"relative": seconds}) == whole
        assert type(relative_seconds({"relative": seconds})) is int

    @pytest.mark.parametrize(
        "value",
        [
            {"relative": 2**53},
            {"relative": 1.5},
            {"relative": 2.0**53},
            {"relative": float("inf")},
            {"relative": float("nan")},
            {"relative": True},
            {"relative": 1, "x": 1},
            "+1min",
            None,
        ],
    )
    def test_refuses_other_values(self, value):
        assert not is_relative(value)

    def test_needs_a_zone_only_for_the_kinds_of_dates_and_times(self):
        assert needs_relative_zone({"kind": "date", "value": {"relative": 1}})
        assert not needs_relative_zone({"kind": "duration", "value": {"relative": 1}})
        assert not needs_relative_zone({"kind": "date", "value": "2026"})


class TestBounds:
    def test_an_instant_is_its_millisecond(self):
        start, end = relative_instant_bounds({"relative": 1800}, NOW)
        assert (start, end) == (NOW + 1_800_000, NOW + 1_800_001)

    def test_instants_past_the_years_are_unbounded(self):
        assert relative_instant_bounds({"relative": -(2**53 - 1)}, NOW)[0] == NEG_INF
        assert relative_instant_bounds({"relative": 2**53 - 1}, NOW)[1] == POS_INF

    def test_a_day_is_the_day_in_the_zone(self):
        late = epoch_ms(dt.datetime(2026, 10, 21, 23, 30, tzinfo=dt.UTC))
        day = ordinal(2026, 10, 22)
        assert relative_day_bounds({"relative": 0}, late, LJUBLJANA) == (day, day + 1)
        assert relative_day_bounds({"relative": 0}, late, ZoneInfo("America/New_York"))[0] == day - 1

    @pytest.mark.parametrize(
        ("now", "seconds", "zone", "expected"),
        [
            ((2026, 3, 29, 22, 30), -86400, "Europe/Ljubljana", (2026, 3, 29)),
            ((2026, 10, 24, 22, 30), 86400, "Europe/Ljubljana", (2026, 10, 26)),
            ((2026, 4, 4, 22, 30), -604800, "Europe/Ljubljana", (2026, 3, 29)),
            ((2026, 9, 7, 3, 30), -86400, "America/Santiago", (2026, 9, 6)),
            ((2026, 4, 5, 3, 30), -86400, "America/Santiago", (2026, 4, 3)),
            ((2026, 10, 24, 22, 30), 84600, "Europe/Ljubljana", (2026, 10, 26)),
        ],
    )
    def test_a_day_counts_wall_clock_days_across_dst(self, now, seconds, zone, expected):
        ms = epoch_ms(dt.datetime(*now, tzinfo=dt.UTC))
        day = ordinal(*expected)
        assert relative_day_bounds({"relative": seconds}, ms, ZoneInfo(zone)) == (day, day + 1)

    def test_a_time_of_day_counts_elapsed_time_across_dst(self):
        ms = epoch_ms(dt.datetime(2026, 10, 25, 0, 30, tzinfo=dt.UTC))
        assert relative_time_bounds({"relative": 3600}, ms, LJUBLJANA) == (9_000_000, 9_000_001)

    def test_days_past_the_years_are_the_first_and_last_day(self):
        assert relative_day_bounds({"relative": -(2**53 - 1)}, NOW, ZoneInfo("America/New_York"))[0] == 1
        last = dt.date.max.toordinal()
        assert relative_day_bounds({"relative": 2**53 - 1}, NOW, ZoneInfo("Asia/Tokyo")) == (last, last + 1)

    def test_a_time_of_day_is_the_wall_clock_time_in_the_zone(self):
        assert relative_time_bounds({"relative": 1800}, NOW, LJUBLJANA) == (37_800_000, 37_800_001)
        assert relative_time_bounds({"relative": 50400}, NOW, LJUBLJANA) == (0, 1)

    def test_now_must_be_aware(self):
        with pytest.raises(ValueError, match="aware"):
            epoch_ms(dt.datetime(2026, 10, 21))  # noqa: DTZ001 - the naive value under test
