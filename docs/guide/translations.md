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
| `walk:<30min transfers:<=1 arrival:<9:00` | Walking time < 30min and Transfers ≤ 1 and Arrival < 9:00 |
| `bus;tram` | Any field contains “bus” or contains “tram” |
| `!status:late` | Not (Status is Late) |
| `arrival:Q1.2026..Q2.2026` | Arrival is between Q1.2026 and Q2.2026 |
| `line:=""` | Line is empty |
| `arrival:-10min..+1h` | Arrival is between 10min ago and 1h from now |
| `xyz` (no field reads it) | “xyz” matches nothing |

A record without `term` annotations (built by code) is described condition by condition, with nested groups and the
operand of a `not` in parentheses. An empty `all` is “every row”, an empty `any` “no row”; `where: null` gives the
empty string. A field name the field list does not have is written as the name.

The messages are under `filtering.describe`: `and`, `or`, `anyField`, `term`, `notTerm`, `condition`, `group`, `not`,
`noMatch`, `everyRow`, `noRow`, `op.<op>` for every record operator plus `op.between`, and `relative.future`,
`relative.past` (parameter `offset`, the duration) and `relative.now` for relative values. An extension kind may
supply its own phrase through `describe`; an extension record operator needs `filtering.describe.op.<op>` in the
application's messages.

`format(kind, value, locale)` writes one canonical value as an operand in a locale, in the form the kind reads back.
The operand is the text of one operand without quotes: in filter text, an operand with whitespace or syntax characters
goes in quotes (`"a b"`), and a text value containing `"` cannot be written as filter text.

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

`help(fields, t)` returns the help for a field list as sections `{heading, items}`: how to search, then one section per
kind the fields use (`text`, `number`, dates, `time`, `duration`, `choice`, then extension kinds in registration
order). `helpHtml(fields, t)` / `help_html(fields, t)` renders the same sections as HTML: each heading in
`<p><strong>…</strong></p>` followed by a `<ul>` of its items, every text escaped.

Some fields add an item about themselves to their kind's section, in field list order, each with the param `field`:

- a `text` field with `foldDiacritics: false`: `Code: letters with diacritics are different letters: kovac does not
  find Kovač.` (`filtering.help.kinds.text.fieldDiacritics`);
- every `time` field states what a relative operand such as `+30min` means on it
  (`filtering.help.kinds.time.fieldRelative.<meaning>`): `timeOfDay` (the time of day counted from now) for a field
  without a kind of dates, `moment` for a field whose first kind of dates is `datetime`, `day` (the whole day) when it
  is `date`;
- a `duration` field with the `unit` option: `Walk: a number without a unit is minutes.`
  (`filtering.help.kinds.duration.fieldUnit.<unit>`).

The messages are `filtering.help.syntax.*` and `filtering.help.kinds.<kind>.*`, each with a `heading` and `items`. An
extension kind lists its item keys in `help`; its section is `filtering.help.kinds.<name>` unless it names another
(`helpSection` in TypeScript, `help_section` in Python), and the application supplies the messages.
