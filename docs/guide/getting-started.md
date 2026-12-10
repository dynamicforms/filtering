# Getting started

DynamicForms Filtering turns a search text such as `walk:<30min transfers:<=1` into a **record**: a filter as JSON
that is the same in TypeScript and Python. A record is validated against a list of field definitions, described in
words, and executed in memory or translated into a database query.

The npm package `@dynamicforms/filtering` and the Python package `dynamicforms-filtering` implement the same
[specification](https://github.com/dynamicforms/filtering/blob/main/SPEC.md) and pass the same test vectors: a record
parsed in the browser selects the same rows on the server.

## Installation

TypeScript:

```sh
npm install @dynamicforms/filtering
```

The package root is the core: parser, record validation, built-in operand kinds, descriptions and help. Plugins are
separate entry points:

| Entry point | Provides | Needs |
| --- | --- | --- |
| `@dynamicforms/filtering/memory` | `createMatcher`, `filterRows` | — |
| `@dynamicforms/filtering/vue-grid` | `fieldsFromColumns` | `@dynamicforms/vue-grid`, `@dynamicforms/vuetify-inputs` |
| `@dynamicforms/filtering/vuetify` | `DfFilterInput`, the search input | `vue`, `vuetify`, `@dynamicforms/vuetify-inputs`, `@dynamicforms/vuetify-modal-form-kit`, `@dynamicforms/translatable`, `vue-cached-icon` |
| `@dynamicforms/filtering/vectors` | the test vector runner (Node) | — |
| `@dynamicforms/filtering/locales/<language>.json` | the message catalogue (`en`, `sl`) | — |

Python (3.11 or later):

```sh
pip install dynamicforms-filtering
```

The core, including the in-memory executor `dynamicforms_filtering.memory`, has no dependencies. Other plugins are
extras:

| Extra | Module | Adds |
| --- | --- | --- |
| `adorm` | `dynamicforms_filtering.adorm` | records as adorm `Q` objects |
| `django` | `dynamicforms_filtering.django` | records as Django ORM `Q` objects |
| `fastapi-viewsets` | `dynamicforms_filtering.fastapi_viewsets` | filter query parameters for fastapi-viewsets lists |
| `i18n` | `dynamicforms_filtering.i18n` | a translator for descriptions on vue-i18n-python |
| `icu` | used by `dynamicforms_filtering.memory` | the `locale` collation through PyICU |
| `tzdata` | used by `zoneinfo` | the IANA zone database, for systems without one |

```sh
pip install "dynamicforms-filtering[django,i18n]"
```

## Quick start

A field list says which fields the user may search and how. `walk` is a duration whose bare numbers and row values
are minutes, `transfers` a number:

::: code-group

<<< @/examples/quick-start.ts [TypeScript]

<<< @/examples/quick_start.py [Python]

:::

`parse` never throws for a text: it returns either a record or the first error, with the position of the offending
character (`walk:soon` gives `filtering.invalid_value` at position 5). The record of the example is:

```json
{
  "version": 1,
  "locale": "en-GB",
  "where": {
    "all": [
      {
        "any": [{ "field": "walk", "kind": "duration", "op": "lt", "value": 1800 }],
        "term": { "text": "walk:<30min", "position": 0, "fields": ["walk"] }
      },
      {
        "any": [{ "field": "transfers", "kind": "number", "op": "lte", "value": "1" }],
        "term": { "text": "transfers:<=1", "position": 12, "fields": ["transfers"] }
      }
    ]
  }
}
```

In TypeScript `parse` also writes the runtime time zone into the record as `zone`; pass `zone` to choose another one
or `zone: null` for none. Python has no default zone.

## Next steps

- [Search syntax](./syntax.md): what users type, for the help text of an application.
- [Records](./records.md): the JSON format that travels between client and server.
- [Fields and operand kinds](./fields.md): field definitions and the built-in kinds.
- [Descriptions and translations](./translations.md): descriptions, error texts, help and the message catalogue.
- [Executors](../plugins/memory.md): in memory, Django, adorm and fastapi-viewsets.
- [Extending](./extending.md): own operand kinds, operators and locale conventions.
