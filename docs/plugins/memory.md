# In memory

The in-memory executor applies a record to rows in the application's memory, with exactly the
[matching rules](../guide/fields.md#matching) of the format. It is part of the core in both languages and has no
dependencies.

| | TypeScript (`@dynamicforms/filtering/memory`) | Python (`dynamicforms_filtering.memory`) |
| --- | --- | --- |
| predicate | `createMatcher(record, fields, options?)` | `matcher(record, fields, *, value=None, collation="locale", filtering=None, now=None)` |
| filtered rows | `filterRows(record, fields, rows, options?)` | `filter_rows(record, fields, rows, **options)` |

```ts
import { createMatcher, filterRows } from '@dynamicforms/filtering/memory';

const matching = filterRows(record, fields, journeys);
const matches = createMatcher(record, fields, { collation: 'fold' });
journeys.filter(matches);
```

```python
from dynamicforms_filtering.memory import filter_rows, matcher

matching = filter_rows(record, FIELDS, journeys)
matches = matcher(record, FIELDS, collation="fold")
[journey for journey in journeys if matches(journey)]
```

The record is validated against `fields` when the predicate is built: an invalid record throws (raises)
`FilteringError`. A `null` / `None` record and `where: null` select every row. `filterRows` keeps the order of the
rows.

## Options

| Option | Meaning |
| --- | --- |
| `value` | Reads a field's value from a row: `(row, field) => value`. TypeScript returns `undefined` for a missing value, Python `dynamicforms_filtering.memory.MISSING`. |
| `collation` | Order of `text` comparisons: `'locale'` (default), `'fold'` or an own `Collation` (`{name, compare(a, b)}`). |
| `filtering` | The `Filtering` instance whose kinds match the conditions; default the instance with the built-in kinds. |
| `now` | The moment relative values (`arrival:<+30min`) count from: TypeScript `Date` or epoch milliseconds, Python an aware `datetime` (a naive one raises `ValueError`); default the time the predicate is built. |

The default accessor reads the row's own property of the field's name in TypeScript (`Object.hasOwn`), and in Python
`row[name]` of a mapping or the attribute `name` of any other object. A property, key or attribute that does not exist
is missing: only `empty` holds for it.

The `locale` collation is `Intl.Collator(locale, {sensitivity: 'base'})` in TypeScript. In Python it needs PyICU
(extra `icu`); without it, `matcher` raises `FilteringError` `filtering.collation_unavailable` for a record that
compares `text` values (`>`, `<`, ranges), and an extension kind that compares by the collation raises it while
matching. Records without text comparisons match without PyICU. `fold` compares the folded texts code point by code
point and needs nothing.

Regular expressions run on the library's own matcher (TypeScript `compileRegex`, Python `compile_matcher`), never on
a backtracking engine: matching takes time linear in the length of the text for a given pattern.

```ts
const firstLeg = createMatcher(record, fields, { value: (row, field) => (row as Journey).legs[0][field.name] });
```
