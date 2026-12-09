# Changelog

All notable changes to `dynamicforms-filtering` (PyPI) and `@dynamicforms/filtering` (npm) will be documented in this
file. One version number covers both packages.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.0.1] - 2026-12-09

### Added

- Record format version 1: a filter as JSON (`version`, `locale`, `zone`, `where`) with conditions and `all`, `any`,
  `not` groups, validation against a field list, and a canonical serialisation that is byte-identical in TypeScript
  and Python.
- Text parser: words, quoted phrases (also typographic quotes), field prefixes by label or alias, alternatives with
  `;`, comparisons, `=`, ranges, `!` negation, `=""` for empty values and regular expressions of a portable subset;
  errors with their position, and limits on text length, conditions, nesting depth and regex length.
- Operand kinds `text`, `number`, `date`, `datetime`, `time`, `duration` and `choice`, with locale-dependent number and
  date forms from a table generated from CLDR, and period semantics for dates, date-times in a time zone and times of
  day.
- Descriptions of records, error texts and help for a field list (also as HTML), from a vue-i18n message catalogue in
  English and Slovenian; a Python translator on vue-i18n-python (extra `i18n`).
- Extension through a `Filtering` instance: own operand kinds (`scalarKind` / `scalar_kind`, `periodKind` /
  `period_kind`), own syntax operators, locale conventions and limits.
- In-memory executor in TypeScript (`@dynamicforms/filtering/memory`) and Python (`dynamicforms_filtering.memory`),
  with the `fold` and `locale` collations (`locale` in Python with the extra `icu`).
- Django ORM and adorm executors (extras `django`, `adorm`): records as `Q` objects through path bindings, binding
  objects with `prepare`, and a registry of translators by kind and operator.
- fastapi-viewsets plugin (extra `fastapi-viewsets`): `filter`, `q`, `locale` and `zone` query parameters with OpenAPI
  descriptions and 422 field errors, and `apply_filtering` for adorm and Django query sets and in-memory lists.
- vue-grid plugin (`@dynamicforms/filtering/vue-grid`): field lists labelled by vue-grid columns.
- Shared test vectors and a runner for them in both packages (`@dynamicforms/filtering/vectors`,
  `dynamicforms_filtering.vectors`).
- Documentation site.
