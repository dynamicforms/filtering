# DynamicForms Filtering

Filter records for Python and TypeScript: a platform-agnostic JSON format for filters, a parser that turns text such as
`walk:<30min transfers:<=1` into a filter, descriptions of filters in the user's language, and executors that apply a
filter in memory or translate it for a database (Django ORM, adorm) and for fastapi-viewsets lists.

The Python package [`dynamicforms-filtering`](https://pypi.org/project/dynamicforms-filtering/) and the npm package
[`@dynamicforms/filtering`](https://www.npmjs.com/package/@dynamicforms/filtering) share one version number and select
the same rows for the same filter.

## Installation

```sh
npm install @dynamicforms/filtering
pip install dynamicforms-filtering
```

The core has no runtime dependencies. The TypeScript plugins are entry points of the npm package:
`@dynamicforms/filtering/memory` (in-memory executor), `@dynamicforms/filtering/vue-grid` (field lists from vue-grid
columns, with the optional peers `@dynamicforms/vue-grid` and `@dynamicforms/vuetify-inputs`),
`@dynamicforms/filtering/vuetify` (the search input `DfFilterInput`, with the optional peers `vue`, `vuetify`, the
`@dynamicforms` Vuetify packages and `vue-cached-icon`), `@dynamicforms/filtering/translatable` (the catalogue through
`@dynamicforms/translatable`, an optional peer), `@dynamicforms/filtering/fastapi-viewsets` (the `filter` parameter of a
fastapi-viewsets list and the field list from its schema, without dependencies) and `@dynamicforms/filtering/vectors`
(test vector runner). The Python in-memory executor is part of the core; the other Python plugins are extras:

| Extra | Adds |
| --- | --- |
| `adorm` | filters as adorm `Q` objects (`dynamicforms_filtering.adorm`) |
| `django` | filters as Django ORM `Q` objects (`dynamicforms_filtering.django`) |
| `fastapi-viewsets` | filter query parameters for fastapi-viewsets lists (`dynamicforms_filtering.fastapi_viewsets`) |
| `i18n` | a translator for descriptions on vue-i18n-python (`dynamicforms_filtering.i18n`) |
| `icu` | the `locale` collation of the in-memory executor through PyICU |
| `tzdata` | the IANA zone database, for systems without one |

```sh
pip install "dynamicforms-filtering[django,i18n]"
```

The message catalogue (`locales/<language>.json`) and the locale conventions table (`locale-conventions.json`) exist
once in the repository, and both packages ship them. The TypeScript core needs nothing beyond ECMAScript 2022
`String.prototype.normalize` and, for zones, `Intl.DateTimeFormat` with `timeZone`; the Python core needs Python 3.11
or later with `zoneinfo`.

## Example

TypeScript:

```ts
import { parse } from '@dynamicforms/filtering';
import { filterRows } from '@dynamicforms/filtering/memory';

const fields = [
  { name: 'walk', label: 'Walking time', kind: 'duration', options: { unit: 'min', valueUnit: 'min' } },
  { name: 'transfers', label: 'Transfers', kind: 'number' },
];
const journeys = [
  { id: 1, walk: 25, transfers: 0 },
  { id: 2, walk: 40, transfers: 0 },
  { id: 3, walk: 10, transfers: 2 },
];

const { record } = parse('walk:<30min transfers:<=1', { fields, locale: 'en-GB' });
if (record) filterRows(record, fields, journeys); // [{ id: 1, walk: 25, transfers: 0 }]
```

Python:

```python
from dynamicforms_filtering import FieldDefinition, parse
from dynamicforms_filtering.memory import filter_rows

FIELDS = [
    FieldDefinition("walk", "Walking time", "duration", options={"unit": "min", "valueUnit": "min"}),
    FieldDefinition("transfers", "Transfers", "number"),
]
JOURNEYS = [{"id": 1, "walk": 25, "transfers": 0}, {"id": 2, "walk": 40, "transfers": 0}]

result = parse("walk:<30min transfers:<=1", FIELDS, locale="en-GB")
filter_rows(result.record, FIELDS, JOURNEYS)  # [{"id": 1, "walk": 25, "transfers": 0}]
```

The record `parse` returns is JSON: a client parses the text and sends the record, and a server validates and
executes it with the same result:

```json
{"version": 1, "locale": "en-GB", "where": {"all": [
  {"any": [{"field": "walk", "kind": "duration", "op": "lt", "value": 1800}], "term": {"text": "walk:<30min", "position": 0, "fields": ["walk"]}},
  {"any": [{"field": "transfers", "kind": "number", "op": "lte", "value": "1"}], "term": {"text": "transfers:<=1", "position": 12, "fields": ["transfers"]}}
]}}
```

## Documentation

[docs.velis.si/dynamicforms/filtering](https://docs.velis.si/dynamicforms/filtering/): the search syntax for users, the
record format, field definitions and operand kinds, descriptions and translations, extending with own operand kinds and
operators, and the executors for memory, vue-grid, Django, adorm and fastapi-viewsets.

The normative specification is [SPEC.md](https://github.com/dynamicforms/filtering/blob/main/SPEC.md); the shared
test vectors are in [tests/vectors/](https://github.com/dynamicforms/filtering/tree/main/tests/vectors).

## License

[MIT](https://github.com/dynamicforms/filtering/blob/main/LICENSE)
