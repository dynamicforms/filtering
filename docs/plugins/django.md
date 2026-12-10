# Django

`dynamicforms_filtering.django` (extra `django`) turns a record into a `django.db.models.Q`. Bindings, translators and
the semantics are those of [Databases](./database.md).

```sh
pip install "dynamicforms-filtering[django]"
```

```python
from dynamicforms_filtering import parse
from dynamicforms_filtering.database import PathBinding
from dynamicforms_filtering.django import filter_q, regex_errors

result = parse(text, FIELDS, locale=request.LANGUAGE_CODE, zone="Europe/Ljubljana")
q = filter_q(result.record, FIELDS, {"walk": PathBinding("walk_minutes", unit="min")}, model=Journey)
with regex_errors():
    journeys = list(Journey.objects.filter(q))
```

| Name | Meaning |
| --- | --- |
| `filter_q(record, fields, bindings=None, *, model, filtering=None, registry=None, now=None) -> Q` | The `Q` of the rows `record` selects. A binding's `prepare()` is called synchronously; an asynchronous one raises `TypeError`. |
| `register(kind, op, translator)` | Adds a translator to `REGISTRY`, the default registry of `filter_q`. |
| `regex_errors()` | Context manager: a database refusal of a regular expression (SQLSTATE `2201B`) becomes `FilteringError` `filtering.invalid_regex`. |
| `PortableIRegex` | The `iregex` lookup the `regex` translation uses: the pattern is translated for the connection's database, PostgreSQL's dialect on PostgreSQL and Python's on SQLite; on other databases it raises `NotSupportedError`. |

`model` is the queried model class: each condition on a path across one of its multi-valued relations is its own
`Exists` subquery, so two conditions on a list field can hold on different related rows.

`regex` conditions run on PostgreSQL and SQLite; the other databases Django supports reject the pattern dialects of the
library and raise `NotSupportedError`. SQLite evaluates the pattern with Python's backtracking `re`, so matching is
linear in the length of the text only on PostgreSQL; SQLite serves tests and single-user applications. `contains` and
`eq` on a `text` field fold [diacritics](./database.md#diacritics): on PostgreSQL with the extension `unaccent`
(`UnaccentExtension` migration), on SQLite with a function the executor registers on the connection (`Unaccent`); other
databases raise `NotSupportedError` unless the field has `foldDiacritics: false`.

Date-time bounds are aware datetimes in UTC with `USE_TZ = True`, and naive wall-clock times in the record zone with
`USE_TZ = False`. The time of day of a date-time column (`PathBinding(path, source="datetime")`) is `TruncTime` in the
record zone.

`filter_q` is synchronous: in async code call it through `sync_to_async`, or use the [adorm](./adorm.md) executor.
