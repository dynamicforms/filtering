# Fields and operand kinds

## Field definitions

A field list tells the parser which fields a user may search and how, and tells validation and the executors what a
record may contain. Pass the same list to `parse`, `validate`, `describe` and the executors.

::: code-group

```ts [TypeScript]
import type { FieldDefinition } from '@dynamicforms/filtering';

const fields: FieldDefinition[] = [
  { name: 'line', label: 'Line', kind: 'text' },
  { name: 'walk', label: 'Walking time', aliases: ['walk'], kind: 'duration', options: { unit: 'min' } },
  { name: 'arrival', label: 'Arrival', kind: ['datetime', 'time'] },
  {
    name: 'status',
    label: 'Status',
    kind: 'choice',
    search: false,
    options: { choices: [{ value: 'late', label: 'Late' }, { value: 'cancelled', label: 'Cancelled' }] },
  },
];
```

```python [Python]
from dynamicforms_filtering import FieldDefinition

FIELDS = [
    FieldDefinition("line", "Line", "text"),
    FieldDefinition("walk", "Walking time", "duration", aliases=("walk",), options={"unit": "min"}),
    FieldDefinition("arrival", "Arrival", ("datetime", "time")),
    FieldDefinition(
        "status",
        "Status",
        "choice",
        search=False,
        options={"choices": [{"value": "late", "label": "Late"}, {"value": "cancelled", "label": "Cancelled"}]},
    ),
]
```

:::

| Member | Meaning |
| --- | --- |
| `name` | The record's `field`; unique within the list. Executors read the row value of this name. |
| `label` | The name the user sees and types as a prefix, in the language of the parse locale. |
| `aliases` | Further prefixes, e.g. a short or English name next to a translated label. |
| `kind` | One operand kind or several, in order of preference. |
| `search` | `false`: words without a prefix do not search this field. Default `true`. |
| `options` | Options of the kinds (below). Keys are camelCase in both languages, values are JSON values. |

Python functions also accept the JSON form of a definition (a mapping with the keys above);
`FieldDefinition.from_json` and `to_json` convert between the two.

Labels, aliases and choice labels are texts of one language: pass the field list that belongs to the locale you parse
or describe in. A field list with a duplicate name, an empty label, an unregistered kind, a `choice` field without
`choices` or with duplicate codes throws `Error` (TypeScript) or raises `ValueError` (Python).

### Options

| Option | Kinds | Meaning |
| --- | --- | --- |
| `choices` | `choice` | `[{"value": code, "label": label}, …]`; required. |
| `unit` | `duration` | Unit (`d`, `h`, `min`, `s`) of a number typed without a unit: `walk:<30` is 30 minutes with `"unit": "min"`. Without it such a number is not a duration. |
| `valueUnit` | `duration` | Unit of numeric row values; default `s`. |
| `foldDiacritics` | `text`, `choice` | `contains`, `eq` and choice labels ignore diacritics (`kovac` finds *Kovač*). Default `true`; `false` keeps diacritics significant. Regular expressions always see them. |

### Several kinds

A field may list several kinds. Every alternative of a term is offered to every kind of the field, in the listed
order, and each kind that reads it adds a condition. With `kind: ['datetime', 'time']`, `arrival:21/10/2026` is a
date and `arrival:<9:00` a time of day; a value that both kinds read gives two conditions joined by `any`.

## Built-in operand kinds

| Kind | Text forms | Syntax operators | Record operators |
| --- | --- | --- | --- |
| `text` | any text | plain → `contains`, `=`, `>`, `>=`, `<`, `<=`, range, `/re/`, `=""` | `contains`, `eq`, `gt`, `gte`, `lt`, `lte`, `regex`, `empty` |
| `number` | `12`, `-0.25` (decimal separator of the locale) | plain → `eq`, `=`, comparisons, range, `=""` | `eq`, `gt`, `gte`, `lt`, `lte`, `empty` |
| `date`, `datetime` | year, quarter, ISO week, month, day ([syntax](./syntax.md#values)) | plain → `eq`, `=`, comparisons, range, `=""` | `eq`, `gt`, `gte`, `lt`, `lte`, `empty` |
| `time` | `9:00`, `14:30:15`, `9am`, `2:30pm` | plain → `eq`, `=`, comparisons, range, `=""` | `eq`, `gt`, `gte`, `lt`, `lte`, `empty` |
| `duration` | `90min`, `1h30`, `1.5h`, `1:30`, a bare number with `unit`; each with `-` for a negative duration | plain → `eq`, `=`, comparisons, range, `=""` | `eq`, `gt`, `gte`, `lt`, `lte`, `empty` |
| `choice` | matched against the labels with text semantics | as `text` | `in`, `empty` |

A kind reads an operand only when the whole operand is one of its forms. A range `a..b` becomes
`{"all": [gte a, lte b]}`, a one-sided range its single condition.

### Row values

The in-memory executors read these row values; a value of another type never matches and never raises.

| Kind | TypeScript | Python |
| --- | --- | --- |
| `text` | `string` | `str` |
| `number` | finite `number` | `int`, finite `float`, `Decimal` (not `bool`) |
| `date` | `YYYY-MM-DD` | `YYYY-MM-DD`, `datetime.date` |
| `datetime` | ISO 8601 date-time (`Z`, `±HH:MM`, `±HHMM` or no offset), `YYYY-MM-DD` (midnight), `Date` | the same strings, `datetime.datetime`, `datetime.date` (midnight) |
| `time` | `HH:MM[:SS[.f]]`, every `datetime` row value (its wall-clock time) | the same, `datetime.time` |
| `duration` | a number in `valueUnit` (negative too), ISO 8601 `P[nD][T[nH][nM][n[.f]S]]` | the same, `datetime.timedelta` (negative too) |
| `choice` | the code; an integer as its decimal string | the same |

A date-time without an offset is a wall-clock time in the record zone.

## Matching

The executors apply these rules; the in-memory executors exactly, the database executors with the differences listed
on [Databases](../plugins/database.md#differences-from-the-in-memory-executor).

- A condition other than `empty` does not hold for a `null` / `None` or missing value. `not` holds exactly when its
  child does not hold, so `!status:late` also finds rows without a status.
- `empty` holds for `null` / `None`, a missing value, an empty list and, for `text` and `choice`, the empty string. A
  string of spaces is not empty.
- A list value is tested element by element: the condition holds when it holds for one element. Each condition tests
  the list on its own, so `tags:a tags:b` finds a row whose tags contain `a` and `b` in different elements.
- `text` folds case: Unicode NFC, then the default lower-case mapping, with the Turkish and Azerbaijani dotted and
  dotless *i* for those locales. `contains` and `eq` also ignore diacritics unless the field has
  `foldDiacritics: false`; a regular expression sees them.
- `text` comparisons use the executor's collation: `locale` (default) uses the ICU collator of the record locale at
  primary strength (`Intl.Collator` in TypeScript, PyICU in Python), `fold` compares the folded texts code point by
  code point.
- A `number` condition's value is a decimal string (`"12.5"`); a record written by other code may also carry a JSON
  number (`12.5`), which is read as the same decimal.
- A `datetime` period runs from 00:00 of its first day to 00:00 of the following day in the record zone. A wall-clock
  time in a DST gap is the first instant after the gap; one in an overlap is its first occurrence.
- A `time` period never crosses midnight: the last minute of the day ends at 24:00.
- A relative value (`{"relative": n}`, typed `+30min` or `-7d`) counts from the executor's `now`: in a `datetime`
  condition it is the millisecond `now + n`, in a `date` condition the day of the record zone's wall-clock time of
  `now` plus `n` (a day of 24 hours, so `-1d` is the previous calendar day across a DST change), in a `time` condition
  the time of day of the millisecond `now + n` in the record zone. A `time` condition on a field that also has `date` or
  `datetime` does not read a relative operand.
