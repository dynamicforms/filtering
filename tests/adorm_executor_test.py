"""The adorm executor on PostgreSQL, on each adorm driver: per-condition semantics on a multi-valued relation, an
asynchronous `prepare` that queries the database, and the time of day of a date-time column."""

import asyncio
import datetime as dt

import pytest

pytest.importorskip("adorm")

from django_app.models import Row, TagItem  # noqa: E402

from dynamicforms_filtering import parse  # noqa: E402
from dynamicforms_filtering.database import PathBinding  # noqa: E402

DRIVERS = {"django": "adorm.drivers.django.DjangoDriver", "asyncpg": "adorm.drivers.asyncpg.AsyncpgDriver"}
FIELDS = [
    {"name": "name", "label": "Name", "kind": "text"},
    {"name": "tags", "label": "Tags", "kind": "text"},
    {"name": "departure", "label": "Departure", "kind": ["datetime", "time"]},
]
BINDINGS = {"tags": "tag_items__value", "departure": PathBinding("departure", source="datetime")}
UTC = dt.UTC


@pytest.fixture
def rows(postgres_tables):
    Row.objects.using(postgres_tables).all().delete()
    data = [
        ("Ana", ["red", "blue"], dt.datetime(2026, 10, 21, 6, 30, tzinfo=UTC)),
        ("Bor", ["red"], dt.datetime(2026, 10, 21, 7, 30, tzinfo=UTC)),
        ("Cene", ["blue"], None),
        (None, [], None),
    ]
    for position, (name, tags, departure) in enumerate(data):
        row = Row(position=position, name=name, departure=departure)
        row.save(using=postgres_tables)
        TagItem.objects.using(postgres_tables).bulk_create([TagItem(row=row, value=tag) for tag in tags])
    return postgres_tables


def run(driver, alias, scenario):
    adorm = pytest.importorskip("adorm")
    if driver == "asyncpg":
        pytest.importorskip("asyncpg")
    from adorm.settings import close_pools

    async def main():
        adorm.configure(
            profiles={
                "default": {
                    "driver": DRIVERS[driver],
                    "alias": alias,
                    "pool": {"max_connections": 2, "acquire_timeout": 5},
                }
            }
        )
        try:
            return await scenario()
        finally:
            await close_pools()
            adorm.configure()

    return asyncio.run(main())


async def select(text, bindings=BINDINGS):
    from django_app.adorm_models.django_app import Row as AdormRow

    from dynamicforms_filtering.adorm import filter_q

    result = parse(text, FIELDS, locale="sl", zone="Europe/Ljubljana")
    assert result.error is None
    q = await filter_q(result.record, FIELDS, bindings, model=AdormRow)
    return [row.position async for row in AdormRow.objects.filter(q).order_by("position")]


@pytest.mark.parametrize("driver", sorted(DRIVERS))
def test_each_condition_on_a_relation_holds_on_its_own(rows, driver):
    async def scenario():
        return [await select("tags:red tags:blue"), await select("!tags:red"), await select('tags:=""')]

    assert run(driver, rows, scenario) == [[0], [2, 3], [3]]


@pytest.mark.parametrize("driver", sorted(DRIVERS))
def test_the_time_of_a_datetime_column_in_the_record_zone(rows, driver):
    async def scenario():
        return [await select("departure:<9:00"), await select("!departure:<9:00")]

    assert run(driver, rows, scenario) == [[0], [1, 2, 3]]


@pytest.mark.parametrize("driver", sorted(DRIVERS))
def test_an_async_prepare_resolves_values_with_its_own_query(rows, driver):
    from adorm import Q

    class Tagged:
        """Rows with a tag that matches the condition, found by a query of the binding's own."""

        async def prepare(self, conditions, context):
            from django_app.adorm_models.django_app import TagItem as AdormTagItem

            found = {}
            for condition in conditions:
                items = AdormTagItem.objects.filter(context.path_condition(condition, "value"))
                found[condition["value"]] = [item.row_id async for item in items]
            return found

        def condition(self, condition, context):
            return Q(pk__in=context.prepared[condition["value"]])

    async def scenario():
        return await select("tags:red !tags:blue", {"tags": Tagged()})

    assert run(driver, rows, scenario) == [1]


@pytest.mark.parametrize("driver", sorted(DRIVERS))
def test_apply_filtering_tests_each_condition_on_a_relation_on_its_own(rows, driver):
    from django_app.adorm_models.django_app import Row as AdormRow
    from fastapi_viewsets.list_query import ListQuery

    from dynamicforms_filtering.fastapi_viewsets import apply_filtering, filtering_params

    params = filtering_params(FIELDS, text=True).model_validate({"q": "tags:red tags:blue", "locale": "sl"})

    async def scenario():
        records = await apply_filtering(ListQuery(fltr=params), AdormRow.objects.all(), FIELDS, BINDINGS)
        return [row.position async for row in records.order_by("position")]

    assert run(driver, rows, scenario) == [0]
