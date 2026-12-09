# In memory

The in-memory executor applies a record to rows in the application's memory, with exactly the
[matching rules](../guide/fields.md#matching) of the format. It is part of the core in both languages and has no
dependencies.

| | TypeScript (`@dynamicforms/filtering/memory`) | Python (`dynamicforms_filtering.memory`) |
| --- | --- | --- |
| predicate | `createMatcher(record, fields, options?)` | `matcher(record, fields, *, value=None, collation="fold", filtering=None)` |
| filtered rows | `filterRows(record, fields, rows, options?)` | `filter_rows(record, fields, rows, **options)` |

```ts
import { createMatcher, filterRows } from '@dynamicforms/filtering/memory';

const matching = filterRows(record, fields, journeys);
const matches = createMatcher(record, fields, { collation: 'locale' });
journeys.filter(matches);
```

```python
from dynamicforms_filtering.memory import filter_rows, matcher

matching = filter_rows(record, FIELDS, journeys)
matches = matcher(record, FIELDS, collation="locale")
[journey for journey in journeys if matches(journey)]
```

The record is validated against `fields` when the predicate is built: an invalid record throws (raises)
`FilteringError`. A `null` / `None` record and `where: null` select every row. `filterRows` keeps the order of the
rows.

## Options

| Option | Meaning |
| --- | --- |
| `value` | Reads a field's value from a row: `(row, field) => value`. TypeScript returns `undefined` for a missing value, Python `dynamicforms_filtering.memory.MISSING`. |
| `collation` | Order of `text` comparisons: `'fold'` (default), `'locale'` or an own `Collation` (`{name, compare(a, b)}`). |
| `filtering` | The `Filtering` instance whose kinds match the conditions; default the instance with the built-in kinds. |

The default accessor reads the row's own property of the field's name in TypeScript (`Object.hasOwn`), and in Python
`row[name]` of a mapping or the attribute `name` of any other object. A property, key or attribute that does not exist
is missing: only `empty` holds for it.

The `locale` collation is `Intl.Collator(locale, {sensitivity: 'base'})` in TypeScript. In Python it needs PyICU
(extra `icu`); without it, `matcher` raises `FilteringError` `filtering.collation_unavailable`.

```ts
const firstLeg = createMatcher(record, fields, { value: (row, field) => (row as Journey).legs[0][field.name] });
```
