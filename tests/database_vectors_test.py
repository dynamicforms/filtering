"""The match vectors without `memoryOnly` (FLT-VEC-006) through the Django executor and the adorm executor (on each
adorm driver) on PostgreSQL.

Each case's rows become rows of `django_app.Row`: a field is read from the column named after it, a field whose rows
hold a list in the case from the related table of `LIST_ITEMS` (one item per element, a scalar as one item, none for
a null). A case whose row values the columns cannot hold (a wrong type, an invalid date) is skipped with the reason.
"""

import asyncio
import datetime as dt
import json
import math

from decimal import Decimal
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest

from dynamicforms_filtering import DEFAULT, FieldDefinition
from dynamicforms_filtering.database import PathBinding
from dynamicforms_filtering.kinds.duration import row_seconds
from dynamicforms_filtering.periods import row_date, row_instant, row_time_of_day
from dynamicforms_filtering.vectors import case_now, load_cases, VectorCase

pytest.importorskip("django")

from django_app.models import LIST_ITEMS, Row  # noqa: E402

VECTORS = Path(__file__).resolve().parent / "vectors"
FIELD_LISTS = json.loads((VECTORS / "fields.json").read_text(encoding="utf-8"))
CASES = [case for case in load_cases(VECTORS) if case.group == "match" and not case.data.get("memoryOnly")]
EXECUTORS = ("django", "adorm-django", "adorm-asyncpg")
ADORM_DRIVERS = {"django": "adorm.drivers.django.DjangoDriver", "asyncpg": "adorm.drivers.asyncpg.AsyncpgDriver"}


class UnrepresentableError(Exception):
    """A row value the test table cannot hold."""


def case_fields(case: VectorCase) -> tuple[FieldDefinition, ...]:
    fields = case.data["fields"]
    return DEFAULT.fields(FIELD_LISTS[fields] if isinstance(fields, str) else fields)


def case_record(case: VectorCase, fields: tuple[FieldDefinition, ...]) -> dict[str, Any]:
    data = case.data
    if "record" in data:
        return data["record"]
    result = DEFAULT.parse(data["text"], fields, locale=data["locale"], zone=data.get("zone"))
    assert result.error is None, result.error
    return result.record  # type: ignore[return-value]


def _value_unit(field: FieldDefinition) -> str:
    return field.options.get("valueUnit", "s") if "duration" in field.kinds else "s"


def column(field: FieldDefinition) -> str:
    """The column of `field`: its name, with the value unit of a `duration` field that does not count seconds."""
    unit = _value_unit(field)
    return field.name if unit == "s" else f"{field.name}_{unit}"


def binding(field: FieldDefinition, many: bool) -> PathBinding:
    """The path binding of `field`, through the related table when `many`."""
    path = f"{LIST_ITEMS[field.name]}__value" if many else column(field)
    unit = _value_unit(field)
    source = "datetime" if "time" in field.kinds and "datetime" in field.kinds else "time"
    return PathBinding(path, source=source, unit=None if unit == "s" else unit)


def _number(value: Any) -> Decimal:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise UnrepresentableError(f"not a number: {value!r}")
    return Decimal(repr(value))


def db_value(field: FieldDefinition, value: Any, zone: str | None) -> Any:
    """`value` as the column of `field` holds it; raises `UnrepresentableError`."""
    if value is None:
        return None
    kinds = field.kinds
    if "datetime" in kinds:
        millis = row_instant(value, ZoneInfo(zone or "UTC")) if isinstance(value, str) else None
        if millis is None:
            raise UnrepresentableError(f"not a date-time: {value!r}")
        try:
            return dt.datetime(1970, 1, 1, tzinfo=dt.UTC) + dt.timedelta(milliseconds=millis)
        except OverflowError as exc:
            raise UnrepresentableError(f"outside the range of a database date-time: {value!r}") from exc
    if "date" in kinds:
        day = row_date(value)
        if day is None:
            raise UnrepresentableError(f"not a date: {value!r}")
        return dt.date.fromordinal(day)
    if "time" in kinds:
        millis = row_time_of_day(value, ZoneInfo("UTC")) if isinstance(value, str) and "-" not in value else None
        if millis is None:
            raise UnrepresentableError(f"not a time of day: {value!r}")
        seconds, rest = divmod(millis, 1000)
        return dt.time(seconds // 3600, seconds // 60 % 60, seconds % 60, rest * 1000)
    if "duration" in kinds:
        unit = _value_unit(field)
        if unit != "s":
            return _number(value)
        seconds = row_seconds(value, unit)
        if seconds is None:
            raise UnrepresentableError(f"not a duration: {value!r}")
        return dt.timedelta(seconds=float(seconds))
    if "number" in kinds:
        return _number(value)
    if isinstance(value, int) and not isinstance(value, bool) and "choice" in kinds:
        return str(value)
    if not isinstance(value, str):
        raise UnrepresentableError(f"not a string: {value!r}")
    return value


def load_rows(alias: str, case: VectorCase, fields: tuple[FieldDefinition, ...], zone: str | None) -> dict:
    """Replaces the rows of the table with the case's rows; returns the bindings of `fields`."""
    rows = case.data["rows"]
    if not all(isinstance(row, dict) for row in rows):
        raise UnrepresentableError("a row is not an object")
    many = {field.name for field in fields if any(isinstance(row.get(field.name), list) for row in rows)}
    for field in fields:
        if field.name in many and field.name not in LIST_ITEMS:
            raise UnrepresentableError(f"{field.name} has no related table for lists")
        if field.name not in many and column(field) not in {f.name for f in Row._meta.get_fields()}:
            raise UnrepresentableError(f"no column for {field.name}")
    prepared = []
    for position, row in enumerate(rows):
        columns, items = {}, {}
        for field in fields:
            value = row.get(field.name)
            if field.name in many:
                values = value if isinstance(value, list) else [] if value is None else [value]
                if any(isinstance(item, list) for item in values):
                    raise UnrepresentableError("a list in a list")
                items[field.name] = [db_value(field, item, zone) for item in values]
            else:
                columns[column(field)] = db_value(field, value, zone)
        prepared.append((Row(position=position, **columns), items))
    Row.objects.using(alias).all().delete()
    for row, items in prepared:
        row.save(using=alias)
        for name, values in items.items():
            item = Row._meta.get_field(LIST_ITEMS[name]).related_model
            item.objects.using(alias).bulk_create([item(row=row, value=value) for value in values])
    return {field.name: binding(field, field.name in many) for field in fields}


def _django(alias: str, record: dict, fields: tuple, bindings: dict, now: Any) -> list[int]:
    from dynamicforms_filtering.django import filter_q

    q = filter_q(record, fields, bindings, model=Row, now=now)
    return list(Row.objects.using(alias).filter(q).order_by("position").values_list("position", flat=True))


def _adorm(driver: str, alias: str, record: dict, fields: tuple, bindings: dict, now: Any) -> list[int]:
    adorm = pytest.importorskip("adorm")
    if driver == "asyncpg":
        pytest.importorskip("asyncpg")
    from adorm.settings import close_pools
    from django_app.adorm_models.django_app import Row as AdormRow

    from dynamicforms_filtering.adorm import filter_q

    async def run() -> list[int]:
        adorm.configure(
            profiles={
                "default": {
                    "driver": ADORM_DRIVERS[driver],
                    "alias": alias,
                    "pool": {"max_connections": 2, "acquire_timeout": 5},
                }
            }
        )
        try:
            q = await filter_q(record, fields, bindings, model=AdormRow, now=now)
            return [row.position async for row in AdormRow.objects.filter(q).order_by("position")]
        finally:
            await close_pools()
            adorm.configure()

    return asyncio.run(run())


@pytest.mark.parametrize("executor", EXECUTORS)
@pytest.mark.parametrize("case", CASES, ids=[case.id for case in CASES])
def test_match_vector_on_postgresql(postgres_tables, case, executor):
    fields = case_fields(case)
    record = case_record(case, fields)
    zone = record.get("zone") or case.data.get("zone")
    try:
        bindings = load_rows(postgres_tables, case, fields, zone)
    except UnrepresentableError as exc:
        pytest.skip(f"rows not representable in the test table: {exc}")
    now = case_now(case)
    if executor == "django":
        actual = _django(postgres_tables, record, fields, bindings, now)
    else:
        actual = _adorm(executor.removeprefix("adorm-"), postgres_tables, record, fields, bindings, now)
    assert actual == case.data["expect"]
