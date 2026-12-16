# TypeScript API

## `@dynamicforms/filtering`

### Functions of the default instance

These functions use `defaultFiltering`, the instance with the built-in kinds. An instance made with
`createFiltering` has the same methods.

| Function | Returns |
| --- | --- |
| `parse(text: string, options: ParseOptions): ParseResult` | The record of a filter text, or its first error. Never throws for any text; throws `Error` for an invalid field list or a malformed `locale`. |
| `validate(record: unknown, fields: readonly FieldDefinition[]): FilteringErrorObject \| null` | The first error of a record in document order, or `null`. |
| `describe(record: FilterRecord, fields: readonly FieldDefinition[], t: Translate): string` | The description of a record in the language of `t`. |
| `errorText(error: FilteringErrorObject, t: Translate): string` | The text of an error. |
| `help(fields: readonly FieldDefinition[], t: Translate): HelpSection[]` | The help sections for a field list. |
| `helpHtml(fields: readonly FieldDefinition[], t: Translate): string` | The help sections as HTML. |
| `format(kind: string, value: unknown, locale: string, options?: FormatOptions): string` | A canonical value as text in a locale. |
| `conventions(locale: string): LocaleConventions` | The conventions of a locale. |
| `createEvaluator(record: FilterRecord \| null, fields, options?: EvaluatorOptions): Predicate` | A predicate for the rows a record selects; the core of `createMatcher`. |

```ts
interface ParseOptions {
  fields: readonly FieldDefinition[];
  locale: string;
  zone?: string | null; // default the runtime zone; null for none
}
type ParseResult = { record: FilterRecord; error: null } | { record: null; error: FilteringErrorObject };
type Translate = (key: string, params?: Record<string, unknown>) => string;
interface HelpSection { heading: string; items: string[] }
interface FormatOptions { zone?: string | null; field?: FieldDefinition } // `choice` writes the labels of `field`
```

### `Filtering`

`createFiltering(options?: FilteringOptions): Filtering` creates an instance; `new Filtering(options)` is the same.

```ts
interface FilteringOptions {
  kinds?: readonly OperandKind[]; // added after the built-in kinds
  operators?: readonly OperatorDefinition[]; // { name, symbol }
  locales?: Readonly<Record<string, Partial<LocaleConventions>>>;
  limits?: Partial<Limits>; // { textLength, conditions, depth, regexLength }
}
```

It throws `Error` for a kind with an empty, reserved or repeated name, an invalid or repeated operator symbol, a
malformed locale tag or a limit that is not a positive integer.

| Member | Meaning |
| --- | --- |
| `parse`, `validate`, `describe`, `errorText`, `help`, `helpHtml`, `format`, `conventions`, `createEvaluator` | As the functions above. |
| `kinds: ReadonlyMap<string, OperandKind>` | Registered kinds, built-in first. |
| `kind(name): OperandKind \| undefined` | One registered kind. |
| `operators`, `operatorsBySymbolLength` | Extension operators, as given and longest symbol first. |
| `limits: Readonly<Limits>` | The limits in force. |
| `checkFields(fields): void` | Throws `Error` for an invalid field list. |
| `kindContext(locale, zone?): KindContext` | The context kinds receive. |

`defaultFiltering`, `DEFAULT_LIMITS` and `BUILT_IN_SYNTAX` (the built-in syntax operator names) are exported.

### Errors

| Export | Meaning |
| --- | --- |
| `ERROR_NAMESPACE` | `'filtering'`. |
| `ERROR_CODES` | The error codes without the namespace. |
| `FilteringErrorObject` | `{ code: string; position?: number; path?: string; params: Record<string, unknown> }`. |
| `FilteringError` | `Error` thrown by executors for an invalid record; `error` is the error object. |
| `filteringError(code, params?, location?)` | An error object `filtering.<code>` with an optional `{position, path}`. |

### Types

`FilterRecord`, `FilterNode`, `Condition`, `AllNode`, `AnyNode`, `NotNode`, `GroupNode`, `TermAnnotation`,
`FieldDefinition`, `ChoiceOption`, `LocaleConventions`, `DateOrder`, `OperandKind`, `Alternative`, `KindContext`,
`MatchContext`, `Collation`, `KindDescription`, `OperatorDefinition`, `Limits`, `EvaluatorOptions`, `ValueAccessor`,
`Predicate`. See [Records](../guide/records.md), [Fields](../guide/fields.md) and [Extending](../guide/extending.md).

### Kinds and helpers for kinds

| Export | Meaning |
| --- | --- |
| `builtInKinds`, `textKind`, `numberKind`, `dateKind`, `datetimeKind`, `timeKind`, `durationKind`, `choiceKind` | The built-in kinds. |
| `scalarKind(options: ScalarKindOptions)` | A kind of ordered points. |
| `periodKind(options: PeriodKindOptions)` | A kind of half-open periods. |
| `condition(field, kind, op, value?)` | A condition with the keys in record order. |
| `rangeNode(field, kind, from, to)` | `{all: [gte, lte]}`, or the single condition of a one-sided range (`null` end). |
| `kindsOf(field)` | The kinds of a field as a list. |
| `parseNumber(text, decimal)`, `isCanonicalNumber(value)`, `isNumberValue(value)`, `decimalOf(value)`, `formatNumber(value, context)` | Numbers; `isNumberValue` also accepts a finite JSON number, `decimalOf` turns it into its canonical decimal. |
| `parseDatePeriod(text, conventions)`, `formatDatePeriod(value, conventions)`, `datePeriodDays(value)` | Date periods; `datePeriodDays` gives `{start, end}` in days since 1970-01-01. |
| `parseTime(text)`, `formatTime(value, hour12)`, `timeBounds(value)` | Times of day; bounds in milliseconds since midnight. |
| `parseDuration(text, decimal, unit?)`, `formatDuration(seconds)` | Durations in signed seconds (`-2min` ↔ -120). |
| `parseRelative(text, decimal)`, `formatRelative(value)`, `isRelative(value)`, `RelativeValue` | Relative values `{relative: seconds}` of `date`, `datetime` and `time` conditions (`+30min`, `-7d`). |
| `matchText(op, value, operand, {locale, collation, foldDiacritics})` | A text operator on a string. |
| `foldsDiacritics(field)` | Whether `contains` and `eq` on the field ignore diacritics (`foldDiacritics` is not `false`). |
| `matchTextAlternative(value, alternative, options)` | A syntax alternative on a string with text semantics, as `choice` applies it to labels. |
| `choicesOf(field)`, `choiceCode(value)` | The choices of a field; a row value as a code. |

### Row values

`readInstant(value, zone)` (epoch milliseconds), `readDays(value)` (days since 1970-01-01), `readTimeOfDay(value,
zone)` (milliseconds since midnight) and `readDurationSeconds(value, valueUnit)` read row values of the built-in kinds;
each returns `null` for a value it does not read. `ownProperty(row, field)` is the default field accessor,
`matchCondition(condition, value, context, filtering)` tests one condition with the null, list and `empty` rules, and
`resolveCollation(collation, locale)` returns the collation an option names.

### Text, locales, zones, regular expressions, records

| Export | Meaning |
| --- | --- |
| `fold(text, locale)`, `unaccent(text)`, `foldMarks(text, locale)`, `compareCodePoints(a, b)` | Case folding, the rules of PostgreSQL `unaccent`, the diacritic fold, code point order. |
| `foldCollation(locale)`, `localeCollation(locale)` | The `fold` and `locale` collations. |
| `isWellFormedTag(tag)`, `canonicalTag(tag)`, `CLDR_VERSION` | BCP 47 tags; the CLDR release of the conventions table. |
| `isKnownZone(zone)`, `runtimeZone()`, `zoneOffset(ms, zone)`, `wallClock(ms, zone)`, `wallClockToInstant(wall, zone)` | Time zones. |
| `isPortableRegex(pattern, maxLength)`, `translateRegex(pattern, maxLength?)`, `compileRegex(pattern)` | The portable regular expression subset, its translation to `RegExp` source (flags `iu`), and its matcher (`test(text)`, case-insensitive, linear in the length of the text) or `null` outside the subset. |
| `canonicalRecord(record)`, `stringifyRecord(record)` | A record with the canonical key order, and its byte form. |
| `countConditions(node)`, `nodeDepth(node)` | The measures the limits apply to. |
| `VERSION` | The package version. |

## `@dynamicforms/filtering/memory`

| Export | Meaning |
| --- | --- |
| `createMatcher(record: FilterRecord \| null, fields, options?: MatcherOptions): Predicate` | A predicate for the rows a record selects. |
| `filterRows<R>(record: FilterRecord \| null, fields, rows: Iterable<R>, options?: MatcherOptions): R[]` | The rows a record selects, in order. |
| `MatcherOptions` | `{ value?: ValueAccessor; collation?: 'fold' \| 'locale' \| Collation; now?: Date \| number; filtering?: Filtering }`; `now` is the moment relative values count from (default the time the predicate is built). |

See [In memory](../plugins/memory.md).

## `@dynamicforms/filtering/vue-grid`

| Export | Meaning |
| --- | --- |
| `fieldsFromColumns(columns: Columns \| null \| undefined, definitions: Readonly<Record<string, ColumnFieldDefinition>>): FieldDefinition[]` | Field definitions labelled by vue-grid columns. |
| `columnLabelText(column: LabelledColumn): string` | The text of a column's label. |
| `ColumnFieldDefinition` | `Omit<FieldDefinition, 'label' \| 'name'> & { name?: string }`. |
| `Columns`, `LabelledColumn`, `ColumnLayout` | The parts of vue-grid column definitions the plugin reads. |

See [vue-grid](../plugins/vue-grid.md).

## `@dynamicforms/filtering/vuetify`

Needs the optional peers `vue`, `vuetify`, `@dynamicforms/vuetify-inputs`, `@dynamicforms/vuetify-modal-form-kit`,
`@dynamicforms/translatable` and `vue-cached-icon`.

| Export | Meaning |
| --- | --- |
| `DfFilterInput` | The search input component: `v-model` of the record, `v-model:text` of the text. |
| `FilterInputApply` | `'enter' \| 'live'`: when the input applies its text. |
| `fieldsHelpSection(fields, t: Translate, filtering: Filtering): HelpSection` | The help section that lists the fields with their aliases and kinds. |
| `filterInputHelpHtml(fields, t: Translate, filtering: Filtering, headingLevel?: HelpHeadingLevel): string` | The input's help as HTML: syntax, fields, then the kind sections, each under an `<h3>` (or `headingLevel`) heading. |
| `HelpHeadingLevel` | `1 \| 2 \| 3 \| 4 \| 5 \| 6`: the heading level of help sections. |

See [Search input (Vuetify)](../plugins/vuetify.md).

## `@dynamicforms/filtering/translatable`

Needs the optional peer `@dynamicforms/translatable`.

| Export | Meaning |
| --- | --- |
| `translateStrings(t: TranslateFunction, namespace?: string): void` | Sets the application's translation function; catalogue keys are looked up under `namespace`. |
| `translate: Translate` | The `t` for `describe`, `errorText` and `help`: the translation, then the shipped English text, then the key. |

See [Descriptions and translations](../guide/translations.md#translatable).

## `@dynamicforms/filtering/fastapi-viewsets`

| Export | Meaning |
| --- | --- |
| `filterParams(result: FilterRecord \| ParseResult \| null \| undefined): FilterParams` | The `filter` query parameter of a parse result or record; `{}` when the list is not filtered. |
| `FilterParams` | `{ filter?: string }`. |
| `fieldsFromSchema(schema: FilterParamSchema, texts: SchemaFieldTexts): FieldDefinition[]` | Field definitions from the `x-filtering-fields` of the `filter` parameter, labelled by `texts`. Throws `Error` for an invalid entry or text. |
| `filterParamOf(document: OpenApiDocument): FilterParamSchema` | The `filter` parameter with `x-filtering-fields` of the document's GET operation, under any path. |
| `OpenApiDocument` | `{ paths?: Record<string, unknown> }`. |
| `FilterParamSchema` | The schema of the `filter` parameter, or the parameter object with it as `schema`. |
| `SchemaFieldTexts` | `{ label: (name) => string; choiceLabel?: (name, code) => string; aliases?: (name) => readonly string[] \| null \| undefined }`. |
| `SchemaField` | One entry of `x-filtering-fields`: `{ name, kind, search?, options?, choices? }`. |

See [fastapi-viewsets](../plugins/fastapi-viewsets.md#client).

## `@dynamicforms/filtering/vectors`

The test vector runner, for Node (it reads files with `node:fs`).

| Export | Meaning |
| --- | --- |
| `runVectors(directory: string, options?: VectorOptions): VectorFailure[]` | Runs every case of a vectors directory; the failures as `{file, name, message}`. |
| `loadVectors(directory: string, options?: VectorOptions): VectorCase[]` | The cases, each with `file`, `group`, `name`, `memoryOnly` and `run(): string \| null` (`null` when it passes). |
| `catalogueTranslator(locale: string, messages?): Translate` | A translator over the shipped catalogue merged with `messages` (by language), rendering `{name}` placeholders; falls back to `en`. |
| `jsonEqual(a, b)` | Structural equality of JSON values. |

```ts
interface VectorOptions {
  filtering?: Filtering; // default an instance with the built-in kinds
  messages?: Readonly<Record<string, object>>; // merged over the shipped catalogues
  translator?: (locale: string) => Translate; // default catalogueTranslator
  match?: MatchExecutor; // executes `match` cases; default the core evaluator
  now?: Date | number; // `now` of `match` cases without one; default the current time
}
```

A case without `zone` is parsed with `zone: null`.

## Catalogue and conventions

`@dynamicforms/filtering/locales/en.json` and `@dynamicforms/filtering/locales/sl.json` are the message catalogue,
`@dynamicforms/filtering/locale-conventions.json` the conventions table.
