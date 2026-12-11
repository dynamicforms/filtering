# @dynamicforms/filtering — normative specification

This document specifies the contract between the two implementations of **filtering**, `@dynamicforms/filtering` (npm,
TypeScript) and `dynamicforms-filtering` (PyPI, Python, import name `dynamicforms_filtering`): the JSON record format,
the meaning of the operand kinds and operators, the matching semantics, the validation errors, the limits, the
catalogue keys both implementations read, and the test vectors in `tests/vectors/` that check both against it.

The text syntax and the parser, descriptions and help, the extension and plugin APIs and the packaging are documented
on the documentation site: [Search syntax](docs/guide/syntax.md), [Descriptions and
translations](docs/guide/translations.md), [Fields and operand kinds](docs/guide/fields.md),
[Extending](docs/guide/extending.md), the executor pages under [docs/plugins/](docs/plugins/) and the
[README](README.md).

Requirement levels are RFC 2119: **MUST**, **MUST NOT**, **SHOULD**, **MAY**. Every rule carries a stable id of the
form `FLT-<GROUP>-NNN` and is cross-referenced by id only. Sections 2–4 define the forms the rules refer to; §5 lists
the rules by group, groups in alphabetical order.

| Group | Subject |
| --- | --- |
| `DSC` | the catalogue |
| `ERR` | errors |
| `FMT` | the record format |
| `MCH` | matching semantics |
| `OPD` | built-in operand kinds |
| `OPR` | operators |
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
| **field definition** | What validation and the executors know about one field: name, label, aliases, operand kinds, options (§3). |
| **operand kind** | A type of value with its canonical JSON value, operators and matching rules (`text`, `number`, `date`, `datetime`, `time`, `duration`, `choice`, or an extension). |
| **canonical value** | The JSON value a condition carries for its kind; one value has exactly one canonical form. |
| **period** | A canonical value that denotes a half-open interval `[start, end)`: a date pattern (`2026-08`) or a time of day (`09:00`). |
| **filter text** | The text a user types ([Search syntax](docs/guide/syntax.md)). |
| **term** | One word of filter text, parsed: optional negation, optional field prefix, one or more alternatives. Spaces separate words, except after the prefix of a `duration`, `date`, `datetime` or `time` field: there spaces may separate a number from its unit and a unit from the next number of a unit sequence, and the term spans them (`walk:<1 h 30 min`, [Search syntax](docs/guide/syntax.md#values)). |
| **alternative** | One operand of a term with its syntax operator. |
| **syntax operator** | The operator an alternative is written with: `plain`, `eq`, `gt`, `gte`, `lt`, `lte`, `range`, `regex`, `empty`, or an extension's. |
| **record operator** | The `op` of a condition: `contains`, `eq`, `gt`, `gte`, `lt`, `lte`, `regex`, `in`, `empty`, or an extension's. |
| **row** | One item an in-memory executor tests: an object, mapping or other value the field accessor reads (FLT-MCH-002). |
| **row value** | The value the field accessor returns for one field of one row. |
| **executor** | A plugin that turns a record into something that selects rows: a predicate, an adorm `Q`, a Django `Q`. |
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

`term` is the annotation of a group parsed from one term: `text` (the token as typed, quotes included; for a term that
spans spaces, the text from its first to its last character, spaces included: `walk:<1 h 30 min`), `position` (of the
token's first character), `fields` (field names of the term's prefix, `null` for a term without a prefix), and `negated`
(`true` when the term starts with `!`; absent otherwise). Executors ignore `term`; descriptions use it
([Descriptions](docs/guide/translations.md#descriptions)).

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

A field definition in JSON (test vectors, field lists sent between client and server) is an object with these keys.
Option keys are camelCase in every language, because they are data, not identifiers.

| Key | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | string | yes | The record's `field`; unique within a field list. |
| `label` | string | yes | The text the user sees, in the language of the locale the field list belongs to. |
| `aliases` | array of strings | no | Further names of the field (`walk`, `hoja`). |
| `kind` | string or array of strings | yes | Operand kinds, in order of preference. |
| `search` | boolean | no | Free-text terms search this field; default `true`. |
| `options` | object | no | Kind options (below). |

Built-in options:

| Option | Kinds | Meaning |
| --- | --- | --- |
| `choices` | `choice` | Array of `{"value": string, "label": string}`; required. Labels in the language of the field list. |
| `unit` | `duration` | Unit (`d`, `h`, `min`, `s`) of a bare number typed for this field (`walk:<30` = 30 min with `"unit": "min"`). Without it a bare number is not a duration. |
| `valueUnit` | `duration` | Unit of numeric row values; default `s`. |
| `foldDiacritics` | `text`, `choice` | `contains` and `eq` (and choice labels) ignore diacritics by the diacritic fold (FLT-MCH-006). Default `true`; `false` keeps diacritics significant. |

---

## 4. Built-in operand kinds

Each kind lists the record operators it accepts in a condition, its canonical value (§2.3) and the row values it
reads. The text forms that produce these values are in [Search syntax](docs/guide/syntax.md#values).

### 4.1 `text`

Record operators: `contains`, `eq`, `gt`, `gte`, `lt`, `lte`, `regex`, `empty`. Canonical value: a string; for
`regex`, the pattern source. Row values: strings.

### 4.2 `number`

Record operators: `eq`, `gt`, `gte`, `lt`, `lte`, `empty`. Canonical value: FLT-OPD-004. Row values: TS `number`
(finite); Python `int`, `float` (finite), `decimal.Decimal`; booleans are not numbers.

### 4.3 `date` and `datetime`

Record operators: `eq`, `gt`, `gte`, `lt`, `lte`, `empty`. Canonical values, shared by both kinds: a date period or a
relative value (§2.3).

| Period | Canonical | Denotes |
| --- | --- | --- |
| year | `YYYY` (`2026`) | the year |
| quarter | `YYYY-Qn` (`2026-Q1`), n 1–4 | three months |
| ISO week | `YYYY-Wnn` (`2026-W32`), nn 01–53 | Monday to Monday, ISO 8601 week-year |
| month | `YYYY-MM` (`2026-08`) | the month |
| day | `YYYY-MM-DD` (`2026-10-21`) | the day |

Period semantics: FLT-MCH-011; relative values: FLT-MCH-018. The two kinds differ in their row values.

Row values of `date`: `YYYY-MM-DD` strings; Python `datetime.date` (not `datetime.datetime`). Row values of
`datetime`: ISO 8601 date-time strings `YYYY-MM-DDTHH:MM[:SS[.f…]][Z|±HH:MM|±HHMM]`, `YYYY-MM-DD` strings
(midnight), TS `Date`, Python `datetime.datetime` and `datetime.date` (midnight). A date-time without an offset is a
wall-clock time in the record zone (FLT-MCH-012).

### 4.4 `time`

Time of day. Record operators: `eq`, `gt`, `gte`, `lt`, `lte`, `empty`. Canonical value: `HH:MM` or `HH:MM:SS` with
two-digit fields (HH 00–23, MM and SS 00–59), or a relative value (§2.3). Period: the minute or the second the value
names (`09:00` = `[09:00:00, 09:01:00)`).

Row values: `HH:MM[:SS[.f…]]` strings, Python `datetime.time`, and every row value of `datetime`, read as its
wall-clock time in the record zone.

### 4.5 `duration`

Record operators: `eq`, `gt`, `gte`, `lt`, `lte`, `empty`. Canonical value: integer seconds (FLT-OPD-006). Row values:
numbers in the field's `valueUnit` (default `s`), ISO 8601 durations `P[nD][T[nH][nM][n[.f]S]]`, Python
`datetime.timedelta`; numbers and `timedelta` values may be negative.

### 4.6 `choice`

A field with a fixed set of codes, shown to the user by label (`options.choices`). Record operators: `in`, `empty`.
Canonical value of `in`: an array of codes of `choices`. Row values: strings (codes); TS integers and Python `int` are
read as their decimal string.

---

## 5. The rules

### 5.1 `FLT-DSC-` — the catalogue

- **FLT-DSC-007** `errorText(error, t)` MUST return `t("filtering.errors.<code>", params)` where `<code>` is the error
  code without its namespace and `params` are the error's params plus `column`, the position counted from 1, for an
  error with a position.
- **FLT-DSC-008** The catalogue MUST be one vue-i18n JSON file per language under `locales/` with every message under
  the top-level key `filtering`: `filtering.errors.<code>` for every ERR code, `filtering.describe.*` for
  descriptions, `filtering.help.*` for help and `filtering.input.*` for the search input; the keys each of them reads
  are listed in [Descriptions and translations](docs/guide/translations.md) and
  [Search input (Vuetify)](docs/plugins/vuetify.md#strings). The library ships `en` and `sl`. Every message MUST
  compile without warnings in vue-i18n and in vue-i18n-python.

### 5.2 `FLT-ERR-` — errors

- **FLT-ERR-001** An error MUST be an object `{code, position?, path?, params}`: `code` is `filtering.<code>` with
  `<code>` in snake_case; `position` is present for errors in filter text; `path` is a JSON Pointer into the record
  for errors in a record; `params` is a JSON object whose keys are camelCase. Both implementations MUST export
  `ERROR_NAMESPACE = "filtering"`.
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
  | `too_long` | parse | `limit` | The text is longer than the limit (§6). |
  | `too_complex` | parse, validate | `limit` | The record has more conditions or a deeper nesting than the limits. |
  | `collation_unavailable` | executor construction, matching | `collation` | The locale collation is needed where it is not available (FLT-MCH-008). |

- **FLT-ERR-005** Every code of FLT-ERR-004 and of every extension MUST have a message in every shipped catalogue
  language. Extension codes use the extension's own namespace (`app.<code>`) and their messages are the
  application's.

### 5.3 `FLT-FMT-` — the record format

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
  tag is valid (its locale conventions: [Extending](docs/guide/extending.md#locale-conventions)).

### 5.4 `FLT-MCH-` — matching semantics

These rules define the result of a record for a row; the in-memory executors implement them exactly, the database
executors with the differences listed in
[Databases](docs/plugins/database.md#differences-from-the-in-memory-executor).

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
  equal; `regex` when the pattern finds a match anywhere in the NFC row value, case-insensitively (FLT-OPR-005).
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
- **FLT-MCH-018** A relative value (§2.3) MUST be resolved by the executor with its `now` (§6), an instant in epoch
  milliseconds, once per predicate or `Q`. The instant `t` is `now + n × 1000` clamped to [0001-01-01T00:00:00.000Z,
  9999-12-31T23:59:59.999Z]. The period of the value, compared by FLT-MCH-011: `datetime` `[t, t + 1 ms)`, with `s` = −∞
  when `t` is the first instant and `e` = +∞ when `t` is the last; `date` the day of `u`, the wall-clock time of `now`
  in the record zone plus `n × 1000` ms counted on the wall clock (a day is always 86 400 s, so `-1d` is the previous
  calendar day and `-7d` the same weekday a week back also across a DST change), `u` clamped to 0001-01-01T00:00 …
  9999-12-31T23:59:59.999; `time` `[w, w + 1 ms)` with `w` the time of day of `t`'s wall-clock time in the record zone,
  so a range of relative times does not cross midnight (FLT-MCH-014) and an offset counts elapsed time across a DST
  change (`+1h` at 02:30 before the change to winter time is 02:30).

### 5.5 `FLT-OPD-` — built-in operand kinds

- **FLT-OPD-001** The built-in kinds are exactly `text`, `number`, `date`, `datetime`, `time`, `duration` and
  `choice`, with the record operators, canonical values and row values of §4.
- **FLT-OPD-004** Canonical number: no leading zeros in the integer part (one `0` for zero), no trailing zeros in
  the fraction, no `.` without a fraction, `.` as separator, `-` only for a non-zero value (`007` → `7`, `-0,50` →
  `-0.5`, `-0` → `0`). Writers (parse and every other producer of records) MUST write a `number` value as a canonical
  decimal string. Readers (validation, executors, description) MUST also accept a finite JSON number (not a boolean)
  and treat it as the canonical decimal of its shortest round-trip form without exponent (`12.5` → `"12.5"`, `1e21` →
  `"1000000000000000000000"`); an integer beyond 2⁵³ − 1 is exact in Python and rounded to a double in TS.
- **FLT-OPD-005** Date periods MUST use the proleptic Gregorian calendar and years 0001–9999. Week `YYYY-Wnn` is week
  nn of ISO week-year YYYY (week 1 contains 4 January). Canonical forms zero-pad month, day and week to two digits.
- **FLT-OPD-006** `duration` values MUST be whole seconds (an integer of §2.3), negative or not, with a magnitude of
  at most 2⁵³ − 1.
- **FLT-OPD-007** `choice` codes are strings; an integer row value is compared as its decimal string.

### 5.6 `FLT-OPR-` — operators

- **FLT-OPR-001** The built-in syntax operators are `plain`, `eq` (`=x`), `gt` (`>x`), `gte` (`>=x`), `lt` (`<x`),
  `lte` (`<=x`), `range` (`a..b`), `regex` (`/re/`), `empty` (`=""`). The built-in record operators are `contains`,
  `eq`, `gt`, `gte`, `lt`, `lte`, `regex`, `in`, `empty`.
- **FLT-OPR-002** Each built-in kind accepts exactly the record operators of its §4 section.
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

  `\d` is `[0-9]`, `\w` is `[A-Za-z0-9_]`, `\s` the code points of the Unicode `White_Space` property, `\b` the boundary
  between a code point that matches `\w` and one that does not (or the start or end of the text); `.` is any code point
  except U+000A, U+000D, U+2028, U+2029. `\D`, `\W`, `\S`, `[^…]`, and `\D`, `\W`, `\S` inside a class, match exactly
  the code points the non-negated form does not match. `{m,n}` requires m ≤ n ≤ 1000. A quantified group whose content
  contains an unbounded quantifier (`*`, `+`, `{m,}`) under an unbounded quantifier (`(a+)+`, `(a*)*`) is refused. The
  *size* of a pattern, at most 1000, counts every atom other than a group once per copy: a piece with `{m,n}` has n
  copies of its atom, with `{m}` or `{m,}` m copies, with `*`, `+` or `?` one copy, and never fewer than one (`a{1000}`
  has size 1000, `(ab){2,3}` size 6). The pattern is at most `limits.regexLength` code points.

  Matching is case-insensitive: the case form of a code point is its Unicode default lower-case mapping when that is
  one code point, else the code point itself; a code point matches a literal when their case forms are equal, and a
  set (`.`, a class, `\d`, `\w`, `\s`) when the set contains a code point of the same case form. The case form takes
  no locale tailoring: `ı` (U+0131) and `İ` (U+0130) match only themselves, `K` (U+212A) matches `k`, `ſ` (U+017F)
  does not match `s`.

### 5.7 `FLT-VEC-` — test vectors

- **FLT-VEC-001** `tests/vectors/` MUST contain only JSON (UTF-8, no comments) read verbatim by the TS suite and the
  Python suite; nothing in it is generated at test time. `tests/vectors/README.md` is the normative schema of the files.
- **FLT-VEC-002** `tests/vectors/fields.json` MUST hold named field lists (`{"<name>": [FieldDefinition…]}`); other
  files refer to them by name or carry a field list inline.
- **FLT-VEC-003** `tests/vectors/operands/<kind>.json`: cases `{name, kind, locale, options?, text, value}` with `value`
  `null` where the kind declines. `tests/vectors/format/<kind>.json`: cases `{name, kind, locale, value, text}`
  asserting `format(value) == text` and `parse(text) == value`.
- **FLT-VEC-004** `tests/vectors/parse/*.json`: cases `{name, text, locale, zone?, fields, record}` or
  `{…, error: {code, position, params}}`; `record` compares structurally (FLT-FMT-008).
- **FLT-VEC-005** `tests/vectors/validate/*.json`: cases `{name, fields, record, error}` (`error` `null` for a valid
  record).
- **FLT-VEC-006** `tests/vectors/match/*.json`: cases `{name, fields, record | (text, locale, zone?), rows, expect,
  collation?, memoryOnly?, now?}`; `rows` are JSON values (dates as strings), `expect` the indices of the matching
  rows, `now` the executor's `now` as an ISO 8601 instant in UTC (`2026-10-21T08:00:00Z`). The database plugin suites
  MUST run every case without `memoryOnly` against PostgreSQL.
- **FLT-VEC-007** `tests/vectors/describe/*.json`: cases `{name, fields, locale, record | text, expect}` with the
  shipped catalogue; `tests/vectors/errors/*.json`: cases `{name, locale, error, expect}` for `errorText`.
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

## 6. Limits and configuration

The limits are configurable per `Filtering` instance ([Extending](docs/guide/extending.md#limits)).

| Setting | TS name | Python name | Default | Unit |
| --- | --- | --- | --- | --- |
| maximum text length | `limits.textLength` | `limits.text_length` | 1000 | code points |
| maximum conditions in a record | `limits.conditions` | `limits.conditions` | 500 | conditions |
| maximum nesting depth | `limits.depth` | `limits.depth` | 16 | group levels |
| maximum regex length | `limits.regexLength` | `limits.regex_length` | 200 | code points |
| collation of the in-memory executor | `collation` | `collation` | `"locale"` | `"locale"`, `"fold"` |
| moment of relative values | `now` | `now` | the time the predicate or `Q` is built | TS `Date` or epoch ms; Python aware `datetime` |
