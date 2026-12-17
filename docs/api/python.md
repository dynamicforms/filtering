# Python API

## `dynamicforms_filtering`

### Functions of the default instance

These functions use `DEFAULT`, the instance with the built-in kinds. A `Filtering` instance has the same methods.
`fields` is a sequence of `FieldDefinition` or of their JSON forms (mappings).

| Function | Returns |
| --- | --- |
| `parse(text, fields, *, locale, zone=None) -> ParseResult` | The record of a filter text, or its first error. Never raises for any text; raises `ValueError` for an invalid field list or a malformed `locale`. |
| `validate(record, fields) -> ErrorObject \| None` | The first error of a record in document order, or `None`. |
| `describe(record, fields, t) -> str` | The description of a record in the language of `t`. |
| `error_text(error, t) -> str` | The text of an error. |
| `help(fields, t) -> list[HelpSection]` | The help sections (`{"heading", "items"}`) for a field list. |
| `help_html(fields, t) -> str` | The help sections as HTML. |
| `format(kind, value, locale) -> str` | A canonical value as text in a locale. |
| `conventions(locale) -> LocaleConventions` | The conventions of a locale. |
| `dumps(record) -> str` | The byte form of a record: canonical key order, `ensure_ascii=False`, no whitespace. |
| `fold(text, locale) -> str` | Case folding of text conditions. |

`ParseResult` is a named tuple `(record, error)`; exactly one of them is not `None`. `t` is a callable
`t(key, params=None) -> str`.

### `Filtering`

`Filtering(kinds=(), operators=(), locales=None, limits=None)` holds all configuration. It raises `ValueError` for a
kind with an empty, reserved or repeated name, a kind without `resolve`, `validate`, `format` or `match`, a kind that
lists an unknown syntax operator, an invalid or repeated operator, or an invalid limit.

| Argument | Type |
| --- | --- |
| `kinds` | operand kinds, added after the built-in kinds |
| `operators` | `Operator(name, symbol)` or mappings `{"name", "symbol"}` |
| `locales` | `{tag: {"decimal", "dateOrder", "dateSeparator", "hour12"}}` (partial; snake_case keys also accepted) or `{tag: LocaleConventions}` |
| `limits` | `Limits(text_length=1000, conditions=500, depth=16, regex_length=200)` or a mapping of the snake_case or camelCase names |

| Member | Meaning |
| --- | --- |
| `parse`, `validate`, `describe`, `error_text`, `help`, `help_html`, `conventions` | As the functions above. |
| `format(kind, value, locale, *, zone=None, field=None) -> str` | `choice` writes the labels of `field`'s codes. |
| `kind(name) -> OperandKind` | A registered kind; `KeyError` for an unknown name. |
| `has_kind(name) -> bool`, `kind_names` | Registered kinds, built-in first. |
| `extension_kind_names` | Names of the extension kinds in registration order. |
| `operators` | `{name: symbol}` of the extension operators. |
| `limits` | The `Limits` in force. |
| `fields(fields) -> tuple[FieldDefinition, ...]` | The field list as definitions; `ValueError` for an invalid one. |
| `context(locale, zone=None) -> KindContext` | The context kinds receive. |
| `read(kind, text, locale, options=None, zone=None)` | The canonical value of one operand for a kind, or `None`. |
| `format_value(kind, value, context, field=None) -> str` | `format` with a given context. |

### Types

| Name | Meaning |
| --- | --- |
| `FieldDefinition(name, label, kind, aliases=(), search=True, options={})` | A field definition; `kinds`, `from_json(data)`, `to_json()`. |
| `FilterRecord`, `ConditionNode`, `TermAnnotation` | `TypedDict`s of a record. |
| `ErrorObject` | `TypedDict` `{code, position?, path?, params}`. |
| `FilteringError` | Raised by executors for an invalid record; `error` is the error object. |
| `ERROR_NAMESPACE` | `"filtering"`. |
| `LocaleConventions(decimal, date_order, date_separator, hour12)` | Conventions of a locale. |
| `HelpSection`, `Translate` | A help section; the type of `t`. |
| `Limits`, `Operator` | Configuration of `Filtering`. |

### Kinds

| Name | Meaning |
| --- | --- |
| `OperandKind` | The protocol of a kind: `name`, `syntax`, `operators`, `needs_zone`, `help`, `resolve`, `validate`, `format`, `match`, `describe`. |
| `BUILT_IN_KINDS` | The built-in kinds, in help order. |
| `scalar_kind(name, *, read, key, row, format=None, is_value=None, needs_zone=False, help=())` | A kind of ordered points. |
| `period_kind(name, *, read, bounds, row, format=None, is_value=None, needs_zone=False, help=())` | A kind of half-open periods. |
| `BaseKind`, `ScalarKind`, `PeriodKind` | Base classes of the built-in kinds; a subclass implements `read`, `is_value`, `format` and `key` / `row` or `bounds` / `row`, and may set `help_section`. |
| `Alternative(operator, operands, text, position)` | One alternative of a term. |
| `KindContext(locale, conventions, zone, filtering)` | `zone_info` is the record zone as `ZoneInfo`. |
| `MatchContext` | A `KindContext` with `collation`, `field` and `now` (epoch milliseconds; `None` is the current time). |
| `Collation` | Protocol `{name, compare(a, b)}`. |

`dynamicforms_filtering.kinds` also exports `condition(field, kind, op, value=...)` (a condition in record key order),
`FoldCollation` and the built-in kind classes `TextKind`, `NumberKind`, `DateKind`, `DatetimeKind`, `TimeKind`,
`DurationKind`, `ChoiceKind`. `dynamicforms_filtering.kinds.duration.read_duration(text, decimal, unit=None)` and
`format_duration(seconds)` read and write durations in signed seconds, `whole_seconds(value)` reads a `duration` value
(`-60.0` → `-60`); `dynamicforms_filtering.kinds.relative` reads, writes and checks relative values
(`read_relative(text, decimal)`, `format_relative(value)`, `is_relative(value)`, `relative_seconds(value)`);
`dynamicforms_filtering.periods` reads and writes dates and times (`read_date`, `format_date`, `date_bounds`,
`read_time`, `format_time`, `time_bounds`) and row values (`row_date`, `row_instant`, `row_time_of_day`).
`dynamicforms_filtering.kinds.number` has `is_number_value(value)` (a canonical decimal or a finite JSON number),
`decimal_text(value)` (its canonical decimal) and `number_decimal(value)` (as a `Decimal`);
`dynamicforms_filtering.kinds.text.folds_diacritics(field)` says whether `contains` and `eq` on a field ignore
diacritics; `dynamicforms_filtering.fold` has `unaccent(text)` (the rules of PostgreSQL `unaccent`) and
`fold_marks(text, locale)` (the diacritic fold).

## `dynamicforms_filtering.memory`

| Name | Meaning |
| --- | --- |
| `matcher(record, fields, *, value=None, collation="locale", filtering=None, now=None) -> Callable[[Any], bool]` | A predicate for the rows a record selects; `now` (an aware `datetime`) is the moment relative values count from. |
| `filter_rows(record, fields, rows, **options) -> list` | The rows a record selects, in order; `options` as for `matcher`. |
| `default_value(row, field)` | The default accessor; `MISSING` for a missing key or attribute. |
| `LocaleCollation(locale)` | The ICU collation (extra `icu`). |
| `UnavailableCollation` | The `locale` collation without PyICU: `compare` raises `FilteringError` `collation_unavailable`. |

See [In memory](../plugins/memory.md).

## `dynamicforms_filtering.i18n`

`translator(locale, messages=None) -> Callable[..., str]` (extra `i18n`): a `t` on vue-i18n-python over the shipped
catalogue with `messages` (`{locale: {...}}`) merged over it; fallback locale `en`. See
[Descriptions and translations](../guide/translations.md).

`dynamicforms_filtering.catalogue` reads the shipped catalogue without extras: `catalogue(lang)`, `messages(extra)`
(the catalogue per language with `extra` merged) and `simple_translator(locale, extra=None)`, a `t` that renders `{name}`
placeholders only.

## `dynamicforms_filtering.database`, `.django`, `.adorm`

| Name | Meaning |
| --- | --- |
| `django.filter_q(record, fields, bindings=None, *, model, filtering=None, registry=None, now=None) -> Q` | The Django `Q` of a record. |
| `adorm.filter_q(...)` | The same, a coroutine returning an adorm `Q`. |
| `register(kind, op, translator)`, `REGISTRY`, `regex_errors()` | In each of the two modules. |
| `django.Unaccent(expression)`, `adorm.FilteringUnaccent(expression)` | A text without diacritics (`UNACCENT`; on SQLite a registered function in the Django executor). |
| `database.PathBinding(path, to_db=None, source="time", unit=None)` | A field read from one path. |
| `database.Binding` | Protocol of a binding object: `condition(condition, context)`, optional `prepare(conditions, context)`. |
| `database.Registry(translators=None)` | `register`, `get`, `copy`. |
| `database.TranslationContext` | What translators and bindings receive. |
| `database.BUILT_IN_TRANSLATORS` | The built-in translations by `(kind, op)`. |

See [Databases](../plugins/database.md).

## `dynamicforms_filtering.fastapi_viewsets`

| Name | Meaning |
| --- | --- |
| `filtering_params(fields, *, text=False, filtering=None, name="FilteringParams") -> type[FilteringParams]` | The filter model of a viewset. |
| `FilteringParams` | Base of those models; `filter_records` is the validated records as `(parameter, record)` pairs. |
| `async apply_filtering(query, records, fields, bindings=None, *, value=None, collation="locale", now=None)` | `records` narrowed by the records of `query.fltr`; relative values count from `now`. |
| `filtering_errors(query)` | Context manager: a `FilteringError` of the block (the database's, while the query runs) becomes the 422 `RequestValidationError` of `apply_filtering` at its parameter. |
| `record_description(fields, filtering=None)`, `text_description(fields, filtering=None)` | The OpenAPI descriptions of `filter` and `q`. |
| `schema_fields(fields, filtering=None) -> list[dict]` | The `x-filtering-fields` extension of the `filter` schema: the fields without labels, aliases and choice labels. `ValueError` for an option that is not a JSON value. |

See [fastapi-viewsets](../plugins/fastapi-viewsets.md).

## `dynamicforms_filtering.vectors`

| Name | Meaning |
| --- | --- |
| `run_vectors(directory, filtering=None) -> list[CaseResult]` | The failing cases of a vectors directory. |
| `VectorRunner(directory, filtering=None, translator=None, now=None)` | `cases()`, `run(case)`, `run_all()`; `translator(locale)` returns the `t` of `describe` and `errors` cases (default the shipped catalogue); `now` is the `now` of `match` cases without one. |
| `load_cases(directory) -> list[VectorCase]` | The cases, each with `group`, `file`, `name`, `data` and `id`. |
| `CaseResult(case, status, message)` | `status` is `"passed"`, `"failed"` or `"skipped"`. |
