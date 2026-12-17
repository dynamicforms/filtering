# Changelog

All notable changes to `dynamicforms-filtering` (PyPI) and `@dynamicforms/filtering` (npm) will be documented in this
file. One version number covers both packages.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.0.3] - 2026-12-16

### Added

- fastapi-viewsets plugin: the schema of the `filter` parameter carries the fields as the OpenAPI extension
  `x-filtering-fields` (`name`, `kind`, `search`, `options`, and the codes of a `choice` field as `choices`; no labels,
  aliases or choice labels), also available as `schema_fields(fields)`. `filtering_params` raises `ValueError` for an
  option that is not a JSON value.
- `@dynamicforms/filtering/fastapi-viewsets`: `fieldsFromSchema(schema, { label, choiceLabel, aliases })` builds the
  client's field definitions from that extension, with the labels, choice labels and aliases the client supplies;
  `filterParamOf(document)` finds the `filter` parameter in a viewset's `/schema` or in `openapi.json`.

## [0.0.2] - 2026-12-10

### Changed

- Descriptions write a duration with a space between each number and its unit (`Walk ≥ 5 min`, `1 h 30 min from
  now`) and zero in the field's `unit` (`Bus > 0 min`), without one in seconds (`0 s`). `format` keeps the filter text
  form (`1h30min`).
- After the column name of a `duration`, `date`, `datetime` or `time` field, spaces may separate a number from its
  unit and a unit from the next number of a unit sequence, and the term spans them: `walk:<5 min` is one term
  (`walk:<5min`) instead of `walk:<5` and the word `min`, and `walk:<5 min 70 s` is an error. The help items
  `filtering.help.kinds.duration.items.units`, `filtering.help.kinds.date.items.relative` and
  `filtering.help.kinds.time.fieldRelative.*` mention the spaced form.
- `DfFilterInput`: the message row under the field is no longer a live region; it stays the input's accessible
  description, so a screen reader does not read the description after every pause in typing.

### Added

- fastapi-viewsets plugin: `filtering_errors(query)`, a context manager that turns a `FilteringError` raised while the
  filtered query runs (`regex_errors()` around `get_list` or `get_lookup`) into the 422 response of `apply_filtering`
  at the parameter the error belongs to.
- `DfFilterInput` announces an applied text once, after Enter, through a polite status region: the description of
  the applied record or the error text.
- `DfFilterInput`: the search icon is a button, named by the new catalogue key `filtering.input.search`, that applies
  the text as Enter does; it sits before the help button, after the input in the tab order.

## [0.0.1] - 2026-12-09

### Added

- Record format version 1: a filter as JSON (`version`, `locale`, `zone`, `where`) with conditions and `all`, `any`,
  `not` groups, validation against a field list, and a canonical serialisation that is byte-identical in TypeScript
  and Python. `number` values are written as decimal strings and read as a string or a JSON number (`"12.5"`,
  `12.5`).
- Text parser: words, quoted phrases (also typographic quotes), field prefixes by label or alias, alternatives with
  `;`, comparisons, `=`, ranges, `!` negation, `=""` for empty values and regular expressions of a portable subset;
  errors with their position, and limits on text length, conditions, nesting depth and regex length.
- Operand kinds `text`, `number`, `date`, `datetime`, `time`, `duration` and `choice`, with locale-dependent number and
  date forms from a table generated from CLDR, and period semantics for dates, date-times in a time zone and times of
  day.
- Signed durations: `-` makes a duration negative (`delay:<-2min`, `delay:-5min..5min`, `-1h30min`, a bare `-5` in the
  field's unit); the value is signed seconds, formatted and described with its sign.
- Relative operands of dates, date-times and times of day (`departure:<+30min`, `date:>-7d`): the record stores the
  offset (`{"relative": seconds}`), every executor resolves it with its `now` option, described as “30min from now” /
  “7d ago”. A relative date moves the record zone's wall clock, so `-1d` is yesterday also across a DST change.
- Descriptions of records, error texts and help for a field list (also as HTML), from a vue-i18n message catalogue in
  English and Slovenian; a Python translator on vue-i18n-python (extra `i18n`).
- `@dynamicforms/filtering/translatable`: `translateStrings(t, namespace?)` and `translate`, the catalogue through
  `@dynamicforms/translatable` with the shipped English messages as fallback.
- `@dynamicforms/filtering/vuetify`: `DfFilterInput`, a Vuetify 4 search input that parses filter text against a
  field list, shows the description or the parse error, emits the record and opens the help in a dialog.
- Extension through a `Filtering` instance: own operand kinds (`scalarKind` / `scalar_kind`, `periodKind` /
  `period_kind`), own syntax operators, locale conventions and limits.
- In-memory executor in TypeScript (`@dynamicforms/filtering/memory`) and Python (`dynamicforms_filtering.memory`),
  with the `locale` collation by default (in Python with the extra `icu`) and the `fold` collation; `contains` and
  `eq` ignore diacritics by default, unless a field sets `foldDiacritics: false`. Diacritics fold by the default
  rules of PostgreSQL `unaccent` (`đ` → `d`, `ß` → `ss`), shipped as a table, in every executor.
- Django ORM and adorm executors (extras `django`, `adorm`): records as `Q` objects through path bindings, binding
  objects with `prepare`, and a registry of translators by kind and operator; diacritics folded by default, on
  PostgreSQL with `unaccent`, on SQLite (Django) with a function over the shipped table.
- fastapi-viewsets plugin (extra `fastapi-viewsets`): `filter`, `q`, `locale` and `zone` query parameters with OpenAPI
  descriptions and 422 field errors, and `apply_filtering` for adorm and Django query sets and in-memory lists, with
  an injectable `now`.
- vue-grid plugin (`@dynamicforms/filtering/vue-grid`): field lists labelled by vue-grid columns.
- Shared test vectors and a runner for them in both packages (`@dynamicforms/filtering/vectors`,
  `dynamicforms_filtering.vectors`).
- Documentation site.
