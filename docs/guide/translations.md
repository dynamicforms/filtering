# Descriptions and translations

Descriptions, error texts and help are built only from the message catalogue, through a translation function `t` the
application passes in. TypeScript and Python produce the same string for the same record, fields and catalogue.

```ts
type Translate = (key: string, params?: Record<string, unknown>) => string;
```

In Python `t` is a callable `t(key, params=None) -> str`.

## The catalogue

Both packages ship the catalogue as vue-i18n JSON, one file per language, with every message under the top-level key
`filtering`. The languages are `en` and `sl`.

| Package | Location |
| --- | --- |
| npm | `@dynamicforms/filtering/locales/en.json`, `@dynamicforms/filtering/locales/sl.json` |
| PyPI | package data `dynamicforms_filtering/data/locales/<language>.json` |

The messages under `filtering.input` are the strings of the search input `DfFilterInput`
([Search input (Vuetify)](../plugins/vuetify.md#strings)); the other groups are described below.

The TypeScript core ships no translator: an application merges the catalogue into the messages of its own vue-i18n
instance and passes that instance's `t`.

```ts
import { createI18n } from 'vue-i18n';
import filteringEn from '@dynamicforms/filtering/locales/en.json';
import filteringSl from '@dynamicforms/filtering/locales/sl.json';

const i18n = createI18n({
  legacy: false,
  locale: 'sl',
  fallbackLocale: 'en',
  messages: { en: { ...appEn, ...filteringEn }, sl: { ...appSl, ...filteringSl } },
});

const t: Translate = (key, params = {}) => i18n.global.t(key, params);
```

In Python, `dynamicforms_filtering.i18n.translator(locale, messages=None)` (extra `i18n`) returns a `t` built on
[vue-i18n-python](:vue_i18n_python:/) over the shipped catalogue, with `messages` (`{locale: {...}}`) merged over it
and the fallback locale `en`:

```python
from dynamicforms_filtering.i18n import translator

t = translator("sl")
t_with_app = translator("sl", {"sl": {"filtering": {"help": {"kinds": {"app": {"daypart": {...}}}}}}})
```

A further language is a full `filtering` tree in the application's messages of that language.

### Translatable

The subpath `@dynamicforms/filtering/translatable` connects the library's strings the way the other `@dynamicforms`
packages do, through [@dynamicforms/translatable](https://github.com/dynamicforms/translatable) (an optional peer
dependency; the core does not import it). The application calls `translateStrings` once with its translation function
and the namespace that holds the catalogue, and passes `translate` as `t`:

```ts
import { translate, translateStrings } from '@dynamicforms/filtering/translatable';

translateStrings(i18n.global.t, 'filtering');

const description = computed(() => filtering.describe(record.value, fields, translate));
const helpSections = computed(() => filtering.help(fields, translate));
```

- A catalogue key `filtering.<path>` is looked up as `<namespace>.<path>`, or as `<path>` without a namespace. With
  the shipped catalogue merged into the application's messages as it is, the namespace is `filtering`.
- A key the translation function does not have gives the shipped English text, so an application may translate only
  part of the catalogue.
- A key outside `filtering` (an error code of the application's namespace, the help section of an extension kind) is
  looked up as it is; a catalogue key the library does not ship (an extension's messages) is looked up under the
  namespace. Without a translation, `translate` returns the key.
- `translate` calls the translation function on every call, so a computed that describes a record, an error or the
  help follows a locale switch. `describe`, `errorText` and `help` return strings: wrap them in a computed instead of
  storing the result.

## Descriptions

`describe(record, fields, t)` describes a record in the language of `t`, with values written in the forms of the
record locale. A parsed record is described term by term, as the user wrote it:

| Text (`en-GB`) | Description |
| --- | --- |
| `walk:<30min transfers:<=1 arrival:<9:00` | Walking time < 30 min and Transfers ≤ 1 and Arrival < 9:00 |
| `bus;tram` | Any field contains “bus” or contains “tram” |
| `!status:late` | Not (Status is Late) |
| `arrival:Q1.2026..Q2.2026` | Arrival is between Q1.2026 and Q2.2026 |
| `line:=""` | Line is empty |
| `arrival:-10min..+1h` | Arrival is between 10 min ago and 1 h from now |
| `xyz` (no field reads it) | “xyz” matches nothing |

A record without `term` annotations (built by code) is described condition by condition, with nested groups and the
operand of a `not` in parentheses. An empty `all` is “every row”, an empty `any` “no row”; `where: null` gives the
empty string. A field name the field list does not have is written as the name.

The messages are under `filtering.describe`: `and`, `or`, `anyField`, `term`, `notTerm`, `condition`, `group`, `not`,
`noMatch`, `everyRow`, `noRow`, `op.<op>` for every record operator plus `op.between`, and `relative.future`,
`relative.past` (parameter `offset`, the duration) and `relative.now` for relative values. An extension kind may
supply its own phrase through `describe`; an extension record operator needs `filtering.describe.op.<op>` in the
application's messages.

### How a record is described

- A description is built only from catalogue keys, through `t`, with the parameters below.
- A root `all` is its children's descriptions joined with `filtering.describe.and`; the first code point of the result
  is upper-cased with the Unicode default mapping.
- A group with a `term` annotation is `filtering.describe.term {field, condition}`. `field` is
  `filtering.describe.anyField` for `fields: null`, else the labels of the named fields joined with
  `filtering.describe.or`. `condition` is the distinct condition phrases of the group's nodes, in order of first
  appearance, joined with `filtering.describe.or`.
- In a term group, the conditions with the same `op` among `eq`, `in`, `gt`, `gte`, `lt` and `lte`, and without a
  phrase of their kind, give one phrase `filtering.describe.op.<op> {value}` at the place of the first of them, with
  `value` their distinct formatted values in order of first appearance joined with `filtering.describe.or`
  (`Clock is 0:00 or 21:30`). The phrases of `contains` and `regex` are not merged: their messages enclose the value in
  delimiters. A two-node `all` of the group that is a range has the `between` phrase.
- A `not` whose child carries a `term` with `negated: true` is `filtering.describe.notTerm {field, condition}`.
- A group with a `term` and without nodes (a term no field reads) is `filtering.describe.noMatch {text}`, with `text`
  the term's text without the `!` of a negated term; under such a `not`, it is `filtering.describe.not {content}` over
  `filtering.describe.group {content}` of that phrase (`Not (“x” matches nothing)`).
- The phrase of a condition is `filtering.describe.op.<op> {value}` with `value` formatted by its kind (`format`
  below); `in` formats the labels of its codes joined with `filtering.describe.or`; `empty` has no parameter. An
  extension kind may supply its own phrase through `describe`.
- In an `all`, the root included, a `gte a` condition directly followed by an `lte b` condition on the same field and
  kind is one range with the phrase `filtering.describe.op.between {from, to}` (`Age is between 1 and 2`).
- Nodes without a `term` annotation are described generically: a condition as
  `filtering.describe.condition {field, condition}` (field label, phrase); `any` and `all` as their children's
  descriptions (a range as one) joined with `or` / `and`, wrapped in `filtering.describe.group {content}` when there is
  more than one and the group is the operand of a `not` or nested in another group with more than one child; `not` as
  `filtering.describe.not {content}`. An `all` without children, other than the root, is
  `filtering.describe.everyRow`, an `any` without children `filtering.describe.noRow`.
- A relative value of a `date`, `datetime` or `time` condition is `filtering.describe.relative.future {offset}` for
  `n` > 0, `filtering.describe.relative.past {offset}` for `n` < 0 and `filtering.describe.relative.now` for `n` = 0,
  with `offset` the shortest unit sequence of |n| with a space between each number and its unit
  (`Departure < 30 min from now`, `Day > 7 d ago`).
- A `duration` value is its shortest unit sequence with a space between each number and its unit (`1 h 30 min`,
  `-2 min`); zero is written in the field's `unit` option (`Bus > 0 min`), without one in seconds (`0 s`). `format`
  writes the same value without spaces (`1h30min`), as filter text.

## Formatting values

`format(kind, value, locale)` writes one canonical value as an operand in a locale, in the form the kind reads back.
The operand is the text of one operand without quotes: in filter text, an operand with whitespace or syntax characters
goes in quotes (`"a b"`, `";"`), and a text value containing `"` cannot be written as filter text. The kind reads the
operand back as a plain operand to the same canonical value in the same locale.

| Kind | Format |
| --- | --- |
| `text` | the value |
| `number` | with the locale's decimal separator |
| `date`, `datetime` | year `Y`, quarter `Qn.Y`, week `Wn.Y`; day and month in the locale's date order with its date separator |
| `time` | `H:MM[:SS]`, with `am` / `pm` when the locale uses a 12-hour clock |
| `duration` | `-` for a negative value, then the shortest unit sequence of its magnitude (`1h30min`, `-2min`) |
| relative value | `+` (for `n` ≥ 0) or `-`, then the shortest unit sequence of \|n\| (`+30min`, `-7d`, `+0s`) |

The test vectors `tests/vectors/format/` check every kind in both languages.

```ts
format('date', '2026-10-21', 'en'); // '10/21/2026'
format('time', '13:05', 'en'); // '1:05pm'
format('duration', 5415, 'sl'); // '1h30min15s'
```

## Error texts

`errorText(error, t)` / `error_text(error, t)` returns `t("filtering.errors.<code>", params)`. For an error in filter
text, `params` also has `column`, the position counted from 1:

```ts
const { error } = parse('walk:soon', { fields, locale: 'en-GB' });
errorText(error!, t); // '“soon” is not a valid value for Walking time.'
```

An error code of another namespace (`app.<code>`) is looked up as `<namespace>.errors.<code>` in the application's
messages.

| Code | Raised by | Params | When |
| --- | --- | --- | --- |
| `unterminated_quote` | parse | — | A quote is not closed; position of the opening quote. |
| `invalid_regex` | parse, validate, database executors | — | A regular expression outside the supported subset. |
| `missing_operand` | parse | — | A comparison or `=` without a value. |
| `empty_range` | parse | — | `..` without either end. |
| `empty_value` | parse | — | A column name followed by no value; position of the `:`. |
| `empty_negation` | parse | — | `!` followed by no term. |
| `unsupported_operator` | parse, validate, executors | `operator`, `field` | No matched field's kind accepts the operator. |
| `invalid_value` | parse, validate | `value`, `field` | No matched field's kind reads the value, or a record value is not canonical. |
| `invalid_record` | validate | — | The record does not have the structure of the format. |
| `unsupported_version` | validate | `version` | `version` is not `1`. |
| `unknown_field` | validate | `field` | A condition names a field not in the list. |
| `unsupported_kind` | validate | `kind`, `field` | The kind is not one of the field's kinds, or not registered. |
| `zone_required` | parse, validate | — | A condition's kind needs a zone and there is none. |
| `unknown_zone` | parse, validate | `zone` | The zone is not an IANA zone or link name, or the platform lacks its zone. |
| `too_long` | parse | `limit` | The text is longer than the limit. |
| `too_complex` | parse, validate | `limit` | Too many conditions or too deep nesting. |
| `collation_unavailable` | Python in-memory executor | `collation` | The `locale` collation without PyICU. |

`field` is the field's label, `operator` the name of the syntax operator (`gt`, `regex`, …).

## Help

`help(fields, t)` returns the help for a field list as sections `{heading, items}`: the section
`filtering.help.syntax` (items `words`, `phrase`, `field`, `alternatives`, `comparison`, `equality`, `range`,
`negation`, `empty`, `regex`), then one section `filtering.help.kinds.<kind>` per kind the fields use, in the order
`text`, `number`, `date` (also for `datetime`), `time`, `duration`, `choice`, then extension kinds in registration
order. A section's heading is `<section>.heading` and its items are `<section>.items.<key>` in the order the kind
declares, followed by the kind's field items. `helpHtml(fields, t)` / `help_html(fields, t)` renders the same sections
as HTML: each heading in `<p><strong>…</strong></p>` followed by a `<ul>` of `<li>` items, every text escaped (`&`,
`<`, `>`, `"`, `'` as numeric references).

Some fields add an item about themselves to their kind's section, in field list order: the item `fieldHelp(field)` /
`field_help(field)` of the kind returns, translated with its params. Each built-in field item has the param `field`
(the field's label):

- a `text` field with `foldDiacritics: false`: `Code: letters with diacritics are different letters: kovac does not
  find Kovač.` (`filtering.help.kinds.text.fieldDiacritics`); other `text` fields have none;
- every `time` field states what a relative operand such as `+30min` means on it
  (`filtering.help.kinds.time.fieldRelative.<meaning>`): `timeOfDay` (the time of day counted from now) for a field
  without a kind of dates, `moment` for a field whose first kind of dates is `datetime`, `day` (the whole day) when it
  is `date`;
- a `duration` field with the `unit` option `d`, `h`, `min` or `s`: `Walk: a number without a unit is minutes.`
  (`filtering.help.kinds.duration.fieldUnit.<unit>`); other `duration` fields have none.

The messages are `filtering.help.syntax.*` and `filtering.help.kinds.<kind>.*`, each with a `heading` and `items`. An
extension kind lists its item keys in `help`; its section is `filtering.help.kinds.<name>` unless it names another
(`helpSection` in TypeScript, `help_section` in Python), and the application supplies the messages.
