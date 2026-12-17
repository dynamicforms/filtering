# fastapi-viewsets

`dynamicforms_filtering.fastapi_viewsets` (extra `fastapi-viewsets`) adds filter query parameters to a
[fastapi-viewsets](:fastapi_viewsets:/) list and applies them through the executor that suits the records: adorm and
Django query sets in the database, anything else in memory.

```sh
pip install "dynamicforms-filtering[fastapi-viewsets]"
```

<<< @/examples/journeys_api.py

## Parameters

`filtering_params(fields, *, text=False, filtering=None, name="FilteringParams")` returns a pydantic model for the
filter model of a `ListMixin` viewset:

| Parameter | Meaning |
| --- | --- |
| `filter` | A record as JSON, validated against `fields`. |
| `q` | With `text=True`: filter text, parsed in `locale` and `zone`. |
| `locale` | With `text=True`: BCP 47 tag of the language of `q`; required with `q`. |
| `zone` | With `text=True`: IANA zone of the dates and times in `q`. |

When both `filter` and `q` are sent, a row must satisfy both. Every parameter has an OpenAPI description generated from
the field list: the record format with each field's kinds and record operators and the codes of `choice` fields for
`filter`, the syntax with each field's prefixes, free-text scope and operator forms for `q`, and the fields that need
a zone for `zone`.

The schema of `filter` also carries the fields machine-readably as the extension `x-filtering-fields`
(`schema_fields(fields)`), one entry per field in the order of the list:

```json
{
  "x-filtering-fields": [
    { "name": "title", "kind": "text", "search": true, "options": {} },
    { "name": "walk", "kind": "duration", "search": true, "options": { "unit": "min" } },
    { "name": "genre", "kind": "choice", "search": false, "options": {}, "choices": ["rock", "jazz"] }
  ]
}
```

`name`, `kind`, `search` and `options` are the members of the field definition; a field with the kind `choice` has
its codes as `choices` and `options` without `choices`. Options are JSON values: `filtering_params` raises
`ValueError` naming the field and the option for one that is not. Labels, aliases and choice labels are texts of the
server's language and are not in the extension: a client adds its own with `fieldsFromSchema` (below).

A validation error is a `PydanticCustomError` of type `filtering.<code>` with the error's params, so the viewset answers
a 422 response of fastapi-viewsets (`validation_failed`) with the error under its parameter in `field_errors`: the code
`filtering.<code>`, the error's params and the English error text as `detail`. `filter` that is not JSON is
`filtering.invalid_record`; `q` without `locale` is fastapi-viewsets' `required` on `locale`; an unknown `zone` is
`filtering.unknown_zone` on `zone`.

```json
{
  "detail_code": "fastapi-viewsets.validation_failed",
  "field_errors": {
    "q": [{ "code": "filtering.invalid_value", "params": { "value": "soon", "field": "Walking time" }, "detail": "…" }]
  }
}
```

A field list that is not valid raises `ValueError` when the model is built.

## Applying the filter

`async apply_filtering(query, records, fields, bindings=None, *, value=None, collation="locale", now=None)` returns
`records` narrowed by the records of `query.fltr`:

| `records` | Executor |
| --- | --- |
| adorm `QuerySet` | `dynamicforms_filtering.adorm.filter_q` with `bindings` and `now` |
| Django `QuerySet` | `dynamicforms_filtering.django.filter_q` with `bindings` and `now`, through `sync_to_async` |
| anything else | `dynamicforms_filtering.memory.filter_rows` with `value`, `collation` and `now` |

`now` (an aware `datetime`) is the moment relative values (`+30min`, `-7d`) count from; without it, the time of the
call. The records of `filter` and `q` resolve their relative values from the same moment.

The override of `apply_filter` calls `apply_filtering` and then continues with `super().apply_filter(...)`:
`apply_filtering` marks the `filter` stage applied unless the list has filters of its own (`query.extra_filters`, the
predicate of cursor pagination), which the default stage then applies. Further fields of a model derived from
`filtering_params` are applied by the override.

A `FilteringError` an executor raises while the filter is applied (a condition without a translator) becomes a 422
response on the parameter the record came from. `filtering.collation_unavailable` is a configuration error of the
server, not of the request: the `locale` collation needs PyICU (extra `icu`), so the `FilteringError` propagates and
the viewset answers 500. Install the extra or pass `collation="fold"`. `query.fltr` that is not a model of
`filtering_params` raises `TypeError`.

## Errors while the query runs

A database executor builds the query; the database runs it later, where the viewset reads the records: `take_page` and
`count_records` of a paginated list, the cursor page, `land()` of a plain list (and of a stage that sorts or filters
in memory), `land_lookup` of a lookup. An error the database raises then (a regular expression PostgreSQL refuses,
re-raised by `regex_errors()` of [adorm](./adorm.md) or [Django](./django.md) as `FilteringError` `invalid_regex`) is
outside `apply_filtering`. The context manager `filtering_errors(query)` re-raises a `FilteringError` of its block as
the same 422 response `apply_filtering` gives: the error under the parameter of `query.fltr` it belongs to, with that
parameter's value as `input` of the `RequestValidationError`. `filtering.invalid_regex` belongs to the first record
(`filter`, then `q`) with a `regex` condition, any other error to the first record with conditions.
`filtering.collation_unavailable` and an error of a request without such a record propagate unchanged.

`get_list(context, query)` runs the whole list pipeline of every shape and `get_lookup(context, query)` the whole
lookup pipeline, so a block around each covers every read:

```python
from adorm import atomic
from dynamicforms_filtering.adorm import regex_errors
from dynamicforms_filtering.fastapi_viewsets import apply_filtering, filtering_errors, filtering_params
from fastapi_viewsets.backends.adorm import AdormViewSet
from fastapi_viewsets.mixins import LookupMixin, PaginatedListMixin

Params = filtering_params(FIELDS, text=True)


class JourneyViewSet(AdormViewSet[int, Journey], PaginatedListMixin[Journey, Params], LookupMixin[Params, Journey]):
    async def apply_filter(self, context, query, records):
        records = await apply_filtering(query, records, FIELDS, BINDINGS)
        return await super().apply_filter(context, query, records)

    async def apply_lookup_filter(self, context, query, records):
        return await apply_filtering(query, records, FIELDS, BINDINGS)

    async def get_list(self, context, query):
        with filtering_errors(query), regex_errors():
            async with atomic():
                return await super().get_list(context, query)

    async def get_lookup(self, context, query):
        with filtering_errors(query), regex_errors():
            async with atomic():
                return await super().get_lookup(context, query)
```

`regex_errors()` sits inside `filtering_errors(query)`, so the `FilteringError` it raises reaches `filtering_errors`;
`atomic()` keeps the failed statement from aborting the request's transaction on PostgreSQL. A lookup filtered by
`apply_filtering` takes the model of `filtering_params` as its filter model.

## Client

`@dynamicforms/filtering/fastapi-viewsets` writes the `filter` parameter for a list call of the
[TS client](:fastapi_viewsets:/) of fastapi-viewsets and reads the field list from its schema. It imports nothing from
`@dynamicforms/fastapi-viewsets`.

`filterParams(result)` takes a parse result or a record and returns `{ filter }` with the record in its canonical JSON
form. A parse result with an error, a record with `where: null`, `null` and `undefined` return `{}`, so the list is
not filtered.

```ts
import { parse } from '@dynamicforms/filtering';
import { filterParams } from '@dynamicforms/filtering/fastapi-viewsets';

const result = parse(text, { fields, locale: 'sl' });
const journeys = await api.list({ sort: 'departure:asc', ...filterParams(result) });
```

`fieldsFromSchema(schema, texts)` builds the field list of the client from the `filter` parameter of the
viewset's OpenAPI document (its `/schema` or the application's `openapi.json`), so names, kinds, options and choice
codes come from the server and only the texts are written in the client:

| `texts` member | Meaning |
| --- | --- |
| `label(name)` | The label of a field, in the language the client parses in. Required. |
| `choiceLabel(name, code)` | The label of a choice code; default the code. |
| `aliases(name)` | Further prefixes of a field; default none. |

`schema` is the parameter object (`{ name: 'filter', in: 'query', schema }`) or its `schema`. A definition leaves out
the keys at their default: `search` unless `false`, `options` when the field has none, `aliases` when `aliases` gives
none. `fieldsFromSchema` throws `Error` for a schema without `x-filtering-fields`, for an entry that is not a field of
`schema_fields` (no `name`; `kind` not a name or a list of names; `search` not a boolean; `options` not an object;
`choices` not a list of strings), and, naming the field, for a `label` that is not a non-empty string, a
`choiceLabel` that is not a string and `aliases` that are not a list of non-empty strings.

`filterParamOf(document)` finds that parameter in an OpenAPI document: the `filter` query parameter of the GET
operation whose schema has `x-filtering-fields`, under any path: the paths of a viewset's `/schema` have no
router prefix. It throws `Error` when no operation or more than one has such a parameter (an `openapi.json` with
several filtered viewsets).

A method of the viewset's client reads `/schema` over the client's own transport, with its authentication, and the
list call sends the record the fields parse to:

<<< @/examples/journeys-client.ts#client

<<< @/examples/journeys-client.ts#search

The schema carries kind names, not kinds: the client registers the same extension kinds (and operators) in its
`Filtering` as the server registers in the `Filtering` of `filtering_params`. A field of a kind the client has not
registered makes `parse` throw `Error` ([Registering](../guide/extending.md#registering)).

A label that is vuetify-inputs `RenderContent` (a vue-grid column's label) is reduced to text first, e.g. with
`columnLabelText` of [vue-grid](./vue-grid.md).

A viewset built with `text=True` also takes the text itself: `api.list({ q: text, locale: 'sl', zone })` leaves
parsing to the server, which then answers a text that does not parse with 422 on `q`.
