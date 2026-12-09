# adorm

`dynamicforms_filtering.adorm` (extra `adorm`) turns a record into an [adorm](:adorm:/) `Q`. Bindings, translators
and the semantics are those of [Databases](./database.md).

```sh
pip install "dynamicforms-filtering[adorm]"
```

```python
from dynamicforms_filtering.adorm import filter_q, regex_errors

q = await filter_q(record, FIELDS, {"line": "line__name"}, model=Journey)
async with adorm.atomic():
    with regex_errors():
        journeys = [journey async for journey in Journey.objects.filter(q)]
```

| Name | Meaning |
| --- | --- |
| `async filter_q(record, fields, bindings=None, *, model, filtering=None, registry=None, now=None) -> Q` | The `Q` of the rows `record` selects. A binding's `prepare()` may be a coroutine function; its result is awaited. |
| `register(kind, op, translator)` | Adds a translator to `REGISTRY`, the default registry of `filter_q`. |
| `regex_errors()` | Context manager: a database refusal of a regular expression (SQLSTATE `2201B`) becomes `FilteringError` `filtering.invalid_regex`. |
| `FilteringWallTime(expression, zone)` | `(<date-time> AT TIME ZONE <zone>)::time`, the time of day of a `timestamptz` column. |
| `FilteringUnaccent(expression)` | `UNACCENT(<text>)`, a text without [diacritics](./database.md#diacritics); needs the PostgreSQL extension `unaccent` (`UnaccentExtension` migration). |

`filter_q` is a coroutine because `prepare()` may run queries, as in a binding that resolves line codes to ids:

```python
class LineBinding:
    async def prepare(self, conditions, context):
        codes = [condition["value"] for condition in conditions if condition["op"] == "eq"]
        return {line.code: line.pk async for line in Line.objects.filter(code__in=codes)}

    def condition(self, condition, context):
        if condition["op"] != "eq":
            return context.path_condition(condition, "line__code")
        pk = context.prepared.get(condition["value"])
        return False if pk is None else context.q(line_id=pk)
```

`model` is the queried adorm model class (`queryset.model`) or its label; each condition on a multi-valued relation
is its own `Exists` subquery.

Regular expressions are translated into PostgreSQL's dialect, and `FilteringWallTime` has a PostgreSQL template only:
those conditions need a PostgreSQL database, on either adorm driver.
