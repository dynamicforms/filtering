# Databases

The Django and adorm executors turn a record into a `Q` object of their ORM. They share one translation core
(`dynamicforms_filtering.database`): the same bindings, the same registry of translators and the same results, so the
pages for [Django](./django.md) and [adorm](./adorm.md) only add what differs.

```python
from dynamicforms_filtering.django import filter_q

q = filter_q(record, FIELDS, {"walk": PathBinding("walk_minutes", unit="min"), "line": "line__name"}, model=Journey)
Journey.objects.filter(q)
```

`filter_q(record, fields, bindings=None, *, model, filtering=None, registry=None, now=None)` validates the record and
raises `FilteringError` for an invalid one. `Q()` is returned for a `None` record or `where: null`.

| Argument | Meaning |
| --- | --- |
| `bindings` | How each field is read in the database, by field name (below). A field without a binding is read from the path of its name. A binding of a field that is not in `fields` raises `ValueError`. |
| `filtering` | The `Filtering` instance; default the instance with the built-in kinds. |
| `model` | The queried model (`queryset.model`), required: each condition on a path across one of its multi-valued relations is its own `Exists` subquery. `None` raises `TypeError`. |
| `registry` | The translators; default the module's `REGISTRY`. |
| `now` | An aware `datetime`: the moment relative values (`{"relative": n}`) count from; default the time `filter_q` is called. The executor resolves them to fixed bounds in the `Q`. |

## Bindings

A binding is a path string, a `PathBinding` or an object with `condition()`.

```python
from dynamicforms_filtering.database import PathBinding

bindings = {
    "line": "line__name",  # a path through a relation
    "walk": PathBinding("walk_minutes", unit="min"),  # a numeric duration column in minutes
    "departure": PathBinding("departs_at", source="datetime"),  # a `time` field read from a date-time column
    "updated": PathBinding("updated_unix", to_db=lambda instant: int(instant.timestamp())),
}
```

`PathBinding(path, to_db=None, source="time", unit=None)`:

| Member | Meaning |
| --- | --- |
| `path` | An ORM field path (`"email"`, `"tags__name"`). |
| `to_db` | Converts every value compared with the column: bounds, numbers, codes. |
| `source` | `"datetime"` for a `time` condition on a date-time column: the condition tests its wall-clock time in the record zone. |
| `unit` | The storage unit (`d`, `h`, `min`, `s`) of a numeric `duration` column; without it a `duration` column holds intervals (`timedelta`). |

A field the database cannot read from one path has a binding object. `condition(condition, context)` returns the `Q` of
one condition on the field, or `True` (every row) or `False` (no row). An optional `prepare(conditions, context)` is
called once with every condition on the field, before any `Q` is built, so the binding can resolve values with its own
queries; its result is `context.prepared` in `condition`. `context.path_condition(condition, path)` translates a
condition on a path through the registry.

```python
class StopBinding:
    """`contains` on a stop name, matched through the ids of the stops in the timetable database."""

    def prepare(self, conditions, context):
        return {
            condition["value"]: list(Stop.objects.filter(name__icontains=condition["value"]).values_list("id", flat=True))
            for condition in conditions
            if condition["op"] == "contains"
        }

    def condition(self, condition, context):
        if condition["op"] != "contains":
            return context.path_condition(condition, "stop_name")
        return context.q(stop_id__in=context.prepared[condition["value"]])
```

The `TranslationContext` a binding receives has the `record`, the `field` definition, its `binding`, the
`kind_context` (with `locale`, `zone` and `filtering` also as properties), the `model`, `prepared`, `now` (epoch
milliseconds), and the helpers
`q(...)` and `nothing()`.

## Translators

Conditions on a path binding are translated by a registry keyed by `(kind, op)`. The built-in translations:

| Kind | Translation |
| --- | --- |
| `text` | `contains` → `icontains`, `eq` → `iexact`, both on the column and the operand without diacritics (unless `foldDiacritics: false`), comparisons → `gt`/`gte`/`lt`/`lte`, `regex` → a case-insensitive regex in the database's dialect, `empty` → `isnull` or `exact ""` |
| `number` | comparisons with `Decimal` |
| `date` | the period `[start, end)` as comparisons with dates; a relative value as the day of the record zone's wall-clock time of `now` plus `n` (a day of 24 hours) |
| `datetime` | the period as comparisons with the instants of its first and following midnight in the record zone; a relative value as the millisecond `now + n` |
| `time` | the period as comparisons with `datetime.time`, or on the wall-clock time of a date-time column with `source="datetime"`; a relative value as the time of day of `now + n` in the record zone |
| `duration` | comparisons with `timedelta`, or with numbers in the binding's `unit` |
| `choice` | `in` → `in`, `empty` → `isnull` or `exact ""` |

`any` of nothing is `Q(pk__in=[])`, `all` of nothing `Q()`. A condition of a kind and operator without a translator
raises `FilteringError` `filtering.unsupported_operator` with the condition's path: an executor never skips a
condition.

A translator is a callable `(condition, binding, context) -> Q | bool`. `register(kind, op, translator)` adds it to the
module's default registry; `REGISTRY.copy()` and the `registry` argument keep it local. The example registers the
[`app.daypart`](../guide/extending.md#an-operand-kind) kind for a `TimeField`:

<<< @/examples/daypart_django.py

## Differences from the in-memory executor

The database executors keep the rules for `null`, `not`, lists and `empty`: `not` holds for rows whose column is
null, and every condition on a multi-valued relation is evaluated on its own. Case folding and text order
follow the database: `icontains` and the column's collation, not the library's fold and collation. The test vectors
marked `memoryOnly` are the cases where the results differ.

## Diacritics

`contains` and `eq` on a `text` field compare the column and the operand without diacritics, unless the field has
`foldDiacritics: false`. On PostgreSQL both executors use `UNACCENT` of the extension `unaccent`, which the
application creates in its database with a migration:

```python
from django.contrib.postgres.operations import UnaccentExtension
from django.db import migrations


class Migration(migrations.Migration):
    dependencies = []
    operations = [UnaccentExtension()]
```

Every executor folds diacritics by the same rules: the default rules file of `unaccent`, shipped as
`dynamicforms_filtering/data/unaccent.json` for PostgreSQL 17 (`npm run generate:unaccent` regenerates it for the
release pinned in `scripts/generate-unaccent.mjs`). The rules replace letters with diacritics and letters without a
combining mark (`ł` → `l`, `đ` → `d`, `ß` → `ss`, `æ` → `ae`), ligatures (`ﬁ` → `fi`) and some symbols (`“` → `"`,
`©` → `(C)`); code points without a rule, such as Cyrillic `й` and the points of Hebrew, stay. The in-memory
executors apply them to the NFC text, the database to the text as stored: a value stored decomposed (`и` + U+0306 for
`й`) can fold differently, and so can a server of another PostgreSQL release, whose rules file differs (18 adds
`ª` → `a`, `º` → `o`). An index on the column is not used for these conditions. On SQLite
the Django executor registers a function with the shipped rules; on other databases the condition raises
`NotSupportedError`. A field with `foldDiacritics: false` needs neither.

A regular expression is translated into the database's dialect (PostgreSQL ARE with `~*`, Python `re` with `IGNORECASE`
on SQLite); a pattern never reaches the database unchanged. Every negation is written as a negated class, never as an
explicit complement, which case-insensitive matching widens; case-insensitivity follows the database's engine.
TypeScript `translateRegex` gives the same translation for `RegExp` with the flags `iu`. The database may still refuse a
pattern; the context manager `regex_errors()` of each module re-raises that refusal as `FilteringError`
`filtering.invalid_regex`. On PostgreSQL the failed statement aborts the transaction: run the query in a savepoint to
continue it.
