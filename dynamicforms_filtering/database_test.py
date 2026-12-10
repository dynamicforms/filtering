import datetime as dt

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

import pytest

from .database import Backend, BUILT_IN_TRANSLATORS, PathBinding, Plan, Registry
from .errors import FilteringError

FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "code", "label": "Code", "kind": "text", "options": {"foldDiacritics": False}},
    {"name": "age", "label": "Age", "kind": "number"},
    {"name": "born", "label": "Born", "kind": "date"},
    {"name": "at", "label": "At", "kind": ["datetime", "time"]},
    {"name": "clock", "label": "Clock", "kind": "time"},
    {"name": "walk", "label": "Walk", "kind": "duration"},
    {"name": "status", "label": "Status", "kind": "choice", "options": {"choices": [{"value": "o", "label": "Open"}]}},
]


@dataclass(frozen=True)
class Q:
    """A condition tree that compares by value."""

    op: str
    parts: tuple

    def __and__(self, other: "Q") -> "Q":
        return Q("and", (self, other))

    def __or__(self, other: "Q") -> "Q":
        return Q("or", (self, other))

    def __invert__(self) -> "Q":
        return Q("not", (self,))


def lookup(key: str, value: Any) -> Q:
    return Q("q", ((key, value),))


class FakeBackend(Backend):
    def q(self, *args: Any, **kwargs: Any) -> Q:
        return Q("q", args + tuple(sorted(kwargs.items())))

    def regex(self, path: str, pattern: str) -> Q:
        return Q("regex", (path, pattern))

    def unaccented(self, path: str, name: str, value: str) -> Q:
        return lookup(f"{path}__unaccent__{name}", value)

    def compare(self, lhs: Any, name: str, value: Any) -> Q:
        return Q(name, (lhs, value))

    def wall_time(self, path: str, zone: str) -> Any:
        return ("wall", path, zone)

    def is_many(self, _model: Any, path: str) -> bool:
        return path.startswith("items__")

    def each(self, model: Any, q: Any) -> Q:
        return Q("each", (model, q))


EMPTY = Q("q", ())
NOTHING = lookup("pk__in", [])


def condition(field: str, kind: str, op: str, *value: Any) -> dict:
    result = {"field": field, "kind": kind, "op": op}
    if value:
        result["value"] = value[0]
    return result


def record(where: Any, zone: str | None = "Europe/Ljubljana") -> dict:
    result = {"version": 1, "locale": "sl", "where": where}
    if zone is not None:
        result["zone"] = zone
    return result


def plan(
    where: Any,
    bindings: Any = None,
    *,
    model: Any = "app.Row",
    registry: Registry | None = None,
    now: dt.datetime | None = None,
    **kwargs,
) -> Plan:
    return Plan(
        record(where, **kwargs),
        FIELDS,
        bindings,
        filtering=None,
        backend=FakeBackend(),
        registry=registry or Registry(BUILT_IN_TRANSLATORS),
        model=model,
        now=now,
    )


def build(where: Any, bindings: Any = None, **kwargs) -> Any:
    return plan(where, bindings, **kwargs).q()


NOW = dt.datetime(2026, 10, 21, 22, 30, tzinfo=dt.UTC)


class TestPathBinding:
    def test_refuses_an_empty_path(self):
        with pytest.raises(ValueError, match="non-empty path"):
            PathBinding("")

    def test_refuses_an_unknown_source(self):
        with pytest.raises(ValueError, match="source"):
            PathBinding("at", source="date")  # type: ignore[arg-type]

    def test_refuses_an_unknown_unit(self):
        with pytest.raises(ValueError, match="unit"):
            PathBinding("walk", unit="week")

    def test_to_db_converts_values(self):
        assert PathBinding("x", to_db=str).db(5) == "5"
        assert PathBinding("x").db(5) == 5


class TestRegistry:
    def test_register_replaces_and_copy_is_independent(self):
        registry = Registry()
        registry.register("text", "eq", lambda *_: True)
        copy = registry.copy()
        copy.register("text", "eq", lambda *_: False)
        assert registry.get("text", "eq")(None, None, None) is True
        assert copy.get("text", "eq")(None, None, None) is False
        assert registry.get("text", "contains") is None

    def test_refuses_a_translator_that_is_not_callable(self):
        with pytest.raises(TypeError):
            Registry().register("text", "eq", "icontains")  # type: ignore[arg-type]


class TestGroups:
    def test_no_record_and_where_null_select_every_row(self):
        assert (
            Plan(None, FIELDS, None, filtering=None, backend=FakeBackend(), registry=Registry(), model="app.Row").q()
            == EMPTY
        )
        assert build(None) == EMPTY

    def test_empty_all_and_any(self):
        assert build({"all": []}) == EMPTY
        assert build({"any": []}) == NOTHING

    def test_not_of_an_empty_all_selects_no_row(self):
        assert build({"not": {"all": []}}) == NOTHING
        assert build({"not": {"any": []}}) == EMPTY

    def test_constants_fold_into_groups(self):
        contains = condition("name", "text", "contains", "a")
        assert build({"all": [{"all": []}, contains]}) == lookup("name__unaccent__icontains", "a")
        assert build({"all": [{"any": []}, contains]}) == NOTHING
        assert build({"any": [{"all": []}, contains]}) == EMPTY
        assert build({"any": [{"any": []}, contains]}) == lookup("name__unaccent__icontains", "a")

    def test_groups_combine_conditions(self):
        a, b = condition("name", "text", "contains", "a"), condition("name", "text", "eq", "b")
        qa, qb = lookup("name__unaccent__icontains", "a"), lookup("name__unaccent__iexact", "b")
        assert build({"all": [a, b]}) == qa & qb
        assert build({"any": [a, {"not": b}]}) == qa | ~qb


class TestTranslators:
    def test_text(self):
        assert build(condition("name", "text", "regex", "^a")) == Q("regex", ("name", "^a"))
        assert build(condition("name", "text", "gte", "m")) == lookup("name__gte", "m")
        assert build(condition("name", "text", "empty")) == lookup("name__isnull", True) | lookup("name__exact", "")

    def test_text_folds_diacritics_unless_the_field_keeps_them(self):
        assert build(condition("name", "text", "contains", "č")) == lookup("name__unaccent__icontains", "č")
        assert build(condition("code", "text", "contains", "č")) == lookup("code__icontains", "č")
        assert build(condition("code", "text", "eq", "č")) == lookup("code__iexact", "č")

    def test_number_compares_decimals(self):
        assert build(condition("age", "number", "eq", "12.5")) == lookup("age__exact", Decimal("12.5"))
        assert build(condition("age", "number", "gt", 0.1)) == lookup("age__gt", Decimal("0.1"))
        assert build(condition("age", "number", "empty")) == lookup("age__isnull", True)

    def test_date_periods(self):
        day = condition("born", "date", "eq", "2026-08")
        assert build(day) == lookup("born__gte", dt.date(2026, 8, 1)) & lookup("born__lt", dt.date(2026, 9, 1))
        assert build(condition("born", "date", "gt", "2026")) == lookup("born__gte", dt.date(2027, 1, 1))
        assert build(condition("born", "date", "lte", "2026-W01")) == lookup("born__lt", dt.date(2026, 1, 5))

    def test_date_periods_at_the_end_of_the_calendar(self):
        assert build(condition("born", "date", "gt", "9999")) == NOTHING
        assert build(condition("born", "date", "lte", "9999-12")) == lookup("born__isnull", False)
        assert build(condition("born", "date", "eq", "9999")) == lookup("born__gte", dt.date(9999, 1, 1))

    def test_datetime_periods_are_instants_in_the_record_zone(self):
        q = build(condition("at", "datetime", "eq", "2026-10-25"))
        start = dt.datetime(2026, 10, 24, 22, tzinfo=dt.UTC)
        assert q == lookup("at__gte", start) & lookup("at__lt", start + dt.timedelta(hours=25))

    def test_time_periods(self):
        q = build(condition("clock", "time", "eq", "09:00:30"))
        assert q == lookup("clock__gte", dt.time(9, 0, 30)) & lookup("clock__lt", dt.time(9, 0, 31))
        assert build(condition("clock", "time", "lte", "23:59")) == lookup("clock__isnull", False)
        assert build(condition("clock", "time", "gt", "23:59")) == NOTHING
        assert build(condition("clock", "time", "lt", "00:00")) == lookup("clock__lt", dt.time(0))

    def test_time_of_a_datetime_column_is_its_wall_clock_time(self):
        q = build(condition("at", "time", "lt", "09:00"), {"at": PathBinding("at", source="datetime")})
        wall = ("wall", "at", "Europe/Ljubljana")
        assert q == lookup("at__isnull", False) & Q("lt", (wall, dt.time(9)))

    def test_relative_values_resolve_at_now(self):
        ahead = {"relative": 1800}
        q = build(condition("born", "date", "eq", ahead), now=NOW)
        assert q == lookup("born__gte", dt.date(2026, 10, 22)) & lookup("born__lt", dt.date(2026, 10, 23))
        instant = NOW + dt.timedelta(minutes=30)
        assert build(condition("at", "datetime", "lte", ahead), now=NOW) == lookup(
            "at__lt", instant + dt.timedelta(milliseconds=1)
        )
        assert build(condition("clock", "time", "lt", ahead), now=NOW) == lookup("clock__lt", dt.time(1, 0))

    def test_relative_instants_past_the_years_are_unbounded(self):
        back = {"relative": -(2**53 - 1)}
        assert build(condition("at", "datetime", "lt", back), now=NOW) == NOTHING
        assert build(condition("at", "datetime", "gte", back), now=NOW) == lookup("at__isnull", False)

    def test_duration(self):
        assert build(condition("walk", "duration", "lt", 1800)) == lookup("walk__lt", dt.timedelta(minutes=30))
        q = build(condition("walk", "duration", "eq", 1800), {"walk": PathBinding("walk", unit="h")})
        assert q == lookup("walk__exact", Decimal("0.5"))

    def test_choice(self):
        assert build(condition("status", "choice", "in", ["o"])) == lookup("status__in", ["o"])

    def test_to_db_converts_every_compared_value(self):
        q = build(condition("status", "choice", "in", ["o"]), {"status": PathBinding("state", to_db=str.upper)})
        assert q == lookup("state__in", ["O"])


class TestBindings:
    def test_a_path_string(self):
        assert build(condition("name", "text", "contains", "a"), {"name": "person__name"}) == lookup(
            "person__name__unaccent__icontains", "a"
        )

    def test_a_multi_valued_path_is_one_subquery_per_condition(self):
        a, b = condition("name", "text", "contains", "a"), condition("name", "text", "contains", "b")
        q = build({"all": [a, b]}, {"name": "items__name"}, model="app.Row")
        each_a = Q("each", ("app.Row", lookup("items__name__unaccent__icontains", "a")))
        each_b = Q("each", ("app.Row", lookup("items__name__unaccent__icontains", "b")))
        assert q == each_a & each_b

    def test_a_plan_needs_the_model(self):
        with pytest.raises(TypeError, match="queried model"):
            build(condition("name", "text", "contains", "a"), {"name": "items__name"}, model=None)

    def test_bindings_of_unknown_fields_are_refused(self):
        with pytest.raises(ValueError, match="not in the field list"):
            build(None, {"nope": "x"})

    def test_a_binding_without_condition_is_refused(self):
        with pytest.raises(ValueError, match="neither a path"):
            build(None, {"name": object()})

    def test_a_custom_binding_with_prepare(self):
        class Recipients:
            def __init__(self):
                self.calls = []

            def prepare(self, conditions, _context):
                self.calls.append([c["value"] for c in conditions])
                return {c["value"]: len(c["value"]) for c in conditions}

            def condition(self, condition, context):
                return context.q(ids=context.prepared[condition["value"]]) | context.path_condition(condition, "email")

        binding = Recipients()
        a, b = condition("name", "text", "contains", "ab"), condition("name", "text", "contains", "c")
        current = plan({"all": [a, {"not": b}]}, {"name": binding})
        preparations = current.preparations()
        assert [(name, conditions) for name, _, conditions, _ in preparations] == [("name", [a, b])]
        prepared = {name: prepare(conditions, context) for name, prepare, conditions, context in preparations}
        q = current.q(prepared)
        assert binding.calls == [["ab", "c"]]
        assert q == (lookup("ids", 2) | lookup("email__unaccent__icontains", "ab")) & ~(
            lookup("ids", 1) | lookup("email__unaccent__icontains", "c")
        )

    def test_fields_without_conditions_are_not_prepared(self):
        class Binding:
            def prepare(self, _conditions, _context):
                raise AssertionError("not called")

            def condition(self, _condition, _context):
                return True

        assert plan(condition("age", "number", "eq", "1"), {"name": Binding()}).preparations() == []


class TestErrors:
    def test_an_invalid_record_raises(self):
        with pytest.raises(FilteringError) as raised:
            build(condition("nope", "text", "contains", "a"))
        assert raised.value.error["code"] == "filtering.unknown_field"

    def test_a_condition_without_a_translator_is_unsupported(self):
        registry = Registry(BUILT_IN_TRANSLATORS)
        registry._translators.pop(("text", "regex"))
        where = {"any": [condition("name", "text", "contains", "a"), condition("name", "text", "regex", "a")]}
        with pytest.raises(FilteringError) as raised:
            build(where, registry=registry)
        assert raised.value.error == {
            "code": "filtering.unsupported_operator",
            "path": "/where/any/1/op",
            "params": {"operator": "regex", "field": "Name"},
        }

    def test_path_condition_without_a_translator(self):
        class Binding:
            def condition(self, condition, context):
                return context.path_condition(condition, "x")

        with pytest.raises(FilteringError) as raised:
            build(condition("name", "text", "contains", "a"), {"name": Binding()}, registry=Registry())
        assert raised.value.error["code"] == "filtering.unsupported_operator"
