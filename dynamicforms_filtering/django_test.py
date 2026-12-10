from decimal import Decimal

import pytest

pytest.importorskip("django")

from django.core.exceptions import FieldDoesNotExist  # noqa: E402
from django.db import DataError, NotSupportedError  # noqa: E402
from django.db.models import F, Q, TextField, Value  # noqa: E402
from django.db.models.functions import Upper  # noqa: E402
from django.db.models.lookups import Exact, IContains  # noqa: E402

from .database import PathBinding  # noqa: E402
from .django import filter_q, PortableIRegex, regex_errors, register, REGISTRY, Unaccent  # noqa: E402
from .errors import FilteringError  # noqa: E402

FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "walk", "label": "Walk", "kind": "duration", "options": {"unit": "min"}},
    {"name": "level", "label": "Level", "kind": "app.level"},
]


class Model:
    """A model without relations."""

    class _meta:  # noqa: N801 - Django's attribute name
        @staticmethod
        def get_field(name):
            raise FieldDoesNotExist(name)


def record(where):
    return {"version": 1, "locale": "en", "where": where}


def condition(field, kind, op, value):
    return {"field": field, "kind": kind, "op": op, "value": value}


def test_text_conditions_are_django_lookups():
    fields = [{"name": "name", "label": "Name", "kind": "text", "options": {"foldDiacritics": False}}]
    where = {"all": [condition("name", "text", "contains", "nov"), condition("name", "text", "eq", "Ana")]}
    assert filter_q(record(where), fields, {"name": "person__surname"}, model=Model) == Q(
        person__surname__icontains="nov"
    ) & Q(person__surname__iexact="Ana")


def test_contains_and_eq_fold_diacritics_on_both_sides():
    column, operand = Unaccent(F("name")), Unaccent(Value("nov", output_field=TextField()))
    present = Q(name__isnull=False)
    contains = filter_q(record(condition("name", "text", "contains", "nov")), FIELDS[:1], model=Model)
    assert contains == present & Q(IContains(column, operand))
    eq = filter_q(record(condition("name", "text", "eq", "nov")), FIELDS[:1], model=Model)
    assert eq == present & Q(Exact(Upper(column), Upper(operand)))


def test_unaccent_runs_on_postgresql_and_sqlite_only():
    class Connection:
        vendor = "mysql"

    with pytest.raises(NotSupportedError, match="mysql"):
        Unaccent(F("name")).as_sql(None, Connection())


def test_a_regex_is_translated_for_the_database_it_runs_on():
    q = filter_q(record(condition("name", "text", "regex", "^a")), FIELDS[:2], model=Model)
    assert q == Q(name__isnull=False) & Q(PortableIRegex(F("name"), "^a"))


def test_a_duration_in_a_numeric_column():
    q = filter_q(
        record(condition("walk", "duration", "lt", 5400)), FIELDS[:2], {"walk": PathBinding("w", unit="h")}, model=Model
    )
    assert q == Q(w__lt=Decimal("1.5"))


def test_the_model_is_required():
    with pytest.raises(TypeError, match="queried model"):
        filter_q(record(condition("name", "text", "contains", "a")), FIELDS[:2], model=None)


class _Connection:
    def __init__(self, vendor):
        self.vendor = vendor


def test_a_regex_runs_on_postgresql_and_sqlite_only():
    lookup = PortableIRegex(F("name"), "^a")
    with pytest.raises(NotSupportedError, match="mysql"):
        lookup.as_sql(None, _Connection("mysql"))


def test_not_and_empty_groups():
    assert filter_q(None, FIELDS[:2], model=Model) == Q()
    assert filter_q(record({"not": {"all": []}}), FIELDS[:2], model=Model) == Q(pk__in=[])


def test_an_async_prepare_is_refused():
    class Binding:
        async def prepare(self, _conditions, _context):
            return None

        def condition(self, _condition, _context):
            return True

    with pytest.raises(TypeError, match="asynchronous"):
        filter_q(record(condition("name", "text", "contains", "a")), FIELDS[:2], {"name": Binding()}, model=Model)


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
        filter_q(where, FIELDS, filtering=filtering, model=Model)
    assert raised.value.error["code"] == "filtering.unsupported_operator"
    try:
        register("app.level", "gt", lambda c, binding, context: context.q(**{f"{binding.path}__gt": int(c["value"])}))
        assert filter_q(where, FIELDS, filtering=filtering, model=Model) == Q(level__gt=2)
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


def test_a_missing_extra_names_it(monkeypatch):
    import importlib
    import sys

    monkeypatch.delitem(sys.modules, "dynamicforms_filtering.django")
    for name in [name for name in sys.modules if name.split(".")[0] == "django"]:
        monkeypatch.setitem(sys.modules, name, None)
    with pytest.raises(ImportError, match=r'pip install "dynamicforms-filtering\[django\]"'):
        importlib.import_module("dynamicforms_filtering.django")
