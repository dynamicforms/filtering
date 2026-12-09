from decimal import Decimal

import pytest

pytest.importorskip("django")

from django.db import DataError  # noqa: E402
from django.db.models import F, Q  # noqa: E402

from .database import PathBinding  # noqa: E402
from .django import filter_q, PortableIRegex, regex_errors, register, REGISTRY  # noqa: E402
from .errors import FilteringError  # noqa: E402

FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "walk", "label": "Walk", "kind": "duration", "options": {"unit": "min"}},
    {"name": "level", "label": "Level", "kind": "app.level"},
]


def record(where):
    return {"version": 1, "locale": "en", "where": where}


def condition(field, kind, op, value):
    return {"field": field, "kind": kind, "op": op, "value": value}


def test_text_conditions_are_django_lookups():
    where = {"all": [condition("name", "text", "contains", "nov"), condition("name", "text", "eq", "Ana")]}
    assert filter_q(record(where), FIELDS[:2], {"name": "person__surname"}) == Q(person__surname__icontains="nov") & Q(
        person__surname__iexact="Ana"
    )


def test_a_regex_is_translated_for_the_database_it_runs_on():
    q = filter_q(record(condition("name", "text", "regex", "^a")), FIELDS[:2])
    assert q == Q(name__isnull=False) & Q(PortableIRegex(F("name"), "^a"))


def test_a_duration_in_a_numeric_column():
    q = filter_q(record(condition("walk", "duration", "lt", 5400)), FIELDS[:2], {"walk": PathBinding("w", unit="h")})
    assert q == Q(w__lt=Decimal("1.5"))


def test_not_and_empty_groups():
    assert filter_q(None, FIELDS[:2]) == Q()
    assert filter_q(record({"not": {"all": []}}), FIELDS[:2]) == Q(pk__in=[])


def test_an_async_prepare_is_refused():
    class Binding:
        async def prepare(self, _conditions, _context):
            return None

        def condition(self, _condition, _context):
            return True

    with pytest.raises(TypeError, match="asynchronous"):
        filter_q(record(condition("name", "text", "contains", "a")), FIELDS[:2], {"name": Binding()})


def test_an_extension_kind_needs_a_translator():
    from .filtering import Filtering
    from .kinds import scalar_kind

    level = scalar_kind(
        "app.level",
        read=lambda text, *_: text if text.isdigit() else None,
        key=lambda value, _context: int(value),
        row=lambda value, _context: value if isinstance(value, int) else None,
    )
    filtering = Filtering(kinds=[level])
    where = record(condition("level", "app.level", "gt", "2"))
    with pytest.raises(FilteringError) as raised:
        filter_q(where, FIELDS, filtering=filtering)
    assert raised.value.error["code"] == "filtering.unsupported_operator"
    try:
        register("app.level", "gt", lambda c, binding, context: context.q(**{f"{binding.path}__gt": int(c["value"])}))
        assert filter_q(where, FIELDS, filtering=filtering) == Q(level__gt=2)
    finally:
        REGISTRY._translators.pop(("app.level", "gt"))


class _DriverError(Exception):
    def __init__(self, sqlstate):
        super().__init__(sqlstate)
        self.sqlstate = sqlstate


def _data_error(sqlstate):
    try:
        raise DataError("rejected") from _DriverError(sqlstate)
    except DataError as exc:
        return exc


def test_regex_errors_converts_an_invalid_regular_expression():
    with pytest.raises(FilteringError) as raised, regex_errors():
        raise _data_error("2201B")
    assert raised.value.error == {"code": "filtering.invalid_regex", "params": {}}


def test_regex_errors_passes_other_data_errors():
    with pytest.raises(DataError), regex_errors():
        raise _data_error("22003")
