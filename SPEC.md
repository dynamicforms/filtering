# @dynamicforms/filtering — normative specification

This document specifies **filtering**: a JSON record format for filters (a tree of conditions on named fields), a
text syntax that a user types into one search input, the parser that turns such a text into a record, the matching
semantics of a record, the description of a record in words, and the extension and plugin contracts through which
applications add operand kinds and operators and execute records in memory or in a database.

The library has two implementations that behave identically: `@dynamicforms/filtering` (npm, TypeScript) and
`dynamicforms-filtering` (PyPI, Python, import name `dynamicforms_filtering`). This document and the test vectors
in `tests/vectors/` are sufficient to write a third implementation that produces the same records, errors, matches and
descriptions.

Requirement levels are RFC 2119: **MUST**, **MUST NOT**, **SHOULD**, **MAY**. Every rule carries a stable id of the
form `FLT-<GROUP>-NNN` and is cross-referenced by id only. Sections 2–6 define the forms the rules refer to; §7 lists
the rules by group, groups in alphabetical order.

| Group | Subject |
| --- | --- |
| `DSC` | description of records, error texts, help |
| `ERR` | errors |
| `EXT` | extension: operand kinds, operators, locale conventions |
| `FLD` | field definitions |
| `FMT` | the record format |
| `LOC` | locale conventions |
| `MCH` | matching semantics |
| `OPD` | built-in operand kinds |
| `OPR` | operators |
| `PKG` | packaging |
| `PLG` | plugins that execute a record |
| `TXT` | the text syntax and the parser |
| `VEC` | test vectors |

The only version in the system is the record's `version` integer (FLT-FMT-002). The packages' semver versions the
packages, not the record format.

---

## 1. Vocabulary

| Term | Definition |
| --- | --- |
| **record** | A filter as JSON: the root object of §2. Independent of the text it was parsed from and of the platform that executes it. |
| **node** | A condition, or a group (`all`, `any`, `not`) of nodes. |
| **condition** | A test of one field's value: field, operand kind, operator, canonical value. |
| **field definition** | What the parser and the executors know about one field: name, label, aliases, operand kinds, options (§3). |
| **operand kind** | A type of value with its text forms, canonical JSON value, operators and matching rules (`text`, `number`, `date`, `datetime`, `time`, `duration`, `choice`, or an extension). |
| **canonical value** | The JSON value a condition carries for its kind; one value has exactly one canonical form. |
| **period** | A canonical value that denotes a half-open interval `[start, end)`: a date pattern (`2026-08`) or a time of day (`09:00`). |
| **filter text** | The text a user types. |
| **token** | A maximal run of filter text characters that are not whitespace outside quotes (§4.1). |
| **term** | One token, parsed: optional negation, optional field prefix, one or more alternatives. |
| **alternative** | One operand with its syntax operator (`/re/`, `>x`, `=x`, `a..b`, plain `x`, `=""`). |
| **syntax operator** | The operator an alternative is written with: `plain`, `eq`, `gt`, `gte`, `lt`, `lte`, `range`, `regex`, `empty`, or an extension's. |
| **record operator** | The `op` of a condition: `contains`, `eq`, `gt`, `gte`, `lt`, `lte`, `regex`, `in`, `empty`, or an extension's. |
| **row** | One item an in-memory executor tests: an object, mapping or other value the field accessor reads (FLT-MCH-002). |
| **row value** | The value the field accessor returns for one field of one row. |
| **executor** | A plugin that turns a record into something that selects rows: a predicate, an adorm `Q`, a Django `Q`. |
| **binding** | What a database executor knows about one field: how the field is read in the database (FLT-PLG-010). |
| **locale conventions** | Decimal separator, numeric date order, date separator and clock format of a locale (§6). |
| **catalogue** | The vue-i18n JSON message files the library ships (`locales/<language>.json`). |
| **position** | A 0-based index into the filter text, counted in Unicode code points. |
| **fold** | The case normalisation of FLT-MCH-005. |

---

## 2. The record

### 2.1 Shape

```json
{
  "version": 1,
  "locale": "sl",
  "zone": "Europe/Ljubljana",
  "where": {
    "all": [
      {
        "any": [{ "field": "walk", "kind": "duration", "op": "lt", "value": 1800 }],
        "term": { "text": "walk:<30min", "position": 0, "fields": ["walk"] }
      },
      {
        "any": [{ "field": "transfers", "kind": "number", "op": "lte", "value": "1" }],
        "term": { "text": "transfers:<=1", "position": 12, "fields": ["transfers"] }
      },
      {
        "any": [{ "field": "arrival", "kind": "time", "op": "lt", "value": "09:00" }],
        "term": { "text": "arrival:<9:00", "position": 26, "fields": ["arrival"] }
      }
    ]
  }
}
```

Root object:

| Key | Type | Required | Meaning |
| --- | --- | --- | --- |
| `version` | integer | yes | Format version; this document defines `1`. |
| `locale` | string | yes | BCP 47 tag. Selects the fold tailoring (FLT-MCH-005) and the locale collation (FLT-MCH-008) of text conditions, and the language of descriptions. |
| `zone` | string | when a condition's kind needs a zone (FLT-FMT-009) | IANA time zone name. Periods and naive date-times are wall-clock times in this zone. |
| `where` | node or `null` | yes | The filter. `null` selects every row. |

Node, one of:

| Form | Keys | Meaning |
| --- | --- | --- |
| condition | `field`, `kind`, `op`, `value` (absent for `op: "empty"`) | FLT-MCH rules of the kind and operator. |
| all | `all`: array of nodes; optional `term` | Every node holds. An empty array holds for every row. |
| any | `any`: array of nodes; optional `term` | At least one node holds. An empty array holds for no row. |
| not | `not`: one node | The node does not hold. |

`term` is the annotation of a group parsed from one term: `text` (the token as typed, quotes included), `position`
(of the token's first character), `fields` (field names of the term's prefix, `null` for a term without a prefix),
and `negated` (`true` when the term starts with `!`; absent otherwise). Executors ignore `term`; descriptions use it
(FLT-DSC-003).

### 2.2 JSON Schema

The schema below is normative for the structure; FLT-FMT rules add the checks a schema cannot express (canonical
values per kind, known fields, operators per kind, zone).

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://docs.velis.si/dynamicforms/filtering/record-v1.json",
  "type": "object",
  "required": ["version", "locale", "where"],
  "additionalProperties": false,
  "properties": {
    "version": { "const": 1 },
    "locale": { "type": "string", "minLength": 1 },
    "zone": { "type": "string", "minLength": 1 },
    "where": { "oneOf": [{ "type": "null" }, { "$ref": "#/$defs/node" }] }
  },
  "$defs": {
    "node": { "oneOf": [
      { "$ref": "#/$defs/condition" }, { "$ref": "#/$defs/all" }, { "$ref": "#/$defs/any" }, { "$ref": "#/$defs/not" }
    ] },
    "condition": {
      "type": "object",
      "required": ["field", "kind", "op"],
      "additionalProperties": false,
      "properties": {
        "field": { "type": "string", "minLength": 1 },
        "kind": { "type": "string", "minLength": 1 },
        "op": { "type": "string", "minLength": 1 },
        "value": {}
      }
    },
    "all": { "type": "object", "required": ["all"], "additionalProperties": false, "properties": {
      "all": { "type": "array", "items": { "$ref": "#/$defs/node" } }, "term": { "$ref": "#/$defs/term" } } },
    "any": { "type": "object", "required": ["any"], "additionalProperties": false, "properties": {
      "any": { "type": "array", "items": { "$ref": "#/$defs/node" } }, "term": { "$ref": "#/$defs/term" } } },
    "not": { "type": "object", "required": ["not"], "additionalProperties": false, "properties": {
      "not": { "$ref": "#/$defs/node" } } },
    "term": {
      "type": "object",
      "required": ["text", "position", "fields"],
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string" },
        "position": { "type": "integer", "minimum": 0 },
        "fields": { "oneOf": [{ "type": "null" }, { "type": "array", "items": { "type": "string" } }] },
        "negated": { "const": true }
      }
    }
  }
}
```

### 2.3 Canonical values of the built-in kinds

| Kind | `value` | Examples |
| --- | --- | --- |
| `text` | string (as typed, quotes removed) | `"novak"`, `"Cesta svobode"`, `"^nov"` (regex source) |
| `number` | string: decimal number in canonical form, or a finite JSON number (FLT-OPD-004) | `"12.5"`, `"-3"`, `"0"`, `12.5` |
| `date`, `datetime` | string: date period; or a relative value | `"2026"`, `"2026-08"`, `"2026-10-21"`, `"2026-Q1"`, `"2026-W32"`, `{"relative": -604800}` |
| `time` | string: time-of-day period; or a relative value | `"09:00"`, `"09:00:30"`, `{"relative": 1800}` |
| `duration` | integer: seconds, negative for a negative duration | `1800`, `-120` |
| `choice` | array of strings: choice codes (op `in`) | `["open", "draft"]` |

Writers write numbers as decimal strings, so a record they produce has one serialisation in every language; readers
also accept a JSON number in a `number` condition (FLT-OPD-004).

A **relative value** is an object `{"relative": n}` with exactly that key and an integer `n`, |n| ≤ 2⁵³ − 1: `n`
seconds after (`n` > 0) or before (`n` < 0) the moment of filtering, `now`, which the executor supplies when it
executes the record (FLT-MCH-018). The record stores the offset, never the resolved moment, so a stored record stays
relative.

An **integer** in a `duration` value and in a relative value is a JSON number without a fraction, in any notation
(`60`, `60.0`, `6e1`, `-0.0`); readers treat it as that integer (`-0.0` as `0`), Python as an `int`. Writers write
integers without a fraction or an exponent.

---

## 3. Field definitions

```ts
interface FieldDefinition {
  name: string;                  // the record's `field`; unique within a field list
  label: string;                 // the text the user sees, in the parse locale's language
  aliases?: readonly string[];   // further prefixes (`walk`, `hoja`)
  kind: string | readonly string[];  // operand kinds, in order of preference
  search?: boolean;              // free-text terms search this field; default true
  options?: Readonly<Record<string, unknown>>;  // kind options (§5)
}
```

```python
@dataclass(frozen=True)
class FieldDefinition:
    name: str
    label: str
    kind: str | tuple[str, ...]
    aliases: tuple[str, ...] = ()
    search: bool = True
    options: Mapping[str, Any] = field(default_factory=dict)
```

The JSON form (test vectors, field lists sent between client and server) has the keys `name`, `label`, `aliases`,
`kind`, `search`, `options`. Option keys are camelCase in every language, because they are data, not identifiers.

Built-in options:

| Option | Kinds | Meaning |
| --- | --- | --- |
| `choices` | `choice` | Array of `{"value": string, "label": string}`; required. Labels in the parse locale's language. |
| `unit` | `duration` | Unit (`d`, `h`, `min`, `s`) of a bare number typed for this field (`walk:<30` = 30 min with `"unit": "min"`). Without it a bare number is not a duration. |
| `valueUnit` | `duration` | Unit of numeric row values; default `s`. |
| `foldDiacritics` | `text`, `choice` | `contains` and `eq` (and choice labels) ignore diacritics by the diacritic fold (FLT-MCH-006). Default `true`; `false` keeps diacritics significant. |

---

## 4. The text syntax

### 4.1 Characters and tokens

The parser reads the filter text as a sequence of Unicode code points. **Whitespace** is exactly the code points of
the Unicode `White_Space` property: U+0009–U+000D, U+0020, U+0085, U+00A0, U+1680, U+2000–U+200A, U+2028, U+2029,
U+202F, U+205F, U+3000. **Digits** are ASCII `0`–`9` only.

Quoting uses these pairs of an opening and a closing quote:

| Opening | Closing | Example |
| --- | --- | --- |
| `"` U+0022 | `"` U+0022 | `"Ana Marija"` |
| `„` U+201E | `“` U+201C | `„Ana Marija“` |
| `“` U+201C | `”` U+201D | `“Ana Marija”` |
| `»` U+00BB | `«` U+00AB | `»Ana Marija«` |
| `«` U+00AB | `»` U+00BB | `«Ana Marija»` |

Outside quotes, an opening quote opens a quoted run; inside it, only the closing quote of the same pair closes it, and
every other quote character is a quoted code point. A closing quote that is not an opening quote (`”`) is an ordinary
code point outside quotes. Every code point between an opening and its closing quote is **quoted**; the two quote
characters belong to no operand. A quoted code point is literal: it never acts as syntax (`!`, `:`, `;`, `/`, `>`,
`<`, `=`, `..`) and never ends a token. Outside quotes, whitespace ends a token. A token may consist of several quoted
and unquoted runs (`surname:"Ana Marija"`, `da"te cr"eated:2026`).

In the grammar below, a quoted literal such as `":"` matches only an **unquoted** code point; `char` matches any code
point of a token, quoted or not. The text of an operand is the concatenation of its code points, quotes removed.

### 4.2 Grammar

```ebnf
filter      = { ws } , [ token , { ws , { ws } , token } ] , { ws } ;
token       = term ;                                  (* the characters of one token, §4.1 *)
term        = [ "!" ] , [ prefix , ":" ] , value ;    (* prefix: FLT-TXT-007 *)
prefix      = char , { char } ;                       (* up to the first unquoted ":" *)
value       = [ alternative ] , { ";" , [ alternative ] } ;
alternative = regex | comparison | empty | equality | range | plain ;
regex       = "/" , char , { char } , "/" ;           (* the whole alternative; FLT-TXT-010 *)
comparison  = ( ">=" | "<=" | ">" | "<" ) , operand ;
empty       = "=" , open , close ;                    (* "=" and an empty quoted run, nothing else *)
open        = '"' | "„" | "“" | "»" | "«" ;           (* an opening quote, §4.1 *)
close       = '"' | "“" | "”" | "«" | "»" ;           (* the closing quote of the same pair *)
equality    = "=" , operand ;
range       = [ operand ] , ".." , [ operand ] ;      (* first unquoted "..", at least one operand *)
plain       = operand ;
operand     = char , { char } ;
```

The alternatives of one term are separated by unquoted `;` in every locale (the decimal comma of a locale never
separates). Recognition order within an alternative is the order of FLT-TXT-010..015: regex, comparison, empty,
equality, range, plain; extension operators (FLT-EXT-010) are recognised after the built-in prefix operators and
before range.

### 4.3 From terms to a record

A term resolves to one group node per term (FLT-TXT-020):

```text
!name:novak;>=m    →  { "not": { "any": [ name contains "novak", name gte "m",
                                           surname contains "novak", surname gte "m" ], "term": … } }
```

- The term's **field set** is the fields its prefix matched, or every field with `search: true` for a term without a
  prefix.
- For every field of the set (in field-list order), every kind of the field (in definition order), every alternative
  (in text order), the kind resolves the alternative to a node or declines (FLT-EXT-003). The term's `any` lists the
  resolved nodes in that order.
- The root `where` is `{"all": [<term node>, …]}` in text order, or `null` for a text without terms.

---

## 5. Built-in operand kinds

Each kind lists the syntax operators it accepts, the record condition each one resolves to, its text forms per
locale and the row values it accepts. `L` is the record locale's conventions (§6).

### 5.1 `text`

| Syntax | Record |
| --- | --- |
| plain `x` | `contains "x"` |
| `=x` | `eq "x"` |
| `>x`, `>=x`, `<x`, `<=x` | `gt`/`gte`/`lt`/`lte "x"` |
| `a..b`, `a..`, `..b` | `{"all": [gte "a", lte "b"]}`; one-sided: the single condition |
| `/re/` | `regex "re"` |
| `=""` | `empty` |

Every operand is a text value. Row values: strings.

### 5.2 `number`

Text form: optional `-`, one or more digits, optionally `L.decimal` and one or more digits (`12`, `-0,25` in `sl`,
`12.5` in `en`). No sign `+`, no exponent, no thousands separator, no leading or trailing separator. Canonical value:
FLT-OPD-004. Syntax operators: plain → `eq`, `=`, comparisons, range, `empty`. Row values: TS `number` (finite);
Python `int`, `float` (finite), `decimal.Decimal`; booleans are not numbers.

### 5.3 `date` and `datetime`

Text forms, tried in this order; `Y` is exactly four digits with value 0001–9999, `M` and `D` one or two digits, `s`
one of `.`, `/`, `-` (the same separator throughout one date):

| Form | Example (`sl`) | Example (`en-GB`) | Canonical | Period |
| --- | --- | --- | --- | --- |
| year `Y` | `2026` | `2026` | `2026` | the year |
| quarter `Qn.Y` (`q` or `Q`, n 1–4) | `Q1.2026` | `Q1.2026` | `2026-Q1` | three months |
| ISO week `Wn.Y` (`w` or `W`, n 1–53, one or two digits) | `W32.2026` | `W32.2026` | `2026-W32` | Monday to Monday, ISO 8601 week-year |
| ISO month `Y-M` | `2026-08` | `2026-08` | `2026-08` | the month |
| ISO day `Y-M-D` | `2026-10-21` | `2026-10-21` | `2026-10-21` | the day |
| full date in `L.dateOrder` | `21.10.2026` | `21/10/2026` | `2026-10-21` | the day |
| month and year in `L.dateOrder` | `8.2026` | `8/2026` | `2026-08` | the month |

A day that does not exist (`31.02.2026`), week 53 of a year with 52 weeks, month 0 or 13 and every other text are
not dates. Month and year in a locale whose date order has the year before the month is `Y s M` (`2026/8` in `ja`).

A relative operand (FLT-OPD-008), `+` or `-` followed by a duration (`+30min`, `-7d`, `-1h30min`), is tried before
these forms and gives a relative value.

`date` and `datetime` share the text forms and canonical values; they differ in their row values. Syntax operators:
plain → `eq`, `=` → `eq`, comparisons, range (`{"all": [gte a, lte b]}`), `empty`. Period semantics: FLT-MCH-011;
relative values: FLT-MCH-018.

Row values of `date`: `YYYY-MM-DD` strings; Python `datetime.date` (not `datetime.datetime`). Row values of
`datetime`: ISO 8601 date-time strings `YYYY-MM-DDTHH:MM[:SS[.f…]][Z|±HH:MM|±HHMM]`, `YYYY-MM-DD` strings
(midnight), TS `Date`, Python `datetime.datetime` and `datetime.date` (midnight). A date-time without an offset is a
wall-clock time in the record zone (FLT-MCH-012).

### 5.4 `time`

Time of day. Text forms: `H:MM`, `H:MM:SS` (H 0–23, one or two digits; MM, SS two digits, 00–59), and
`H[:MM[:SS]]am` / `…pm` (H 1–12, `am`/`pm` in any letter case, no space; `12am` is 00, `12pm` is 12) in every
locale. Canonical value: `HH:MM` or `HH:MM:SS` with two-digit fields; `HH:MM:SS` only when the text has seconds.
Period: the minute or the second the text names (`09:00` = `[09:00:00, 09:01:00)`). A form without minutes (`9am`)
denotes the minute `09:00`. A relative operand (FLT-OPD-008) gives a relative value (FLT-MCH-018), except on a field
whose kinds include `date` or `datetime`: there the `time` kind declines it, so the operand names a moment only.

Syntax operators: plain → `eq`, `=`, comparisons, range, `empty`. Row values: `HH:MM[:SS[.f…]]` strings, Python
`datetime.time`, and every row value of `datetime`, read as its wall-clock time in the record zone.

### 5.5 `duration`

Text forms (unit letters ASCII, in either case: `30S` is a duration, `30ſ` is not):

| Form | Example | Seconds |
| --- | --- | --- |
| unit sequence: `[n d][n h][n min][n s]`, at least one part, in this order, each unit once; every part after the first below its carry (h < 24, min < 60, s < 60) | `90min`, `1h30min`, `2d`, `1h30min15s` | 5400, 5400, 172800, 5415 |
| hours and minutes: `n h MM` (MM two digits, 00–59) | `1h30` | 5400 |
| one unit with a decimal fraction in `L.decimal` | `1,5h` (`sl`), `1.5h` (`en`) | 5400 |
| clock: `H:MM` or `H:MM:SS` (H any number of digits) | `1:30`, `0:45:30` | 5400, 2730 |
| bare number, when the field has the `unit` option | `30` with `"unit": "min"` | 1800 |

Every form may start with `-` for a negative duration (the delay of an early arrival): `-2min`, `-1h30min`,
`-1:30`, `-5` with `"unit": "min"` are −120, −5400, −5400 and −300 seconds; `-0s` is 0. A `+` sign makes no duration.

A text whose value is not a whole number of seconds, or whose magnitude is more than 2⁵³ − 1 seconds
(`Number.MAX_SAFE_INTEGER`), is not a duration (FLT-OPD-006). Canonical value: integer seconds. Syntax
operators: plain → `eq`, `=`, comparisons, range, `empty`. Row values: numbers in the field's `valueUnit` (default
`s`), ISO 8601 durations `P[nD][T[nH][nM][n[.f]S]]`, Python `datetime.timedelta`; numbers and `timedelta` values may
be negative.

### 5.6 `choice`

A field with a fixed set of codes, shown to the user by label (`options.choices`). Every alternative is matched
against the **labels** with the semantics of `text` (plain = labels containing the operand, `=` = labels equal to it,
comparisons, range and regex on labels); the record condition is `in` with the codes whose label matches, in
`choices` order. No label matches: the kind declines (no condition). `=""` → `empty`. Row values: strings (codes);
TS integers and Python `int` are read as their decimal string.

---

## 6. Locale conventions

| Key | Meaning | `sl` | `en` | `en-GB` | `de` | `ja` |
| --- | --- | --- | --- | --- | --- | --- |
| `decimal` | decimal separator | `,` | `.` | `.` | `,` | `.` |
| `dateOrder` | order of the numeric date | `DMY` | `MDY` | `DMY` | `DMY` | `YMD` |
| `dateSeparator` | separator the formatter writes (FLT-DSC-006) | `.` | `/` | `/` | `.` | `/` |
| `hour12` | the formatter writes `am`/`pm` | `false` | `true` | `false` | `false` | `false` |

The library ships the table for every CLDR locale (FLT-LOC-001); the columns above are examples from it.

---

## 7. The rules

### 7.1 `FLT-DSC-` — descriptions, error texts, help

- **FLT-DSC-001** `describe(record, fields, t)` MUST return the description of the record in the language of `t`,
  built only from catalogue keys (FLT-DSC-008) through `t`, with the parameters this section names. It MUST return
  the empty string for `where: null`. A field name that is not in `fields` is described by the name. Given the same
  record, fields and catalogue, the TS and Python implementations MUST return the same string.
- **FLT-DSC-002** A root `all` MUST be described as its children's descriptions joined with
  `filtering.describe.and`; the first code point of the result is upper-cased with the Unicode default mapping.
- **FLT-DSC-003** A group with a `term` annotation MUST be described as `filtering.describe.term {field, condition}`:
  `field` is `filtering.describe.anyField` for `fields: null`, else the labels of the named fields joined with
  `filtering.describe.or`; `condition` is the distinct condition phrases of the group's nodes, in order of first
  appearance, joined with `filtering.describe.or`. Conditions of the group with the same `op` among `eq`, `in`, `gt`,
  `gte`, `lt` and `lte` and without a phrase of their kind (FLT-EXT-005) MUST give one phrase
  `filtering.describe.op.<op> {value}`, at the place of the first of them, with `value` their distinct formatted
  values (FLT-DSC-004) in order of first appearance joined with `filtering.describe.or` (`Clock is 0:00 or 21:30`).
  The phrases of `contains` and `regex` are not merged: their messages enclose the value in delimiters. A two-node
  `all` of the group described by FLT-DSC-004 as a range has the `between` phrase. A `not` whose child carries a
  `term` with `negated: true` MUST be described as `filtering.describe.notTerm {field, condition}`. A group with a
  `term` and without nodes (a term no field reads, FLT-TXT-020) MUST be described as
  `filtering.describe.noMatch {text}` with `text` the term's text without the `!` of a negated term; under such a
  `not`, as `filtering.describe.not {content}` over `filtering.describe.group {content}` of that phrase
  (`Not (“x” matches nothing)`).
- **FLT-DSC-004** The condition phrase of a condition MUST be `filtering.describe.op.<op> {value}` with `value`
  formatted by its kind (FLT-DSC-006); `in` formats the labels of its codes joined with `filtering.describe.or`;
  `empty` has no parameter. In an `all`, the root included, a `gte a` condition directly followed by an `lte b`
  condition on the same field and kind MUST be described as one condition with the phrase
  `filtering.describe.op.between {from, to}` (`Age is between 1 and 2`). An extension kind MAY supply its own phrase
  (FLT-EXT-005).
- **FLT-DSC-005** Nodes without a `term` annotation MUST be described generically: a condition as
  `filtering.describe.condition {field, condition}` (field label, phrase); `any` and `all` as their descriptions
  (FLT-DSC-004 for a range) joined with `or`/`and`, wrapped in `filtering.describe.group {content}` when there is
  more than one and the group is the operand of a `not` or nested in another group with more than one child; `not`
  as `filtering.describe.not {content}`. An `all` without children, other than the root `all` (FLT-DSC-002), MUST
  be described as `filtering.describe.everyRow`, an `any` without children as `filtering.describe.noRow`.
- **FLT-DSC-006** Every kind MUST format its canonical value as an operand of the record locale (the text of one
  operand, quotes removed, §4.1) that the kind reads back as a plain operand to the same canonical value for that kind
  and locale (`format` then reading the operand is the identity): `number` with `L.decimal`; date periods as `Y`,
  `Qn.Y`, `Wn.Y`, and day and month in `L.dateOrder` with `L.dateSeparator`; `time` as `H:MM[:SS]`, with `am`/`pm` when
  `L.hour12`; `duration` as `-` for a negative value followed by the shortest unit sequence of its magnitude (`1h30min`,
  `-2min`); a relative value as `+` (for `n` ≥ 0) or `-` followed by the shortest unit sequence of |n| (`+30min`, `-7d`,
  `+0s`); `text` as the value. The operand is not filter text: written into filter text it needs quotes when it contains
  whitespace or syntax (`"a b"`, `";"`), and a text value containing `"` has no filter text form. Vectors:
  `tests/vectors/format/`.
- **FLT-DSC-007** `errorText(error, t)` MUST return `t("filtering.errors.<code>", params)` where `<code>` is the error
  code without its namespace and `params` are the error's params plus `column`, the position counted from 1, for an
  error with a position.
- **FLT-DSC-008** The catalogue MUST be one vue-i18n JSON file per language under `locales/` with every message under
  the top-level key `filtering`: `filtering.errors.<code>` for every ERR code, `filtering.describe.*` for FLT-DSC-002
  to FLT-DSC-005 and FLT-DSC-011, `filtering.help.*` for FLT-DSC-009, `filtering.input.*` for FLT-FLD-006. The
  library ships `en` and `sl`. Every message MUST compile without warnings in vue-i18n and in vue-i18n-python.
- **FLT-DSC-009** `help(fields, t)` MUST return a list of sections `{heading, items}`: the section
  `filtering.help.syntax` (items `words`, `phrase`, `field`, `alternatives`, `comparison`, `equality`, `range`,
  `negation`, `empty`, `regex`), then one section `filtering.help.kinds.<kind>` for each kind used by `fields`, in
  the order `text`, `number`, `date` (also for `datetime`), `time`, `duration`, `choice`, then extension kinds in
  registration order. Each section's heading is `<section>.heading` and its items are `<section>.items.<key>` in the
  order the kind declares, followed by the kind's field items: for each field of `fields` (in list order) whose kinds
  include the kind, the item `fieldHelp(field)` / `field_help(field)` returns, translated with its params. Each
  built-in field item has the param `field` (the field's label). `text` gives
  `filtering.help.kinds.text.fieldDiacritics` for a field whose `foldDiacritics` option is `false`, and no item for
  any other field. `time` gives
  `filtering.help.kinds.time.fieldRelative.<meaning>` for every field: `day` when the first of `date` and `datetime`
  among the field's kinds is `date`, `moment` when it is `datetime`, `timeOfDay` when the field has neither.
  `duration` gives `filtering.help.kinds.duration.fieldUnit.<unit>` for a field whose `unit` option is `d`, `h`,
  `min` or `s`, and no item for any other field. `helpHtml(fields, t)` MUST render the
  same sections as `<p><strong>heading</strong></p>` followed by `<ul>` of `<li>` items, every text HTML-escaped
  (`&`, `<`, `>`, `"`, `'` as numeric references).
- **FLT-DSC-010** In Python, `dynamicforms_filtering.i18n.translator(locale, messages=None)` (extra `[i18n]`) MUST
  return a `t` built on vue-i18n-python over the shipped catalogue merged with `messages`, with the fallback locale
  `en`. The TS core ships no translator: an application merges the catalogue into its own vue-i18n messages. The
  subpath `translatable` (optional peer `@dynamicforms/translatable`) MUST export `translateStrings(t, namespace?)`
  and a `translate` usable as `t`: a key `filtering.<path>` is looked up as `<namespace>.<path>` (`<path>` without a
  namespace) and falls back to the shipped `en` message, then to the key; any other key is looked up as it is.
- **FLT-DSC-011** In a description (FLT-DSC-003, FLT-DSC-004), a relative value of a `date`, `datetime` or `time`
  condition MUST be formatted as `filtering.describe.relative.future {offset}` for `n` > 0,
  `filtering.describe.relative.past {offset}` for `n` < 0 and `filtering.describe.relative.now` for `n` = 0, with
  `offset` the shortest unit sequence of |n| (`Departure < 30min from now`, `Day > 7d ago`).

### 7.2 `FLT-ERR-` — errors

- **FLT-ERR-001** An error MUST be an object `{code, position?, path?, params}`: `code` is `filtering.<code>` with
  `<code>` in snake_case; `position` is present for errors in filter text; `path` is a JSON Pointer into the record
  for errors in a record; `params` is a JSON object whose keys are camelCase. Both implementations MUST export
  `ERROR_NAMESPACE = "filtering"`.
- **FLT-ERR-002** `parse` MUST NOT throw for any text: it returns `{record, error}` with exactly one of them
  non-null. Only the first error in text order is reported; with an error, `record` is `null`.
- **FLT-ERR-003** `validate(record, fields)` MUST return the first error in document order or `null`, and MUST NOT
  throw for any JSON value, whatever its nesting depth: a structurally valid record nested deeper than
  `limits.depth` gives `too_complex`. Executors MUST validate before executing and raise `FilteringError` (Python
  exception; TS class extending `Error`) carrying the error object.
- **FLT-ERR-004** The error codes are exactly these, with these params:

  | Code | Raised by | Params | When |
  | --- | --- | --- | --- |
  | `unterminated_quote` | parse | — | A quote is not closed; position of the opening quote. |
  | `invalid_regex` | parse, validate | — | A regex is outside the portable subset (FLT-OPR-005); position of the opening `/`. |
  | `missing_operand` | parse | — | A comparison or `=` without an operand; position of the operator. |
  | `empty_range` | parse | — | `..` without either end; position of the first dot. |
  | `empty_value` | parse | — | A prefix that matched a field is followed by no alternative; position of the `:`. |
  | `empty_negation` | parse | — | `!` followed by no term; position of the `!`. |
  | `unsupported_operator` | parse, validate | `operator`, `field` | No matched field accepts the syntax operator (parse: prefixed terms only, position of the alternative); the kind does not accept `op` (validate). `field` is the label. |
  | `invalid_value` | parse, validate | `value`, `field` | No matched field's kind reads the operand (parse: prefixed terms only, position of the alternative); a value is not canonical for the kind or a choice code is not in `choices` (validate). |
  | `invalid_record` | validate | — | The record does not have the structure of §2.2. |
  | `unsupported_version` | validate | `version` | `version` is not `1`. |
  | `unknown_field` | validate | `field` | The condition names a field not in the field list. |
  | `unsupported_kind` | validate | `kind`, `field` | The condition's kind is not one of the field's kinds, or not registered. |
  | `zone_required` | parse, validate | — | A condition's kind needs a zone and there is none. |
  | `unknown_zone` | parse, validate | `zone` | The zone is not a name of the shipped IANA table, or the platform lacks its zone (FLT-FMT-009). |
  | `too_long` | parse | `limit` | The text is longer than the limit (FLT-TXT-024). |
  | `too_complex` | parse, validate | `limit` | The record has more conditions or a deeper nesting than the limits. |
  | `collation_unavailable` | executor construction, matching | `collation` | The locale collation is needed where it is not available (FLT-MCH-008). |

- **FLT-ERR-005** Every code of FLT-ERR-004 and of every extension MUST have a message in every shipped catalogue
  language. Extension codes use the extension's own namespace (`app.<code>`) and their messages are the
  application's.

### 7.3 `FLT-EXT-` — extension

- **FLT-EXT-001** All configuration MUST live in a `Filtering` instance, created with
  `createFiltering({kinds, operators, locales, limits})` (TS) or `Filtering(kinds=, operators=, locales=, limits=)`
  (Python). Nothing is registered globally. The packages export a default instance with the built-in kinds and
  module-level functions bound to it (`parse`, `validate`, `describe`, `errorText`, `help`, `helpHtml`, `format`).
- **FLT-EXT-002** An operand kind MUST implement the contract below. Names of built-in kinds are reserved; an
  extension kind's name SHOULD carry the application's prefix (`app.distance`). A kind used in records exchanged
  between a TS client and a Python server MUST be implemented in both languages and covered by the application's
  vectors (FLT-VEC-008).

  ```ts
  interface OperandKind<V = unknown> {
    readonly name: string;
    readonly syntax: readonly string[];       // syntax operators it resolves (§1)
    readonly operators: readonly string[];    // record operators it accepts in a condition
    readonly needsZone?: boolean;
    readonly help?: readonly string[];        // item keys of filtering.help.kinds.<name> or the extension's section
    resolve(alternative: Alternative, field: FieldDefinition, context: KindContext): FilterNode | null;
    validate(condition: Condition, field: FieldDefinition, context: KindContext): FilteringErrorObject | null;
    format(value: V, context: KindContext): string;
    match(condition: Condition, value: unknown, context: MatchContext): boolean;
    describe?(condition: Condition, field: FieldDefinition, context: KindContext): { key: string; params: object } | null;
    fieldHelp?(field: FieldDefinition): { key: string; params: object } | null;  // a help item about one field
  }
  interface Alternative { operator: string; operands: readonly (string | null)[]; text: string; position: number }
  interface KindContext { locale: string; conventions: LocaleConventions; zone: string | null; filtering: Filtering }
  interface MatchContext extends KindContext { collation: Collation; now?: number }  // now: FLT-MCH-018
  ```

  ```python
  class OperandKind(Protocol[V]):
      name: str
      syntax: tuple[str, ...]
      operators: tuple[str, ...]
      needs_zone: bool
      help: tuple[str, ...]
      def resolve(self, alternative: Alternative, field: FieldDefinition, context: KindContext) -> Node | None: ...
      def validate(self, condition: Condition, field: FieldDefinition, context: KindContext) -> ErrorObject | None: ...
      def format(self, value: V, context: KindContext) -> str: ...
      def match(self, condition: Condition, value: Any, context: MatchContext) -> bool: ...
      def describe(self, condition: Condition, field: FieldDefinition, context: KindContext) -> tuple[str, dict] | None: ...
  ```

  A Python kind MAY also have `help_section` and `field_help(field) -> tuple[str, dict] | None`; both are optional
  and outside the protocol.

  `Alternative.operands` holds one operand for a prefix operator and plain, two for range (`null` for a missing
  end), none for `empty`; `operator` is the syntax operator.
- **FLT-EXT-003** `resolve` MUST return `null`/`None` when the operand is not a value of the kind (the kind
  declines), and MUST NOT be called for a syntax operator outside `syntax`. The parser decides between
  `unsupported_operator` and `invalid_value` (FLT-TXT-021) from `syntax` and the return value.
- **FLT-EXT-004** `match` MUST be called only with a row value that is neither `null`, missing, nor a list (the
  executor applies FLT-MCH-003 and FLT-MCH-004), and MUST return `false` for a value the kind does not read.
- **FLT-EXT-005** `describe` returning `null` MUST fall back to FLT-DSC-004.
- **FLT-EXT-006** Both implementations MUST export helpers that build a kind from a parse function and an ordering
  (`scalarKind`, `scalar_kind`), and from a period parse function (`periodKind`, `period_kind`), with the plain,
  comparison, range and empty mappings of §5.2 and the period semantics of FLT-MCH-011.
- **FLT-EXT-010** An extension operator MUST be declared as `{name, symbol}`: `symbol` is one or more code points,
  none of which is whitespace (§4.1), a quote character of §4.1 (opening or closing), a letter (`L*`), a decimal
  digit (`Nd`) or a code point of the built-in syntax and operands: `!`, `:`, `;`, `/`, `>`, `<`, `=`, `.`, `,`, `-`.
  An alternative whose unquoted first code points are the symbol is that syntax operator with the rest as its
  operand; the longest matching symbol wins. `createFiltering` MUST throw/raise `ValueError` for a conflicting or
  invalid symbol. A kind accepts the operator by listing `name` in `syntax`.
- **FLT-EXT-011** An extension record operator (a new `op`) MUST be matched by the kind's `match` and translated by
  database executors through their translator registry (FLT-PLG-012); describing it needs
  `filtering.describe.op.<op>` in the application's messages or the kind's `describe`.
- **FLT-EXT-020** `locales` MUST be a mapping from BCP 47 tag to partial `LocaleConventions`, merged over the built-in
  table entry of the same tag (or of the lookup result of FLT-LOC-002 for a new tag).

### 7.4 `FLT-FLD-` — field definitions

- **FLT-FLD-001** Field names MUST be unique within a field list; `createFiltering`-bound functions MUST throw/raise
  `ValueError` for a duplicate name, an empty label, an unregistered kind, a `choice` field without `choices`, or
  duplicate choice codes.
- **FLT-FLD-002** A field's `kind` MAY list several kinds; the parser offers every alternative to each kind in the
  listed order (§4.3), so one term can yield conditions of several kinds on one field (`arrival` with
  `["datetime", "time"]`: `arrival:21.10.2026` is a date, `arrival:<9:00` a time of day).
- **FLT-FLD-003** A field with `search: false` MUST be reachable only through a prefix.
- **FLT-FLD-004** Labels, aliases and choice labels are texts in the language of the parse locale; the caller passes
  the field list that belongs to the locale it parses or describes in.
- **FLT-FLD-005** The TS export `@dynamicforms/filtering/vue-grid` MUST provide
  `fieldsFromColumns(columns, definitions)`: the labels of vue-grid column definitions (flat or responsive, unique by
  field name, the first label wins, a function label called, `RenderContent` reduced to its text) applied to
  `definitions` (name → `Omit<FieldDefinition, 'label'>`); columns without a definition or with an empty label are
  left out.
- **FLT-FLD-006** The TS export `@dynamicforms/filtering/vuetify` MUST provide the search input `DfFilterInput`
  (Vue 3, Vuetify 4) over `fields`, `locale` and `zone`. It MUST emit the record of its text when the text is applied
  (Enter; with `apply: 'live'` also after a debounce): `null` for an empty or blank text; for a text with a parse
  error nothing while `keepRecordOnError` is true (the default), else `null`. Enter MUST emit also a record equal to
  the applied one; the debounce MUST emit only a record that differs from it. Enter on the help button MUST NOT apply
  the text. The row under the input MUST show the error text (FLT-DSC-007) of a parse error, the hint for an empty
  text, else the description (FLT-DSC-001) of the parsed record. Its help MUST hold the sections of FLT-DSC-009 with,
  after `filtering.help.syntax`, a section `filtering.input.fields` listing every field with its aliases and kinds,
  each section heading a heading element (`<h1>`…`<h6>`). Its own strings are `filtering.input.*` of the catalogue.

### 7.5 `FLT-FMT-` — the record format

- **FLT-FMT-001** A record MUST have the structure of §2.2; anything else is `invalid_record` with the `path` of the
  first offending node.
- **FLT-FMT-002** `version` MUST be `1`. A reader MUST refuse every other value with `unsupported_version`. The
  version changes only when the meaning of an existing record changes; a new kind, operator or optional key does not
  change it.
- **FLT-FMT-003** A reader MUST refuse unknown keys (`invalid_record`).
- **FLT-FMT-004** A condition's `field` MUST name a field of the field list (`unknown_field`), its `kind` MUST be one
  of that field's kinds (`unsupported_kind`), its `op` MUST be in the kind's `operators` (`unsupported_operator`),
  and its `value` MUST be canonical for the kind (`invalid_value`).
- **FLT-FMT-005** `value` MUST be absent for `empty` and present for every other built-in operator.
- **FLT-FMT-006** For `regex`, the value MUST be a pattern of the portable subset (FLT-OPR-005); validation applies
  the same check as the parser.
- **FLT-FMT-007** Serialisation: both implementations MUST write records with the key order of §2.1 (`version`,
  `locale`, `zone`, `where`; `field`, `kind`, `op`, `value`; group key, then `term`) and without `zone` when it is
  `null`, so a record from either implementation is byte-identical after `JSON.stringify` / `json.dumps(...,
  ensure_ascii=False, separators=(",", ":"))`.
- **FLT-FMT-008** Readers MUST compare records structurally; the byte form of FLT-FMT-007 serves tests and caching.
- **FLT-FMT-009** A record MUST have `zone` when a condition's kind has `needsZone` (`datetime`, `time`) or a `date`
  condition has a relative value (§2.3), else `zone_required` (validate: at the condition's `kind`, or its `value` for
  the relative `date` value). `zone` MUST be a name of the shipped IANA table `dynamicforms_filtering/data/zones.json`
  (`unknown_zone`): a `Zone` or `Link` name of the IANA time zone database release it names, exactly in its letter
  case, without the zones of its `backward` and `factory` files and without names of system databases (`localtime`,
  `posixrules`, `posix/…`, `right/…`). A link is evaluated as the zone it resolves to; parse writes `zone` as given.
  A name whose zone the platform's time zone database lacks is `unknown_zone` too.
- **FLT-FMT-010** `locale` MUST be a well-formed BCP 47 tag (`invalid_record` otherwise); an unknown but well-formed
  tag uses the lookup of FLT-LOC-002.

### 7.6 `FLT-LOC-` — locale conventions

- **FLT-LOC-001** Locale conventions MUST come from the table the library ships (`locale-conventions.json`, generated
  from a pinned CLDR release named in the file), never from the platform (`Intl`, Babel). `decimal` is CLDR's
  `symbols/decimal` for the latn numbering system; `dateOrder` the order of `y`, `M`, `d` in the short date pattern;
  `dateSeparator` the first character among `.`, `/`, `-` in that pattern, else `.`; `hour12` whether the short time
  pattern uses `h` or `K`.
- **FLT-LOC-002** Lookup MUST canonicalise the tag's case (`en-gb` → `en-GB`), try the full tag, then drop the last
  subtag repeatedly, then use `root` (`decimal "."`, `dateOrder "YMD"`, `dateSeparator "-"`, `hour12 false`).
- **FLT-LOC-003** Locale conventions MUST NOT change the separators of the syntax: `;`, `..`, `:` and `"` are the
  same in every locale.

### 7.7 `FLT-MCH-` — matching semantics

These rules define the result of a record for a row; the in-memory executors implement them exactly, database
executors as FLT-PLG-013 states.

- **FLT-MCH-001** `where: null` and an empty root `all` match every row; `{"any": []}` matches no row; `not` is
  two-valued: it holds exactly when its child does not hold.
- **FLT-MCH-002** The field accessor MUST read a field's row value by field name: in TS the row's own property of
  that name (`Object.hasOwn`), in Python `row[name]` for a `Mapping` and `getattr(row, name)` otherwise; a missing
  property, key or attribute is **missing**. Executors accept a custom accessor `value(row, field)`.
- **FLT-MCH-003** A condition other than `empty` MUST NOT hold for a `null`/`None` or missing row value.
- **FLT-MCH-004** A row value that is a list (TS `Array`, Python `list` or `tuple`) MUST be tested element by
  element: the condition holds when it holds for at least one element; elements that are themselves lists never
  match. Each condition tests the list on its own: `all[a, b]` on a list field holds when one element satisfies `a`
  and one, possibly another, satisfies `b`.
- **FLT-MCH-005** **Fold** MUST be: Unicode NFC normalisation, then the Unicode default lower-case mapping (TS
  `String.prototype.toLowerCase`, Python `str.lower`), with the tailoring of `tr` and `az`: `I` → `ı` and `İ` → `i`
  before the mapping, for a record locale whose language subtag is `tr` or `az`.
- **FLT-MCH-006** `text`: `contains` holds when fold(operand) is a substring of fold(row value); `eq` when they are
  equal; `regex` when the pattern finds a match anywhere in the NFC row value, case-insensitively (FLT-OPR-006).
  Unless the field's option `foldDiacritics` is `false`, both sides of `contains` and `eq` use the **diacritic
  fold** instead: fold, then every code point replaced by the default rules of the PostgreSQL extension `unaccent`
  (the shipped table `dynamicforms_filtering/data/unaccent.json`, generated from `contrib/unaccent/unaccent.rules` of
  the pinned PostgreSQL release; a code point without a rule stays), then fold again (`kovac` matches `Kovač`,
  `dorde` `Đorđe`, `strasse` `Straße`, `(c)` `©`; marks of other scripts, such as Hebrew points, stay). `regex`
  always sees the diacritics of the row value.
- **FLT-MCH-007** `text` `gt`, `gte`, `lt`, `lte` MUST compare the row value with the operand by the executor's
  collation (FLT-MCH-008); the range is inclusive at both ends.
- **FLT-MCH-008** A collation is `fold` or `locale`. `fold` compares fold(a) and fold(b) code point by code point
  (TS MUST NOT compare UTF-16 code units). `locale` is the ICU collator of the record locale at primary strength
  (TS `Intl.Collator(locale, {sensitivity: "base"})`; Python PyICU, extra `[icu]`). The default is `locale`. Without
  PyICU, Python executors MUST raise `collation_unavailable` at construction when the record has a `text` condition
  with `gt`, `gte`, `lt` or `lte`, and while matching when another kind compares by the collation.
- **FLT-MCH-009** `number`: the condition's decimal (FLT-OPD-004; a JSON number as the decimal of its shortest
  round-trip form) is compared with the row value numerically. TS converts the decimal with `Number()`. Python
  compares a `float` row value with `float(decimal)` and an `int` or `Decimal` row value with `Decimal(decimal)`.
  `NaN` and infinities never match.
- **FLT-MCH-010** `duration`: the row value converted to seconds (number × `valueUnit` seconds; ISO duration;
  `timedelta.total_seconds()`) is compared with the condition's seconds as a point.
- **FLT-MCH-011** Period semantics, for `date`, `datetime` and `time`: with the period `[s, e)`, `eq` holds for
  `s ≤ v < e`, `gt` for `v ≥ e`, `gte` for `v ≥ s`, `lt` for `v < s`, `lte` for `v < e`; a range `a..b` is therefore
  `[s(a), e(b))`.
- **FLT-MCH-012** `datetime`: `s` and `e` are the instants of 00:00 wall-clock time of the period's first and
  following day in the record zone; a wall-clock time in a gap is the first instant after the gap, one in an overlap
  is its first occurrence. `s` of 0001-01-01 is −∞ and `e` of 9999-12-31 is +∞. Row values are instants;
  fractional seconds are truncated to milliseconds in both implementations. Every valid date-time of years 0001–9999
  is read, also when its offset or the record zone puts the instant outside those years (`0001-01-01T00:30+05:00`);
  the offset of the record zone at an instant in the first day of year 1 or the last two days of 9999 (UTC) or
  outside them is its offset at the nearest instant inside. A string row value that is not a valid date-time
  (`2026-02-30`, `T24:00`, `10:60`) matches nothing.
- **FLT-MCH-013** `date`: row values are calendar dates; `s` and `e` are days; no zone is involved.
- **FLT-MCH-014** `time`: `v` is the time of day in milliseconds since midnight (a `datetime` row value's wall-clock
  time in the record zone); `e` of the last minute of the day is 24:00. Comparisons never cross midnight.
- **FLT-MCH-015** `choice`: `in` holds when the row value (FLT-OPD-007) is one of the codes.
- **FLT-MCH-016** `empty` holds for a `null`/`None` or missing row value, an empty list, and for `text` and `choice`
  the empty string. A string of whitespace is not empty.
- **FLT-MCH-017** A row value of a type the condition's kind does not read MUST NOT match and MUST NOT raise.
- **FLT-MCH-018** A relative value (§2.3) MUST be resolved by the executor with its `now` (FLT-PLG-002,
  FLT-PLG-014), an instant in epoch milliseconds, once per predicate or `Q`. The instant `t` is `now + n × 1000`
  clamped to [0001-01-01T00:00:00.000Z, 9999-12-31T23:59:59.999Z]. The period of the value, compared by
  FLT-MCH-011: `datetime` `[t, t + 1 ms)`, with `s` = −∞ when `t` is the first instant and `e` = +∞ when `t` is the
  last; `date` the day of `u`, the wall-clock time of `now` in the record zone plus `n × 1000` ms counted on the
  wall clock (a day is always 86 400 s, so `-1d` is the previous calendar day and `-7d` the same weekday a week back
  also across a DST change), `u` clamped to 0001-01-01T00:00 … 9999-12-31T23:59:59.999; `time` `[w, w + 1 ms)` with
  `w` the time of day of `t`'s wall-clock time in the record zone, so a range of relative times does not cross
  midnight (FLT-MCH-014) and an offset counts elapsed time across a DST change (`+1h` at 02:30 before the change to
  winter time is 02:30).

### 7.8 `FLT-OPD-` — built-in operand kinds

- **FLT-OPD-001** The built-in kinds are exactly `text`, `number`, `date`, `datetime`, `time`, `duration` and
  `choice`, with the text forms, canonical values, syntax operators and row values of §5.
- **FLT-OPD-002** A kind MUST read an operand only when the whole operand text is one of its forms; a partial match
  declines.
- **FLT-OPD-003** Every number, date, time and duration form uses ASCII digits only (§4.1).
- **FLT-OPD-004** Canonical number: no leading zeros in the integer part (one `0` for zero), no trailing zeros in
  the fraction, no `.` without a fraction, `.` as separator, `-` only for a non-zero value (`007` → `7`, `-0,50` →
  `-0.5`, `-0` → `0`). Writers (parse and every other producer of records) MUST write a `number` value as a canonical
  decimal string. Readers (validation, executors, description) MUST also accept a finite JSON number (not a boolean)
  and treat it as the canonical decimal of its shortest round-trip form without exponent (`12.5` → `"12.5"`, `1e21` →
  `"1000000000000000000000"`); an integer beyond 2⁵³ − 1 is exact in Python and rounded to a double in TS.
- **FLT-OPD-005** Date periods MUST use the proleptic Gregorian calendar and years 0001–9999. Week `Wn.Y` is week n
  of ISO week-year Y (week 1 contains 4 January). Canonical forms zero-pad month, day and week to two digits.
- **FLT-OPD-006** `duration` values MUST be whole seconds (an integer of §2.3), negative or not, with a magnitude of
  at most 2⁵³ − 1; a text whose value is not is not a duration. Unit names match ASCII letters in either case only,
  without Unicode case folding (`ſ` is not `s`).
- **FLT-OPD-007** `choice` codes are strings; an integer row value is compared as its decimal string.
- **FLT-OPD-008** A relative operand MUST be `+` or `-` followed by one of the duration forms of §5.5 other than the
  bare number, read with the record locale's `L.decimal`; its value is `{"relative": n}` with `n` the duration's
  seconds, negated after `-` (`-0s` gives `0`). `date`, `datetime` and `time` read it (§5.3, §5.4); `number` and
  `duration` read no relative operand: a `-` on a `number` or `duration` operand is the sign of its value (§5.2, §5.5).

### 7.9 `FLT-OPR-` — operators

- **FLT-OPR-001** The built-in syntax operators are `plain`, `eq` (`=x`), `gt` (`>x`), `gte` (`>=x`), `lt` (`<x`),
  `lte` (`<=x`), `range` (`a..b`), `regex` (`/re/`), `empty` (`=""`). The built-in record operators are `contains`,
  `eq`, `gt`, `gte`, `lt`, `lte`, `regex`, `in`, `empty`.
- **FLT-OPR-002** Each built-in kind accepts exactly the operators of its §5 table.
- **FLT-OPR-003** A range resolves to an `all` of `gte` and `lte`, or to the single condition of a one-sided range;
  a range with an end a kind does not read declines for that kind.
- **FLT-OPR-004** Negation exists only at term level (`!`) and in records (`not`).
- **FLT-OPR-005** A regex pattern MUST belong to the portable subset, else `invalid_regex`:

  ```ebnf
  pattern     = branch , { "|" , branch } ;
  branch      = { piece } ;
  piece       = atom , [ quantifier ] ;
  atom        = literal | "." | "^" | "$" | class | escape | "(" , pattern , ")" | "(?:" , pattern , ")" ;
  quantifier  = ( "*" | "+" | "?" | "{" , int , [ "," , [ int ] ] , "}" ) , [ "?" ] ;
  class       = "[" , [ "^" ] , classitem , { classitem } , "]" ;
  classitem   = classchar , [ "-" , classchar ] | escape ;
  escape      = "\" , ( "d" | "D" | "w" | "W" | "s" | "S" | "b" | "B" | meta ) ;
  meta        = "\" | "." | "^" | "$" | "|" | "?" | "*" | "+" | "(" | ")" | "[" | "]" | "{" | "}" | "/" | "-" ;
  literal     = ? any code point except meta ? ;
  classchar   = ? any code point except "\", "]" ? ;
  ```

  `\d` is `[0-9]`, `\w` is `[A-Za-z0-9_]`, `\s` the whitespace of §4.1, `\b` the boundary between a code point that
  matches `\w` and one that does not (or the start or end of the text); `.` is any code point except U+000A, U+000D,
  U+2028, U+2029. `\D`, `\W`, `\S`, `[^…]`, and `\D`, `\W`, `\S` inside a class, match exactly the code points the
  non-negated form does not match. `{m,n}` requires m ≤ n ≤ 1000. A quantified group whose content contains an
  unbounded quantifier (`*`, `+`, `{m,}`) under an unbounded quantifier (`(a+)+`, `(a*)*`) is refused. The *size* of
  a pattern, at most 1000, counts every atom other than a group once per copy: a piece with `{m,n}` has n copies of
  its atom, with `{m}` or `{m,}` m copies, with `*`, `+` or `?` one copy, and never fewer than one (`a{1000}` has
  size 1000, `(ab){2,3}` size 6). The pattern is at most `limits.regexLength` code points.

  Matching is case-insensitive: the case form of a code point is its Unicode default lower-case mapping when that is
  one code point, else the code point itself; a code point matches a literal when their case forms are equal, and a
  set (`.`, a class, `\d`, `\w`, `\s`) when the set contains a code point of the same case form. The case form takes
  no locale tailoring: `ı` (U+0131) and `İ` (U+0130) match only themselves, `K` (U+212A) matches `k`, `ſ` (U+017F)
  does not match `s`.
- **FLT-OPR-006** The in-memory executors MUST match the subset with the semantics of FLT-OPR-005 in time linear in
  the length of the text for a given pattern (TS `compileRegex`, Python `compile_matcher`), never with a backtracking
  engine. The database executors MUST translate the subset into the native dialect (PostgreSQL ARE with `~*`, Python
  `re` with `IGNORECASE` for SQLite), never pass a pattern through unchanged, and write every negation as a negated
  class (never as an explicit complement, which case-insensitive matching widens); case-insensitivity follows the
  engine. TS `translateRegex` gives the same translation for `RegExp` with flags `iu`.

### 7.10 `FLT-PKG-` — packaging

- **FLT-PKG-001** The core (TS package root `@dynamicforms/filtering`; Python package `dynamicforms_filtering`
  without extras) MUST have no runtime dependency: parser, record model and validation, built-in kinds, locale
  conventions, catalogue, description, help and the in-memory executor.
- **FLT-PKG-002** Plugins MUST be separate exports / modules with their dependencies as optional peers / extras:

  | Plugin | npm export | Python module | Python extra | Depends on |
  | --- | --- | --- | --- | --- |
  | in-memory | `./memory` | `dynamicforms_filtering.memory` | — | — |
  | vue-grid fields | `./vue-grid` | — | — | `@dynamicforms/vue-grid`, `@dynamicforms/vuetify-inputs` (optional peers) |
  | search input | `./vuetify` | — | — | `vue`, `vuetify`, `@dynamicforms/vuetify-inputs`, `@dynamicforms/vuetify-modal-form-kit`, `@dynamicforms/translatable`, `vue-cached-icon` (optional peers) |
  | adorm | — | `dynamicforms_filtering.adorm` | `adorm` | `adorm` |
  | Django ORM | — | `dynamicforms_filtering.django` | `django` | `Django` |
  | fastapi-viewsets | `./fastapi-viewsets` | `dynamicforms_filtering.fastapi_viewsets` | `fastapi-viewsets` | Python: `dynamicforms-fastapi-viewsets`, `pydantic`; npm: — |
  | translator | — | `dynamicforms_filtering.i18n` | `i18n` | `vue-i18n-python` |
  | locale collation | — | (used by `memory`) | `icu` | `PyICU` |
  | vector runner | `./vectors` | `dynamicforms_filtering.vectors` | — | — |

- **FLT-PKG-003** The catalogue files and `locale-conventions.json` MUST exist once in the repository and be shipped
  by both packages (npm `./locales/<language>.json`, `./locale-conventions.json`; Python package data).
- **FLT-PKG-004** Both packages MUST carry the same version; every release publishes both.
- **FLT-PKG-005** The core MUST work without `Intl` support beyond ECMAScript 2022 `String.prototype.normalize`
  and, for zones, `Intl.DateTimeFormat` with `timeZone`; Python ≥ 3.11 with `zoneinfo`. Where the system has no
  zone database, the Python extra `tzdata` (the `tzdata` package) supplies every IANA zone.

### 7.11 `FLT-PLG-` — plugins that execute a record

- **FLT-PLG-001** Every executor MUST validate the record against the field list (FLT-ERR-003) and MUST refuse a
  condition it cannot translate with `unsupported_operator`, never skip it.
- **FLT-PLG-002** The in-memory executor MUST implement §7.7 exactly:
  TS `createMatcher(record, fields, {value?, collation?, now?, filtering?}) → (row) => boolean` and
  `filterRows(record, fields, rows, options?)`; Python `matcher(record, fields, *, value=None, collation="locale",
  filtering=None, now=None) -> Callable[[Any], bool]` and `filter_rows(record, fields, rows, **options) -> list`.
  `filterRows` with a `null` record returns every row. `now` (TS `Date` or epoch milliseconds, Python an aware
  `datetime`; a naive one raises `ValueError`) is the moment of FLT-MCH-018; the default is the time the predicate
  is created.
- **FLT-PLG-010** A database executor MUST take bindings by field name. A binding is a path string (the default is
  the field name) or an object with `condition(condition, context) -> Q`; a path binding takes the options
  `to_db` (callable converting a value for the column, e.g. an instant to a Unix timestamp), `source` (`"time"` or
  `"datetime"` for a `time` field) and `unit` (storage unit of a numeric `duration` column).
- **FLT-PLG-011** A binding MAY implement `prepare(conditions, context)` (async for adorm): the executor calls it once
  with every condition on its field before building any `Q`, so a binding can resolve values with its own queries.
- **FLT-PLG-012** Database executors MUST translate through a registry keyed by `(kind, op)`, extensible with
  `register(kind, op, translator)`. The built-in path translations are: `text` `contains` → `icontains`, `eq` →
  `iexact`, both on the column and the operand without diacritics (`UNACCENT` on PostgreSQL) unless the field has
  `foldDiacritics: false`, comparisons → `gt`/`gte`/`lt`/`lte`, `regex` → `iregex` with the pattern translated
  (FLT-OPR-006), `empty` → `isnull` or `exact ""`; `number` comparisons with `Decimal`; `date`/`datetime`/`time`
  periods as comparisons with `[s, e)` (FLT-MCH-011, instants in the record zone for `datetime`, the wall-clock time
  in the record zone for a `time` field with `source: "datetime"`; relative values resolved by FLT-MCH-018 at query
  build time); `duration` with `timedelta` or numbers in
  `unit`; `choice` `in` → `in`; `any` of nothing → `Q(pk__in=[])`; `all` of nothing → `Q()`.
- **FLT-PLG-013** Database executors MUST keep FLT-MCH-001, -003, -004 and -016: `not` holds for rows whose field is
  null, and every condition on a multi-valued path is evaluated on its own (one subquery or `Exists` per condition),
  never as several conditions on one related row. Case-insensitivity and text order follow the database
  (`icontains`, the column's collation), not FLT-MCH-005, -007 and -008; vectors marked `memoryOnly` (FLT-VEC-006)
  state where the result differs. Diacritic folding uses the rules of FLT-MCH-006 on the stored text, without NFC:
  PostgreSQL `UNACCENT` of the extension `unaccent` (the server's rules file; it equals the shipped table for the
  pinned release), and on SQLite a function of the Django executor that applies the shipped table. The Django
  executor raises `NotSupportedError` for diacritic folding on any other database.
- **FLT-PLG-014** The adorm executor: `async def filter_q(record, fields, bindings=None, *, model, filtering=None,
  registry=None, now=None) -> adorm.Q`. The Django executor: `def filter_q(record, fields, bindings=None, *, model,
  filtering=None, registry=None, now=None) -> django.db.models.Q`. Both share one translation core. `now` is as in
  FLT-PLG-002, its default the time `filter_q` is called; the `Q` holds the resolved bounds. `model` is the queried
  model (`queryset.model`) and is required, so FLT-PLG-013 holds for every call; `None` raises `TypeError`. A database
  error caused by a regex is re-raised as `FilteringError` `invalid_regex` by the context manager `regex_errors()`
  that each module exports. `regex` conditions run on PostgreSQL (both executors) and SQLite (Django executor); the
  Django executor raises `NotSupportedError` for a `regex` condition on any other database. SQLite evaluates the
  pattern with Python's backtracking `re`, so FLT-OPR-006's linear-time guarantee holds on PostgreSQL only; SQLite
  serves tests and single-user applications.
- **FLT-PLG-020** The fastapi-viewsets plugin (Python) MUST provide `filtering_params(fields, *, text=False)`: a
  pydantic model for a viewset's filter model with the query parameter `filter` (a record as JSON) and, with
  `text=True`, `q` (filter text), `locale` and `zone`. Validation errors MUST surface as `PydanticCustomError` of type
  `filtering.<code>` with the error's params, so the viewset answers 422 `validation_failed` with the code on the
  parameter. Every parameter has an OpenAPI description that names the fields, their kinds and operators.
- **FLT-PLG-021** The fastapi-viewsets plugin MUST provide `apply_filtering(query, records, fields, bindings=None, *,
  value=None, collation="locale", now=None)` for a viewset's `apply_filter` override: it applies the record through
  the backend of `records` (adorm query set, Django query set, or list via the in-memory executor) and calls
  `query.mark_applied("filter")`. `now` is as in FLT-PLG-002, its default the time `apply_filtering` is called, one
  moment for every record of the request. A `FilteringError` of an executor is a 422 field error on the parameter the
  record came from, except `collation_unavailable`, which propagates as a server error.
- **FLT-PLG-022** The TS export `./fastapi-viewsets` MUST provide `filterParams(result)`: the `filter` query
  parameter of a parse result or record (`{}` for no record).

### 7.12 `FLT-TXT-` — the text syntax and the parser

- **FLT-TXT-001** `parse(text, {fields, locale, zone})` (TS) / `parse(text, fields, *, locale, zone=None)` (Python)
  MUST implement §4. TS `zone` defaults to the runtime zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`);
  Python has no default.
- **FLT-TXT-002** Whitespace and digits are exactly the sets of §4.1. Positions MUST count code points.
- **FLT-TXT-003** Text without tokens (empty or whitespace only) MUST give the record with `where: null`.
- **FLT-TXT-004** An unclosed quote MUST give `unterminated_quote` at the opening quote.
- **FLT-TXT-005** An unquoted `!` as a token's first code point MUST negate the term; the rest of the token is the
  term. `!` with nothing after it, or followed by a term without alternatives, MUST give `empty_negation`. A second
  `!` is part of the term (`!!x` negates the plain operand `!x`).
- **FLT-TXT-006** The prefix is the text before the first unquoted `:` after position 0 of the term (after `!`). A
  colon at the term's start, and colons after the first, are part of the value (`:name`, `name:a:b`).
- **FLT-TXT-007** An unquoted prefix MUST match every field whose folded label or folded alias contains the folded
  prefix, where this fold is the diacritic fold (FLT-MCH-006); a prefix entirely in quotes MUST match
  only fields whose folded label or alias equals it. Fields with an empty label never match. A prefix that matches no
  field MUST be part of the value (`12:30`, `foo:` are plain operands), and the term is a term without a prefix.
- **FLT-TXT-008** A prefix that matched a field followed by a value without alternatives (`name:`, `name:;;`,
  `name:""`) MUST give `empty_value` at the colon.
- **FLT-TXT-009** The value MUST be split at unquoted `;`; empty alternatives are dropped. A term without
  alternatives (`""`, `;;`) is dropped without an error.
- **FLT-TXT-010** An alternative of three or more code points whose first and last code points are unquoted `/` MUST
  be a regex with the code points between them as the pattern (quoted code points included literally in the pattern);
  a pattern outside FLT-OPR-005 gives `invalid_regex` at the opening slash. Otherwise slashes are plain text (`/`,
  `//`, `/abc`, `/abc/def`).
- **FLT-TXT-011** An alternative starting with unquoted `>=`, `<=`, `>`, `<` (longest first) MUST be a comparison with
  the rest as the operand; no rest gives `missing_operand` at the operator. An operator later in the alternative
  is text (`a>5`).
- **FLT-TXT-012** An alternative that is exactly an unquoted `=` followed by an empty quoted run of any quote pair
  of §4.1 (`=""`, `=“”`) MUST be `empty`.
- **FLT-TXT-013** An alternative starting with unquoted `=` MUST be an equality with the rest as the operand; no rest
  gives `missing_operand` at the `=`.
- **FLT-TXT-014** An alternative with an unquoted `..` (the first such pair) MUST be a range; with neither end it
  gives `empty_range` at the first dot.
- **FLT-TXT-015** Every other alternative is plain.
- **FLT-TXT-020** Each term MUST resolve as §4.3: an `any` with the `term` annotation, wrapped in `not` when negated.
  A term whose alternatives no field resolves gives `{"any": []}` (it matches no row).
- **FLT-TXT-021** For a term with a prefix, an alternative that no matched field resolves MUST give an error at the
  alternative's position: `unsupported_operator` when no matched field's kind lists its syntax operator, else
  `invalid_value`. `field` is the first matched field's label. Terms without a prefix report neither.
- **FLT-TXT-022** The parser MUST write `version`, `locale`, `zone` (when given) and `where` (§2); with a condition
  whose kind needs a zone and no zone, it gives `zone_required` at the term's position.
- **FLT-TXT-023** The parser MUST be total over every string: any input yields a record or one of the errors of
  FLT-ERR-004.
- **FLT-TXT-024** Limits, with the defaults of §8, configurable per `Filtering` instance: text length (`too_long`),
  number of conditions and nesting depth of a record (`too_complex`), regex length (`invalid_regex`).

### 7.13 `FLT-VEC-` — test vectors

- **FLT-VEC-001** `tests/vectors/` MUST contain only JSON (UTF-8, no comments) read verbatim by the TS suite and the Python
  suite; nothing in it is generated at test time. `tests/vectors/README.md` is the normative schema of the files.
- **FLT-VEC-002** `tests/vectors/fields.json` MUST hold named field lists (`{"<name>": [FieldDefinition…]}`); other files
  refer to them by name or carry a field list inline.
- **FLT-VEC-003** `tests/vectors/operands/<kind>.json`: cases `{name, kind, locale, options?, text, value}` with `value`
  `null` where the kind declines. `tests/vectors/format/<kind>.json`: cases `{name, kind, locale, value, text}` asserting
  `format(value) == text` and `parse(text) == value`.
- **FLT-VEC-004** `tests/vectors/parse/*.json`: cases `{name, text, locale, zone?, fields, record}` or
  `{…, error: {code, position, params}}`; `record` compares structurally (FLT-FMT-008).
- **FLT-VEC-005** `tests/vectors/validate/*.json`: cases `{name, fields, record, error}` (`error` `null` for a valid
  record).
- **FLT-VEC-006** `tests/vectors/match/*.json`: cases `{name, fields, record | (text, locale, zone?), rows, expect,
  collation?, memoryOnly?, now?}`; `rows` are JSON values (dates as strings), `expect` the indices of the matching
  rows, `now` the executor's `now` as an ISO 8601 instant in UTC (`2026-10-21T08:00:00Z`). The database plugin suites
  MUST run every case without `memoryOnly` against PostgreSQL.
- **FLT-VEC-007** `tests/vectors/describe/*.json`: cases `{name, fields, locale, record | text, expect}` with the shipped
  catalogue; `tests/vectors/errors/*.json`: cases `{name, locale, error, expect}` for `errorText`.
- **FLT-VEC-008** Both packages MUST export a runner (`./vectors`, `dynamicforms_filtering.vectors`) that runs a
  vectors directory against a `Filtering` instance, for an application's extension kinds, with an option `now` for
  the match cases without one.
- **FLT-VEC-009** Each `name` MUST be unique within its file. A case MUST NOT contain a JSON float except in `rows`
  in the `value` of a `number` or `duration` condition and in `n` of a relative value `{"relative": n}`.
- **FLT-VEC-010** The vectors MUST cover at least: decimal comma and point (`sl`, `de`, `en`); the date orders `DMY`
  (`sl`, `en-GB`), `MDY` (`en`), `YMD` (`ja`) with every date form and every separator; non-existent dates, leap years,
  week 53 and week 1 across a year boundary; every duration form, decimal durations, negative durations and the `unit`
  option; every time form, `am`/`pm`, second precision; time periods at 23:59; `datetime` periods across a DST change in
  `Europe/Ljubljana` and a midnight DST gap (`America/Santiago`); every syntax operator and error code with its
  position; quoting inside prefixes, regexes and operands; code points outside the BMP in positions; the `tr` fold;
  `null`, missing, list and wrong-type row values; `not` over null and list values; `empty`; multi-kind fields; `choice`
  label matching; extension kind and operator registration; relative values of `date`, `datetime` and `time` with every
  duration form, their resolution in the record zone, across a DST change and at the clamped ends.

---

## 8. Limits and configuration

| Setting | TS name | Python name | Default | Unit |
| --- | --- | --- | --- | --- |
| maximum text length | `limits.textLength` | `limits.text_length` | 1000 | code points |
| maximum conditions in a record | `limits.conditions` | `limits.conditions` | 500 | conditions |
| maximum nesting depth | `limits.depth` | `limits.depth` | 16 | group levels |
| maximum regex length | `limits.regexLength` | `limits.regex_length` | 200 | code points |
| collation of the in-memory executor | `collation` | `collation` | `"locale"` | `"locale"`, `"fold"` |
| parse zone | `zone` | `zone` | TS: runtime zone; Python: none | IANA name |
| moment of relative values | `now` | `now` | the time the predicate or `Q` is built | TS `Date` or epoch ms; Python aware `datetime` |

---

## 9. Public API summary

TS (`@dynamicforms/filtering`):

```ts
createFiltering(options?: { kinds?; operators?; locales?; limits? }): Filtering;
parse(text: string, options: { fields: readonly FieldDefinition[]; locale: string; zone?: string }): ParseResult;
validate(record: unknown, fields: readonly FieldDefinition[]): FilteringErrorObject | null;
describe(record: FilterRecord, fields: readonly FieldDefinition[], t: Translate): string;
errorText(error: FilteringErrorObject, t: Translate): string;
help(fields: readonly FieldDefinition[], t: Translate): HelpSection[];
helpHtml(fields: readonly FieldDefinition[], t: Translate): string;
format(kind: string, value: unknown, locale: string): string;
conventions(locale: string): LocaleConventions;
ERROR_NAMESPACE; builtInKinds; scalarKind; periodKind; FilteringError;
type ParseResult = { record: FilterRecord; error: null } | { record: null; error: FilteringErrorObject };
type Translate = (key: string, params?: Record<string, unknown>) => string;
```

Python (`dynamicforms_filtering`): the same functions in snake_case (`parse(text, fields, *, locale, zone=None)`,
`validate`, `describe`, `error_text`, `help`, `help_html`, `format`, `conventions`, `Filtering`, `FieldDefinition`,
`FilteringError`, `ErrorObject` (the error object as a `TypedDict`), `ParseResult`, `ERROR_NAMESPACE`,
`BUILT_IN_KINDS`, `scalar_kind`, `period_kind`). Records are plain JSON values (`dict`, `list`, `str`, `int`) in
Python and plain objects in TS; typed views (TS types, Python `TypedDict`s) describe them without wrapping.
