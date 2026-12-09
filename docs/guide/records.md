# Records

A record is a filter as JSON. It is independent of the text it was parsed from and of the platform that executes it,
so a client parses a text and sends the record, and a server validates and executes it. The normative definition,
with a JSON Schema, is in [SPEC.md §2](https://github.com/dynamicforms/filtering/blob/main/SPEC.md#2-the-record).

## Shape

```json
{
  "version": 1,
  "locale": "en-GB",
  "zone": "Europe/Ljubljana",
  "where": {
    "all": [
      { "field": "walk", "kind": "duration", "op": "lt", "value": 1800 },
      { "not": { "field": "status", "kind": "choice", "op": "in", "value": ["cancelled"] } },
      { "any": [
        { "field": "arrival", "kind": "time", "op": "lt", "value": "09:00" },
        { "field": "line", "kind": "text", "op": "empty" }
      ] }
    ]
  }
}
```

| Key | Required | Meaning |
| --- | --- | --- |
| `version` | yes | `1`, the version of the format. |
| `locale` | yes | BCP 47 tag. Selects the case folding and the locale collation of text conditions and the number and date forms of descriptions. |
| `zone` | when a condition's kind needs one (`datetime`, `time`) or a `date` condition has a relative value | IANA time zone or link name (`Europe/Ljubljana`, `Asia/Calcutta`, `UTC`), in its exact letter case. Periods and date-times without an offset are wall-clock times in this zone. |
| `where` | yes | A node, or `null` for every row. |

A node is one of:

| Node | Holds when |
| --- | --- |
| `{"field", "kind", "op", "value"}` | the condition holds for the field's value; `value` is absent for `op: "empty"` |
| `{"all": [node, …]}` | every node holds; an empty list holds for every row |
| `{"any": [node, …]}` | at least one node holds; an empty list holds for no row |
| `{"not": node}` | the node does not hold |

`all` and `any` nodes may carry a `term`: the annotation the parser writes for each term of the text (`text` as
typed, `position` of its first character, `fields` the prefix matched or `null`, `negated: true` for a term with
`!`). Executors ignore it; [descriptions](./translations.md#descriptions) use it to describe the term as the user
wrote it.

## Values

Every kind has exactly one canonical JSON value for a value. The library writes numbers as decimal strings, so a
record has one serialisation in every language. A reader also accepts a JSON number as the value of a `number`
condition (`12.5`, read as `"12.5"`), for records written by other code.

| Kind | `value` | Examples |
| --- | --- | --- |
| `text` | string | `"novak"`, `"^nov"` (the source of a regular expression) |
| `number` | decimal number as a string: no leading zeros, no trailing fraction zeros, `.` as separator; a finite JSON number is read too | `"12.5"`, `"-3"`, `"0"`, `12.5` |
| `date`, `datetime` | date period, or a relative value | `"2026"`, `"2026-Q1"`, `"2026-W32"`, `"2026-08"`, `"2026-10-21"`, `{"relative": -604800}` |
| `time` | time-of-day period, `HH:MM` or `HH:MM:SS`, or a relative value | `"09:00"`, `"09:00:30"`, `{"relative": 1800}` |
| `duration` | whole seconds, negative for a negative duration (at most 2⁵³ − 1 either way); a JSON number without a fraction (`-120.0`) is read too | `1800`, `-120` |
| `choice` | codes, with `op: "in"` | `["late", "cancelled"]` |

Operators: `contains` (text), `eq`, `gt`, `gte`, `lt`, `lte`, `regex` (text), `in` (choice) and `empty`. A period
`[start, end)` compares as a whole: `eq` holds inside it, `lt` before its start, `lte` before its end, `gt` from its
end, `gte` from its start.

A relative value `{"relative": n}` holds whole seconds (negative for the past, at most 2⁵³ − 1 either way; `60.0` is
read as `60`) counted from the moment of filtering, which the executor resolves when it runs: a `datetime` value is
the millisecond `now + n`, a `date` value the day of the record zone's wall-clock time of `now` plus `n` (a day of
24 hours, so `-86400` is the previous calendar day also across a DST change), a `time` value the time of day of the
millisecond `now + n` in the record zone. A record with a relative `date` value needs a `zone`. Every executor takes
`now` (TS `Date` or epoch milliseconds, Python an aware `datetime`); the default is the time the predicate or the `Q`
is built.

```ts
import { createMatcher } from '@dynamicforms/filtering/memory';

const matches = createMatcher(record, fields, { now: new Date('2026-10-21T08:00:00Z') });
```

```python
from dynamicforms_filtering.memory import matcher

matches = matcher(record, fields, now=datetime(2026, 10, 21, 8, tzinfo=UTC))
```

## Validation

`validate(record, fields)` returns the first error in document order, or `null` / `None`. It checks the structure, the
version, that every condition names a field of the list with one of the field's kinds and an operator of that kind,
that every value is canonical, that a zone is present where a kind or a relative `date` value needs one and known to
the platform, and the limits on the number of conditions (500) and nesting depth (16).

```ts
import { validate } from '@dynamicforms/filtering';

validate({ version: 1, locale: 'en', where: { field: 'x', kind: 'text', op: 'eq', value: 'a' } }, fields);
// { code: 'filtering.unknown_field', path: '/where/field', params: { field: 'x' } }
```

An error in a record has a `path`, a JSON Pointer to the offending member. Every executor validates the record first
and throws (raises) `FilteringError`, whose `error` is the error object. The error codes are listed in
[Descriptions and translations](./translations.md#error-texts).

## Serialisation

Records are plain JSON values: objects in TypeScript, `dict`, `list`, `str` and `int` in Python. The TypeScript types
(`FilterRecord`, `FilterNode`, `Condition`, `TermAnnotation`) and the Python `TypedDict`s (`FilterRecord`,
`ConditionNode`, `TermAnnotation`) describe them without wrapping.

Records compare structurally. For tests and caching, `stringifyRecord(record)` (TypeScript) and `dumps(record)`
(Python) write the same bytes for the same record: keys in the order `version`, `locale`, `zone`, `where`; `field`,
`kind`, `op`, `value`; the group key, then `term`; no whitespace; no `zone` when it is `null`.

## Version

`version` changes only when the meaning of an existing record changes. A new kind, operator or optional key does not
change it; a reader refuses every version other than `1` with `filtering.unsupported_version`. The versions of the
npm and PyPI packages are independent of the record version.
