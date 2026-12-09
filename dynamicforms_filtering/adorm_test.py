import asyncio
import datetime as dt

import pytest

pytest.importorskip("adorm")

from adorm import DataError, F, Q, Upper, Value  # noqa: E402
from adorm.query import Exact, IContains, LessThan  # noqa: E402

from .adorm import filter_q, FilteringUnaccent, FilteringWallTime, regex_errors  # noqa: E402
from .database import PathBinding  # noqa: E402
from .errors import FilteringError  # noqa: E402
from .regex import translate  # noqa: E402

FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "at", "label": "At", "kind": ["datetime", "time"]},
]


class Model:
    """A model without relations."""

    __adorm_relations__ = {}


def record(where, zone=None):
    result = {"version": 1, "locale": "en", "where": where}
    if zone:
        result["zone"] = zone
    return result


def condition(field, kind, op, value):
    return {"field": field, "kind": kind, "op": op, "value": value}


def test_text_conditions_are_adorm_lookups():
    fields = [{"name": "name", "label": "Name", "kind": "text", "options": {"foldDiacritics": False}}]
    q = asyncio.run(
        filter_q(record(condition("name", "text", "contains", "nov")), fields, {"name": "person__name"}, model=Model)
    )
    assert q == Q(person__name__icontains="nov")


def test_contains_and_eq_fold_diacritics_on_both_sides():
    column, operand = FilteringUnaccent(F("name")), FilteringUnaccent(Value("nov"))
    present = Q(name__isnull=False)
    contains = asyncio.run(filter_q(record(condition("name", "text", "contains", "nov")), FIELDS, model=Model))
    assert contains == present & Q(IContains(column, operand))
    eq = asyncio.run(filter_q(record(condition("name", "text", "eq", "nov")), FIELDS, model=Model))
    assert eq == present & Q(Exact(Upper(column), Upper(operand)))


def test_a_regex_is_translated_to_postgresql():
    q = asyncio.run(filter_q(record(condition("name", "text", "regex", r"^a\d")), FIELDS, model=Model))
    assert q == Q(name__iregex=translate(r"^a\d", "postgres"))


def test_the_time_of_a_datetime_column_is_its_wall_clock_time():
    where = record(condition("at", "time", "lt", "09:00"), zone="Europe/Ljubljana")
    q = asyncio.run(filter_q(where, FIELDS, {"at": PathBinding("at", source="datetime")}, model=Model))
    wall = FilteringWallTime(F("at"), Value("Europe/Ljubljana"))
    assert q == Q(at__isnull=False) & Q(LessThan(wall, dt.time(9)))


def test_an_async_prepare_is_awaited_once_with_every_condition_of_its_field():
    class Recipients:
        def __init__(self):
            self.calls = []

        async def prepare(self, conditions, _context):
            await asyncio.sleep(0)
            self.calls.append([c["value"] for c in conditions])
            return {"ana": [1, 2], "bor": [3]}

        def condition(self, condition, context):
            return context.q(pk__in=context.prepared[condition["value"]])

    binding = Recipients()
    where = {"any": [condition("name", "text", "contains", "ana"), condition("name", "text", "contains", "bor")]}
    q = asyncio.run(filter_q(record(where), FIELDS, {"name": binding}, model=Model))
    assert binding.calls == [["ana", "bor"]]
    assert q == Q(pk__in=[1, 2]) | Q(pk__in=[3])


def test_regex_errors_converts_an_invalid_regular_expression():
    with pytest.raises(FilteringError) as raised, regex_errors():
        raise DataError("invalid regular expression", sqlstate="2201B")
    assert raised.value.error == {"code": "filtering.invalid_regex", "params": {}}


def test_regex_errors_passes_other_data_errors():
    with pytest.raises(DataError), regex_errors():
        raise DataError("out of range", sqlstate="22003")


def test_a_missing_extra_names_it(monkeypatch):
    import importlib
    import sys

    monkeypatch.delitem(sys.modules, "dynamicforms_filtering.adorm")
    for name in [name for name in sys.modules if name.split(".")[0] == "adorm"]:
        monkeypatch.setitem(sys.modules, name, None)
    with pytest.raises(ImportError, match=r'pip install "dynamicforms-filtering\[adorm\]"'):
        importlib.import_module("dynamicforms_filtering.adorm")
