# Extending

All configuration lives in a `Filtering` instance: its operand kinds, extension operators, locale conventions and
limits. Nothing is registered globally. The module-level functions (`parse`, `validate`, `describe`, …) use a default
instance with the built-in kinds (`defaultFiltering` in TypeScript, `DEFAULT` in Python); an application with
extensions creates its own and calls the same methods on it.

```ts
import { createFiltering } from '@dynamicforms/filtering';

const filtering = createFiltering({ kinds, operators, locales, limits });
filtering.parse(text, { fields, locale });
```

```python
from dynamicforms_filtering import Filtering

filtering = Filtering(kinds=kinds, operators=operators, locales=locales, limits=limits)
filtering.parse(text, fields, locale=locale)
```

A kind used in records that a TypeScript client and a Python server exchange is implemented in both languages, with
the same text forms, canonical values and matching; [test vectors](#testing-with-the-vectors) check that they agree.

## An operand kind

An operand kind turns an alternative of the filter text into conditions (`resolve`), checks a condition of a record
(`validate`), writes a canonical value as text (`format`) and tests a row value (`match`). The helpers `scalarKind` /
`scalar_kind` (ordered points) and `periodKind` / `period_kind` (half-open periods) build a kind from a parse
function and an ordering, with the syntax of the built-in `number` and `time` kinds: plain and `=` give `eq`,
comparisons and ranges compare, `=""` gives `empty`.

The example below adds `app.daypart`: the words `morning`, `afternoon` and `evening` as periods of the time of day. A
`departure` field with the kinds `time` and `app.daypart` then reads both `departure:<8:00` and `departure:morning`,
and `departure:<afternoon` finds departures before 12:00.

::: code-group

<<< @/examples/extending.ts#daypart{ts} [TypeScript]

<<< @/examples/extending.py#daypart{py} [Python]

:::

| Member | TypeScript | Python |
| --- | --- | --- |
| name, prefixed with the application's namespace | `name` | first argument |
| canonical value of a whole operand, or `null` / `None` | `parse(text, context, field)` | `read(text, field, context)` |
| is a value canonical | `isCanonical(value, field, context)` | `is_value(value, field, context)`; default: `format` then `read` gives it back |
| `[start, end)` of a canonical value | `bounds(value, context)` | `bounds(value, context)` |
| point of a row value, or `null` / `None` | `read(value, context)` | `row(value, context)` |
| canonical value as text | `format(value, context, field?)`; default `String(value)` | `format(value, context)`; default `str` |
| the kind needs the record zone | `needsZone` | `needs_zone` |
| help items | `help`, `helpSection` | `help` |

A scalar kind takes `point(value, context)` / `key(value, context)` (the comparable point of a canonical value)
instead of `bounds`, and an optional `compare(a, b)` in TypeScript.

The words of `app.daypart` are English in the example; a kind with words reads them in the language of
`context.locale`. `format` writes a value that `parse` reads back in the same locale, so a description and the text
it was parsed from agree.

### The contract

A kind written without the helpers implements this contract:

```ts
interface OperandKind<V = unknown> {
  readonly name: string;
  readonly syntax: readonly string[]; // syntax operators it resolves
  readonly operators: readonly string[]; // record operators it accepts in a condition
  readonly needsZone?: boolean;
  readonly help?: readonly string[];
  readonly helpSection?: string;
  resolve(alternative: Alternative, field: FieldDefinition, context: KindContext): FilterNode | null;
  validate(condition: Condition, field: FieldDefinition, context: KindContext): FilteringErrorObject | null;
  format(value: V, context: KindContext, field?: FieldDefinition): string;
  match(condition: Condition, value: unknown, context: MatchContext): boolean;
  describe?(condition: Condition, field: FieldDefinition, context: KindContext): KindDescription | null;
  fieldHelp?(field: FieldDefinition): KindDescription | null;
}
interface Alternative {
  operator: string; // the syntax operator
  operands: readonly (string | null)[]; // one for plain and a prefix operator, two for a range, none for `empty`
  text: string; // the alternative as typed, quotes included
  position: number;
}
interface KindContext { locale: string; conventions: LocaleConventions; zone: string | null; filtering: Filtering }
interface MatchContext extends KindContext { collation: Collation; field: FieldDefinition; now?: number }
```

A range has `null` for a missing end. `now` is the moment of filtering in epoch milliseconds, for relative values.

- `resolve` returns `null` / `None` when the operand is not a value of the kind (the kind declines); the parser then
  tries the next kind. It is called only for operators in `syntax`. For a prefixed term, an alternative that no
  matched field resolves is `unsupported_operator` when no matched field's kind lists its syntax operator in `syntax`,
  else `invalid_value`.
- `match` is called with a row value that is neither null, missing nor a list; the executor handles those. It returns
  `false` for a value the kind does not read.
- `describe` returns a catalogue key and parameters for the condition phrase, or `null` for the generic phrase
  `filtering.describe.op.<op>`.
- `fieldHelp` returns a catalogue key and parameters for a help item about one field of the kind, or `null` for none.
  `help(fields, t)` adds the item after the kind's `help` items, once per field in list order. The built-in kinds use
  it for a `text` field that keeps diacritics significant, for what a relative operand means on a `time` field and for
  the unit of a bare number of a `duration` field.

The Python protocol `OperandKind` has the same members in snake_case; `describe` returns `(key, params)` or `None`.
`help_section` and `field_help(field)` (returns `(key, params)` or `None`) are optional attributes outside the
protocol.

## An operator

An extension operator is a symbol the user types before an operand. It is declared as `{name, symbol}`, and a kind
accepts it by listing the name in `syntax`. The symbol is one or more code points and contains no whitespace, quote
character (`"`, `„`, `“`, `”`, `»`, `«`), letter (`L*`) or decimal digit (`Nd`), and none of the code points the
built-in syntax and operands use: `!`, `:`, `;`, `/`, `>`, `<`, `=`, `.`, `,`, `-`. `createFiltering` throws and
`Filtering` raises `ValueError` for an invalid symbol or one that conflicts with another.

An alternative whose first code points are the unquoted symbol is that syntax operator, with the rest as its operand;
the longest matching symbol wins. The parser recognises extension operators after the built-in prefix operators (a
regular expression, `>=`, `<=`, `>`, `<`, `=""`, `=`) and before a range.

The example adds `~` (`about`) for durations: `walk:~30min` finds walking times within 10 % of 30 minutes. The kind
`app.about` resolves the operator into a range of built-in `duration` conditions, so records stay readable by every
executor without further registration.

::: code-group

<<< @/examples/extending.ts#about{ts} [TypeScript]

<<< @/examples/extending.py#about{py} [Python]

:::

A kind that resolves an extension operator into a condition with its own `op` matches that condition in its `match`,
and the database executors need a [translator](../plugins/database.md#translators) for it.

## Registering

::: code-group

<<< @/examples/extending.ts#registering{ts} [TypeScript]

<<< @/examples/extending.py#registering{py} [Python]

:::

Extension kinds come after the built-in kinds; their names must not repeat a built-in or registered name.

## Locale conventions

The decimal separator, numeric date order, date separator and clock format of a locale come from a table generated
from CLDR and shipped with both packages, never from the platform (`Intl`, Babel):

| Key | Meaning | `sl` | `en` | `en-GB` | `de` | `ja` |
| --- | --- | --- | --- | --- | --- | --- |
| `decimal` | decimal separator | `,` | `.` | `.` | `,` | `.` |
| `dateOrder` | order of the numeric date | `DMY` | `MDY` | `DMY` | `DMY` | `YMD` |
| `dateSeparator` | separator `format` writes | `.` | `/` | `/` | `.` | `/` |
| `hour12` | `format` writes `am` / `pm` | `false` | `true` | `false` | `false` | `false` |

The table (`locale-conventions.json`; npm `@dynamicforms/filtering/locale-conventions.json`, Python package data
`dynamicforms_filtering/data/locale-conventions.json`) has every CLDR locale and names the pinned CLDR release it is
generated from (`npm run generate:locale-conventions`). `decimal` is CLDR's `symbols/decimal` for the `latn` numbering
system, `dateOrder` the order of `y`, `M` and `d` in the short date pattern, `dateSeparator` the first of `.`, `/` and
`-` in that pattern (else `.`), and `hour12` whether the short time pattern uses `h` or `K`. The conventions do not
change the separators of the syntax: `;`, `..`, `:` and the quotes are the same in every locale.

The lookup canonicalises the case of the tag (`en-gb` → `en-GB`), tries the full tag, then drops the last subtag
repeatedly, then uses `root` (`decimal "."`, `dateOrder "YMD"`, `dateSeparator "-"`, `hour12 false`). `locales` maps
BCP 47 tags to partial conventions, merged over the table entry of the same tag, or over the lookup result for a tag
the table does not have:

```ts
createFiltering({ locales: { 'sl-IT': { decimal: '.' } } });
```

```python
Filtering(locales={"sl-IT": {"decimal": "."}})
```

`conventions(locale)` returns the conventions an instance uses for a locale.

## Limits

| Limit | TypeScript | Python | Default |
| --- | --- | --- | --- |
| text length, in code points (`too_long`) | `textLength` | `text_length` | 1000 |
| conditions in a record (`too_complex`) | `conditions` | `conditions` | 500 |
| nesting depth of groups (`too_complex`) | `depth` | `depth` | 16 |
| regular expression length (`invalid_regex`) | `regexLength` | `regex_length` | 200 |

```ts
createFiltering({ limits: { textLength: 200 } });
```

```python
from dynamicforms_filtering import Filtering, Limits

Filtering(limits=Limits(text_length=200))
```

## Testing with the vectors

The repository's `tests/vectors/` directory holds the acceptance tests both packages pass: JSON files of operands,
formats, parses, validations, matches, descriptions and error texts, described in
[tests/vectors/README.md](https://github.com/dynamicforms/filtering/blob/main/tests/vectors/README.md). An application
with extension kinds writes vectors in the same format and runs them against its instance in both languages:

```ts
import { runVectors } from '@dynamicforms/filtering/vectors';

const failures = runVectors('vectors', { filtering, messages: { en: appMessages } });
expect(failures).toEqual([]);
```

```python
from dynamicforms_filtering.i18n import translator
from dynamicforms_filtering.vectors import VectorRunner


def test_vectors():
    runner = VectorRunner("vectors", filtering, translator=lambda locale: translator(locale, APP_MESSAGES))
    assert [result for result in runner.run_all() if result.status == "failed"] == []
```

`run_vectors(directory, filtering)` returns the failing cases with the shipped catalogue only.
