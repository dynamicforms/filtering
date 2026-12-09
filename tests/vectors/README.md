# Test vectors

The files in this directory are the shared acceptance tests of `@dynamicforms/filtering` and `dynamicforms-filtering`
(FLT-VEC-001). Both test suites read them verbatim; nothing here is generated at test time. This file is the
normative schema of the files.

## Files

| Path | Cases | Rule |
| --- | --- | --- |
| `fields.json` | named field lists | FLT-VEC-002 |
| `operands/<kind>.json` | one operand read by one kind | FLT-VEC-003 |
| `format/<kind>.json` | `format` of a canonical value and its round trip | FLT-VEC-003, FLT-DSC-006 |
| `parse/*.json` | `parse` of a filter text | FLT-VEC-004 |
| `validate/*.json` | `validate` of a record | FLT-VEC-005 |
| `match/*.json` | the rows a record selects | FLT-VEC-006 |
| `describe/*.json` | `describe` with the shipped catalogue | FLT-VEC-007 |
| `errors/*.json` | `errorText` with the shipped catalogue | FLT-VEC-007 |

Every file is UTF-8 JSON without comments. `fields.json` is an object `{"<name>": [FieldDefinition, …]}` with field
definitions in the JSON form of SPEC §3 (`aliases`, `search` and `options` are present only when they differ from the
default). Every other file is an object `{"cases": [case, …]}`. Each case has a `name`, unique within its file
(FLT-VEC-009). No value in a case is a JSON number with a fraction or an exponent, except inside `rows`, as the
`value` of a `number` or `duration` condition and as `n` of a relative value `{"relative": n}`.

Common keys:

- `fields`: the name of a list in `fields.json`, or a field list inline.
- `locale`: a BCP 47 tag; `zone`: an IANA zone name.
- `error`: an error object of FLT-ERR-001 (`code` with the `filtering.` namespace, `params`, and `position` for
  errors in filter text or `path` for errors in a record; `unknown_zone` of parse has neither, the zone being an
  option of parse). Errors compare structurally; `params` is `{}` for an
  error without parameters.
- `record`: a record of SPEC §2, compared structurally (FLT-FMT-008), `term` annotations included.

## Case shapes

### `operands/<kind>.json`

`{name, kind, locale, options?, text, value}`. `text` is one operand, without syntax and quotes. `value` is the
canonical value the kind reads from the whole of `text` as a plain alternative of a field with `options` (the field
options of SPEC §3), or `null` where the kind declines. For `choice` it is the codes of the `in` condition.

### `format/<kind>.json`

`{name, kind, locale, value, text}`: `format(kind, value, locale)` returns `text`, and `text` read as an operand of the
kind in `locale` gives `value`.

### `parse/*.json`

`{name, text, locale, zone?, fields, record}` or `{name, text, locale, zone?, fields, error}`. Without `zone` the text
is parsed with no zone: an implementation whose `parse` defaults the zone (TS) is called with the zone explicitly
absent, so that `zone_required` can occur and the record has no `zone`. The limits are the defaults of SPEC §8.

Positions and params the error table of FLT-ERR-004 leaves open:

- `too_long`: position `limits.textLength`, the first code point past the limit.
- `too_complex`: the position of the term whose conditions take the record past `limits.conditions`.
- `unsupported_operator`: `operator` is the name of the syntax operator (`regex`, `gt`, …).
- `invalid_value`: `value` is the operand text, quotes removed.

### `validate/*.json`

`{name, fields, record, error}`; `error` is `null` for a valid record. `record` may be any JSON value. `path` is a
JSON Pointer:

- `invalid_record`: `""` when the root is not an object or a root key is missing or unknown; `/version`, `/locale`,
  `/zone` or `/where` when that member has the wrong type or form; inside `where`, the first node in pre-order whose
  own keys or key types are wrong (a group is checked before its children).
- `unsupported_version`: `/version`, `params.version` the value found, before any other check.
- `unknown_field`, `unsupported_kind`, `unsupported_operator`, `invalid_value`, `invalid_regex`: the member of the
  condition (`…/field`, `…/kind`, `…/op`, `…/value`), checked in this order.
- `zone_required`: in the first condition that needs a zone, its `kind` when the kind needs one, else its `value` (a
  `date` condition with a relative value); `unknown_zone`: `/zone`.
- `too_complex`: the first group deeper than `limits.depth` (the root group is level 1), or the first condition past
  `limits.conditions`.

### `match/*.json`

`{name, fields, record, rows, expect, collation?, memoryOnly?, now?}` or `{name, fields, text, locale, zone?, rows,
expect, collation?, memoryOnly?, now?}`. A case with `text` matches the record `parse` returns for it (the parse
succeeds). `rows` are objects read by field name; a missing key is a missing value. Date and time row values are
strings. `expect` lists the indices of the selected rows in ascending order. `collation` is `"locale"` (the default) or
`"fold"`; a suite on a platform without the locale collation (Python without PyICU) skips the cases whose executor
raises `collation_unavailable`. `now` is the moment relative values (`{"relative": n}`, SPEC §2.3) count from, an
instant `YYYY-MM-DDTHH:MM:SS[.fff]Z`, passed to the executor as its `now`; a case with a relative value has it. Database
plugin suites run every case without `memoryOnly: true` (FLT-VEC-006).

### `describe/*.json`

`{name, fields, locale, record, expect}` or `{name, fields, locale, text, expect}`: `describe(record, fields, t)` with
`t` over the shipped catalogue in `locale` returns `expect`. A case with `text` describes the record `parse` returns
for `text` in `locale` with no zone.

### `errors/*.json`

`{name, locale, error, expect}`: `errorText(error, t)` with `t` over the shipped catalogue in `locale` returns
`expect`.

## Typographic quotes

The parse vectors read these pairs as quotes, in addition to `"` … `"`: `„` … `“`, `“` … `”`, `»` … `«` and
`«` … `»`. A quoted run is closed only by the closing character of the pair that opened it.
