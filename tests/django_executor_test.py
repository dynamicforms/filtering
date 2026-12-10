"""The Django executor on SQLite: per-condition semantics on a multi-valued relation, `not` over null values, a
binding that resolves its values with its own query, regexes in Python's dialect and the time of day of a date-time
column."""

import asyncio
import datetime as dt

import pytest

pytest.importorskip("django")

from django.db.models import Q  # noqa: E402
from django_app.models import Row, TagItem  # noqa: E402

from dynamicforms_filtering import parse  # noqa: E402
from dynamicforms_filtering.database import PathBinding  # noqa: E402
from dynamicforms_filtering.django import filter_q  # noqa: E402

FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "tags", "label": "Tags", "kind": "text"},
    {"name": "departure", "label": "Departure", "kind": ["datetime", "time"]},
]
BINDINGS = {"tags": "tag_items__value", "departure": PathBinding("departure", source="datetime")}
UTC = dt.UTC


@pytest.fixture
def rows(sqlite_tables):
    Row.objects.all().delete()
    data = [
        ("Ana", ["red", "blue"], dt.datetime(2026, 10, 21, 6, 30, tzinfo=UTC)),
        ("Bor", ["red"], dt.datetime(2026, 10, 21, 7, 30, tzinfo=UTC)),
        ("Cene", ["blue"], None),
        (None, [], None),
    ]
    for position, (name, tags, departure) in enumerate(data):
        row = Row.objects.create(position=position, name=name, departure=departure)
        TagItem.objects.bulk_create([TagItem(row=row, value=tag) for tag in tags])
    return sqlite_tables


def select(text, bindings=BINDINGS):
    result = parse(text, FIELDS, locale="sl", zone="Europe/Ljubljana")
    assert result.error is None
    q = filter_q(result.record, FIELDS, bindings, model=Row)
    return list(Row.objects.filter(q).order_by("position").values_list("position", flat=True))


def test_each_condition_on_a_relation_holds_on_its_own(rows):  # noqa: ARG001 - the rows
    assert select("tags:red tags:blue") == [0]
    assert select("tags:b..c") == [0, 2]


def test_not_holds_for_null_values_and_empty_relations(rows):  # noqa: ARG001 - the rows
    assert select("!name:a") == [1, 2, 3]
    assert select("!tags:red") == [2, 3]
    assert select('tags:=""') == [3]


def test_a_regex_runs_in_the_python_dialect(rows):  # noqa: ARG001 - the rows
    assert select(r"name:/^(ana|bor)$/") == [0, 1]
    assert select(r"!name:/\bce/") == [0, 1, 3]


def test_the_time_of_a_datetime_column_in_the_record_zone(rows):  # noqa: ARG001 - the rows
    assert select("departure:<9:00") == [0]
    assert select("!departure:<9:00") == [1, 2, 3]
    assert select("departure:21.10.2026") == [0, 1]


def test_a_binding_resolves_its_values_with_its_own_query(rows):  # noqa: ARG001 - the rows
    class Tagged:
        """Rows with a tag that matches the condition, found by a query of the binding's own."""

        def prepare(self, conditions, context):
            return {
                condition["value"]: list(
                    TagItem.objects.filter(context.path_condition(condition, "value")).values_list("row_id", flat=True)
                )
                for condition in conditions
            }

        def condition(self, condition, context):
            return Q(pk__in=context.prepared[condition["value"]])

    assert select("tags:red !tags:blue", {"tags": Tagged()}) == [1]


def test_apply_filtering_tests_each_condition_on_a_relation_on_its_own(rows):  # noqa: ARG001 - the rows
    from fastapi_viewsets.list_query import ListQuery

    from dynamicforms_filtering.fastapi_viewsets import apply_filtering, filtering_params

    params = filtering_params(FIELDS, text=True).model_validate({"q": "tags:red tags:blue", "locale": "sl"})
    records = asyncio.run(apply_filtering(ListQuery(fltr=params), Row.objects.all(), FIELDS, BINDINGS))
    assert list(records.order_by("position").values_list("position", flat=True)) == [0]


def test_contains_and_eq_fold_diacritics_on_sqlite(rows):  # noqa: ARG001 - the rows
    assert select("name:ána") == [0]
    assert select("name:=ČENE") == [2]
    assert select("!name:ána") == [1, 2, 3]
    assert select("name:%") == []
    assert select("tags:réd") == [0, 1]


def test_sqlite_folds_diacritics_by_the_unaccent_rules(sqlite_tables):  # noqa: ARG001 - the tables
    Row.objects.all().delete()
    for position, name in enumerate(["Łódź", "Đorđe", "Straße", "שָׁלוֹם", "Æsop"]):
        Row.objects.create(position=position, name=name)
    assert select("name:lodz") == [0]
    assert select("name:=dorde") == [1]
    assert select("name:strasse") == [2]
    assert select("name:שלום") == []
    assert select("name:שָׁלוֹם") == [3]
    assert select("name:aesop") == [4]


def test_apply_filtering_passes_now_to_the_executor(rows):  # noqa: ARG001 - the rows
    from fastapi_viewsets.list_query import ListQuery

    from dynamicforms_filtering.fastapi_viewsets import apply_filtering, filtering_params

    params = filtering_params(FIELDS, text=True).model_validate(
        {"q": "departure:<+1h", "locale": "sl", "zone": "Europe/Ljubljana"}
    )
    now = dt.datetime(2026, 10, 21, 6, 0, tzinfo=UTC)
    records = asyncio.run(apply_filtering(ListQuery(fltr=params), Row.objects.all(), FIELDS, BINDINGS, now=now))
    assert list(records.order_by("position").values_list("position", flat=True)) == [0]
