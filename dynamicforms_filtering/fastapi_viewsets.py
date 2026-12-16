"""The fastapi-viewsets plugin: filter query parameters and their application to a list.

Extra `fastapi-viewsets`. `filtering_params(fields)` is the filter model of a `ListMixin` viewset, `apply_filtering`
the body of its `apply_filter` override:

```python
Params = filtering_params(FIELDS, text=True)

class TrackViewSet(CollectionViewSet[int, Track], ListMixin[Track, Params]):
    async def apply_filter(self, context, query, records):
        records = await apply_filtering(query, records, FIELDS)
        return await super().apply_filter(context, query, records)
```
"""

import datetime as dt
import json
import math
import sys

from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from typing import Any, ClassVar

try:
    from fastapi.exceptions import RequestValidationError
    from fastapi_viewsets.list_query import ListQuery, ListRecords, materialize
    from pydantic import BaseModel, create_model, Field, field_validator, model_validator, PrivateAttr, ValidationError
    from pydantic_core import InitErrorDetails, PydanticCustomError
except ModuleNotFoundError as missing:
    if missing.name is None or missing.name.split(".")[0] not in (
        "fastapi",
        "fastapi_viewsets",
        "pydantic",
        "pydantic_core",
    ):
        raise
    raise ImportError(
        'dynamicforms_filtering.fastapi_viewsets needs the extra "fastapi-viewsets": '
        'pip install "dynamicforms-filtering[fastapi-viewsets]"'
    ) from missing

from .catalogue import simple_translator
from .conventions import is_well_formed
from .describe import error_text
from .errors import error, ErrorObject, FilteringError
from .fields import FieldDefinition
from .filtering import DEFAULT, Fields, Filtering
from .memory import filter_rows
from .periods import zone_info

_ENGLISH = simple_translator("en")

SYNTAX_FORMS = {
    "plain": "`x`",
    "eq": "`=x`",
    "gt": "`>x`",
    "gte": "`>=x`",
    "lt": "`<x`",
    "lte": "`<=x`",
    "range": "`a..b`",
    "regex": "`/re/`",
    "empty": '`=""`',
}
"""The written form of each built-in syntax operator, as the OpenAPI descriptions show it."""


class FilteringParams(BaseModel):
    """Base of the models `filtering_params` builds: the parameters `filter` and, with text, `q`, `locale`, `zone`.

    A validated instance carries its records in `filter_records`; a parameter in error raises a `ValidationError`
    of type `filtering.<code>` at that parameter."""

    filtering_instance: ClassVar[Filtering] = DEFAULT
    filtering_fields: ClassVar[tuple[FieldDefinition, ...]] = ()
    filtering_text: ClassVar[bool] = False

    _records: list[tuple[str, dict[str, Any]]] = PrivateAttr(default_factory=list)

    @field_validator("locale", check_fields=False)
    @classmethod
    def _well_formed_locale(cls, value: str | None) -> str | None:
        if value is not None and not is_well_formed(value):
            raise ValueError("Not a well-formed BCP 47 tag")
        return value

    @property
    def filter_records(self) -> tuple[tuple[str, dict[str, Any]], ...]:
        """The validated records as `(parameter, record)`: `filter` first, then the record parsed from `q`."""
        return tuple(self._records)

    @model_validator(mode="after")
    def _resolve(self) -> "FilteringParams":
        cls = type(self)
        problems: list[InitErrorDetails] = []
        records: list[tuple[str, dict[str, Any]]] = []
        sent = getattr(self, "filter", None)
        if sent is not None:
            found, record = _read_record(cls.filtering_instance, sent, cls.filtering_fields)
            if found is not None:
                problems.append(_details("filter", sent, found))
            else:
                records.append(("filter", record))
        if cls.filtering_text:
            found = _parse_text(self, records)
            if found is not None:
                problems.append(found)
        if problems:
            raise ValidationError.from_exception_data(cls.__name__, problems)
        self._records = records
        return self


def _read_record(
    filtering: Filtering, text: str, fields: tuple[FieldDefinition, ...]
) -> tuple[ErrorObject | None, dict[str, Any]]:
    try:
        record = json.loads(text)
    except (ValueError, RecursionError):
        return error("invalid_record"), {}
    return filtering.validate(record, fields), record


def _parse_text(params: FilteringParams, records: list[tuple[str, dict[str, Any]]]) -> InitErrorDetails | None:
    """Appends the record of `q` to `records`; returns the error of `q`, `locale` or `zone`, or None."""
    cls = type(params)
    text = getattr(params, "q", None)
    locale = getattr(params, "locale", None)
    zone = getattr(params, "zone", None)
    if zone is not None and zone_info(zone) is None:
        return _details("zone", zone, error("unknown_zone", zone=zone))
    if text is None:
        return None
    if locale is None:
        return InitErrorDetails(type="missing", loc=("locale",), input=None)
    result = cls.filtering_instance.parse(text, cls.filtering_fields, locale=locale, zone=zone)
    if result.error is not None:
        return _details("q", text, result.error)
    if result.record["where"] is not None:
        records.append(("q", result.record))
    return None


def _details(parameter: str, value: Any, found: ErrorObject) -> InitErrorDetails:
    return InitErrorDetails(type=_custom_error(found), loc=(parameter,), input=value)


def _custom_error(found: ErrorObject) -> PydanticCustomError:
    """`found` as a pydantic error: its code as the type, its params as the context, the English text as message."""
    message = error_text(found, _ENGLISH).replace("{", "{{").replace("}", "}}")
    return PydanticCustomError(found["code"], message, dict(found["params"]) or None)


def _operator_forms(kind: Any, filtering: Filtering) -> str:
    forms = []
    for operator in kind.syntax:
        if operator in SYNTAX_FORMS:
            forms.append(SYNTAX_FORMS[operator])
        elif operator in filtering.operators:
            forms.append(f"`{filtering.operators[operator]}x`")
    return ", ".join(forms)


def _choices(definition: FieldDefinition) -> str:
    choices = definition.options.get("choices") or ()
    return ", ".join(f"`{choice['value']}` ({choice['label']})" for choice in choices)


def record_description(fields: Fields, filtering: Filtering | None = None) -> str:
    """The OpenAPI description of the `filter` parameter: the record format, then each field's kinds and record
    operators (choice codes for `choice`)."""
    filtering = filtering or DEFAULT
    lines = [
        "Filter record as JSON (`@dynamicforms/filtering` format version 1): "
        '`{"version": 1, "locale": <BCP 47 tag>, "zone": <IANA zone>, "where": <node | null>}`. '
        'A node is a condition `{"field", "kind", "op", "value"}` (no `value` for `op: "empty"`) or a group '
        '`{"all": [<node>, …]}`, `{"any": [<node>, …]}`, `{"not": <node>}`. `zone` is required when a condition has '
        'kind `datetime` or `time`, or a `date` condition has a relative value `{"relative": <seconds>}`. '
        "A record that does not validate answers 422 with the error `filtering.<code>` under `filter`.",
        "",
        "Fields (`field`: label; `kind`: record operators):",
        "",
    ]
    for definition in filtering.fields(fields):
        kinds = "; ".join(
            f"`{name}`: " + ", ".join(f"`{op}`" for op in filtering.kind(name).operators) for name in definition.kinds
        )
        line = f"- `{definition.name}`: {definition.label}; {kinds}"
        if "choice" in definition.kinds:
            line += f"; codes {_choices(definition)}"
        lines.append(line)
    return "\n".join(lines)


def _is_json(value: Any) -> bool:
    if value is None or isinstance(value, (str, bool, int)):
        return True
    if isinstance(value, float):
        return math.isfinite(value)
    if isinstance(value, (list, tuple)):
        return all(_is_json(item) for item in value)
    if isinstance(value, Mapping):
        return all(isinstance(key, str) and _is_json(item) for key, item in value.items())
    return False


def schema_fields(fields: Fields, filtering: Filtering | None = None) -> list[dict[str, Any]]:
    """The fields as the `x-filtering-fields` extension of the `filter` parameter's schema: per field `name`, `kind`,
    `search` and `options`; a field with the kind `choice` has its codes as `choices` and `options` without
    `choices`. Labels, aliases and choice labels are left out. Raises `ValueError` for an option whose value is not a
    JSON value."""
    filtering = filtering or DEFAULT
    described = []
    for definition in filtering.fields(fields):
        for key, value in definition.options.items():
            if not _is_json(value):
                raise ValueError(f"Field {definition.name!r}: the value of option {key!r} is not a JSON value")
        is_choice = "choice" in definition.kinds
        entry: dict[str, Any] = {
            "name": definition.name,
            "kind": definition.kind if isinstance(definition.kind, str) else list(definition.kind),
            "search": definition.search,
            "options": {
                key: value for key, value in definition.options.items() if not (is_choice and key == "choices")
            },
        }
        if is_choice:
            entry["choices"] = [choice["value"] for choice in definition.options["choices"]]
        described.append(entry)
    return described


def text_description(fields: Fields, filtering: Filtering | None = None) -> str:
    """The OpenAPI description of the `q` parameter: the text syntax, then each field's prefixes, kinds and
    operator forms."""
    filtering = filtering or DEFAULT
    lines = [
        "Filter text as a user types it, parsed in `locale` and `zone`. Terms are separated by whitespace and all "
        'must hold; `"…"` quotes a phrase, `;` separates alternatives of a term, `!` negates a term, and '
        "`label:` (a label or alias, or part of one) limits a term to the fields it names. A term without a prefix "
        "searches the fields marked free text. Text that does not parse answers 422 with the error "
        "`filtering.<code>` under `q`.",
        "",
        "Fields (prefixes; kinds: operator forms):",
        "",
    ]
    for definition in filtering.fields(fields):
        prefixes = ", ".join(f"`{prefix}:`" for prefix in (definition.label, *definition.aliases))
        kinds = "; ".join(f"`{name}`: {_operator_forms(filtering.kind(name), filtering)}" for name in definition.kinds)
        scope = "free text" if definition.search else "prefix only"
        line = f"- `{definition.name}` ({prefixes}; {scope}): {kinds}"
        if "choice" in definition.kinds:
            line += f"; choices {_choices(definition)}"
        lines.append(line)
    return "\n".join(lines)


def _zone_description(fields: tuple[FieldDefinition, ...], filtering: Filtering) -> str:
    zoned = [
        f"`{definition.name}`"
        for definition in fields
        if any(getattr(filtering.kind(name), "needs_zone", False) for name in definition.kinds)
    ]
    text = "IANA time zone of the dates and times in `q`."
    dated = [
        f"`{definition.name}`"
        for definition in fields
        if "date" in definition.kinds and f"`{definition.name}`" not in zoned
    ]
    if zoned:
        text += f" Required when `q` has a condition on {', '.join(zoned)}."
    if dated:
        text += f" Required for a relative date (`+1d`, `-7d`) on {', '.join(dated)}."
    if not zoned and not dated:
        text += " None of the fields needs it."
    return text


def filtering_params(
    fields: Fields, *, text: bool = False, filtering: Filtering | None = None, name: str = "FilteringParams"
) -> type[FilteringParams]:
    """The filter model of a viewset: the query parameter `filter` (a record as JSON) and, with `text`,
    `q` (filter text), `locale` and `zone`. Raises `ValueError` for an invalid field list and for an option
    whose value is not a JSON value. The schema of `filter` carries the fields as `x-filtering-fields`
    (`schema_fields`).

    A record or text in error is a `ValidationError` of type `filtering.<code>` with the error's params at its
    parameter; `q` without `locale` is pydantic's `missing` at `locale`."""
    filtering = filtering or DEFAULT
    definitions = filtering.fields(fields)
    parameters: dict[str, Any] = {
        "filter": (
            str | None,
            Field(
                None,
                description=record_description(definitions, filtering),
                json_schema_extra={"x-filtering-fields": schema_fields(definitions, filtering)},
            ),
        ),
    }
    if text:
        parameters["q"] = (str | None, Field(None, description=text_description(definitions, filtering)))
        parameters["locale"] = (
            str | None,
            Field(
                None,
                description="BCP 47 tag of the language of `q`: its number and date forms and the field labels. "
                "Required with `q`.",
            ),
        )
        parameters["zone"] = (str | None, Field(None, description=_zone_description(definitions, filtering)))
    model = create_model(name, __base__=FilteringParams, **parameters)
    model.filtering_instance = filtering
    model.filtering_fields = definitions
    model.filtering_text = text
    return model


def _queryset_kind(records: Any) -> str | None:
    adorm = sys.modules.get("adorm")
    if adorm is not None and isinstance(records, adorm.QuerySet):
        return "adorm"
    django_models = sys.modules.get("django.db.models")
    if django_models is not None and isinstance(records, django_models.QuerySet):
        return "django"
    return None


async def _apply(
    record: dict[str, Any],
    records: ListRecords,
    fields: tuple[FieldDefinition, ...],
    bindings: Mapping[str, Any] | None,
    filtering: Filtering,
    now: dt.datetime,
    memory_options: dict[str, Any],
) -> ListRecords:
    backend = _queryset_kind(records)
    if backend == "adorm":
        from .adorm import filter_q as adorm_filter_q

        q = await adorm_filter_q(record, fields, bindings, model=records.model, filtering=filtering, now=now)
        return records.filter(q)
    if backend == "django":
        from asgiref.sync import sync_to_async

        from .django import filter_q as django_filter_q

        q = await sync_to_async(django_filter_q)(
            record, fields, bindings, model=records.model, filtering=filtering, now=now
        )
        return records.filter(q)
    return filter_rows(record, fields, await materialize(records), filtering=filtering, now=now, **memory_options)


async def apply_filtering(
    query: ListQuery,
    records: ListRecords,
    fields: Fields,
    bindings: Mapping[str, Any] | None = None,
    *,
    value: Callable[[Any, FieldDefinition], Any] | None = None,
    collation: Any = "locale",
    now: dt.datetime | None = None,
) -> ListRecords:
    """`records` narrowed by the records of `query.fltr`, through the backend of `records`: an adorm
    query set (`dynamicforms_filtering.adorm`), a Django query set (`dynamicforms_filtering.django`), otherwise the
    in-memory executor with `value` and `collation`. `bindings` go to the database executors. `now` (an aware
    `datetime`, default the time of the call) is the moment relative values count from, one for every record of the
    request.

    Marks the `filter` stage applied, unless the pipeline has its own filters (`query.extra_filters`, the cursor
    predicate): those are left to the default stage, so the override continues with `super().apply_filter`. Other
    fields of a model derived from `filtering_params` are the override's to apply. A `FilteringError` of an executor
    is a `RequestValidationError` at the parameter the record came from, except `collation_unavailable`: a server
    without PyICU and the `locale` collation is a configuration error, raised as the `FilteringError` itself (500)."""
    params = query.fltr
    if params is not None and not isinstance(params, FilteringParams):
        raise TypeError(f"query.fltr is not a filtering_params model: {type(params).__name__}")
    if params is not None:
        filtering = type(params).filtering_instance
        definitions = filtering.fields(fields)
        moment = dt.datetime.now(dt.UTC) if now is None else now
        memory_options = {"collation": collation, "value": value}
        for parameter, record in params.filter_records:
            try:
                records = await _apply(record, records, definitions, bindings, filtering, moment, memory_options)
            except FilteringError as failure:
                if failure.error["code"] == "filtering.collation_unavailable":
                    raise
                raise RequestValidationError([_request_error(parameter, getattr(params, parameter), failure)]) from None
    if not query.extra_filters:
        query.mark_applied("filter")
    return records


def _has_regex(node: Any) -> bool:
    if "field" in node:
        return node.get("op") == "regex"
    if "not" in node:
        return _has_regex(node["not"])
    return any(_has_regex(child) for child in node.get("all", node.get("any", ())))


def _error_parameter(params: FilteringParams, found: ErrorObject) -> str | None:
    """The parameter of the first record with a `regex` condition for `invalid_regex`, else of the first record with
    conditions."""
    records = [(parameter, record["where"]) for parameter, record in params.filter_records if record["where"]]
    if found["code"] == "filtering.invalid_regex":
        for parameter, where in records:
            if _has_regex(where):
                return parameter
    return records[0][0] if records else None


@contextmanager
def filtering_errors(query: ListQuery) -> Iterator[None]:
    """Re-raises a `FilteringError` of the block as a 422 `RequestValidationError` at a parameter of `query.fltr`,
    with that parameter's value as input: `invalid_regex` at the first record with a `regex` condition, any other code
    at the first record with conditions. `collation_unavailable` and an error without such a record propagate."""
    try:
        yield
    except FilteringError as failure:
        params = query.fltr
        if not isinstance(params, FilteringParams) or failure.error["code"] == "filtering.collation_unavailable":
            raise
        parameter = _error_parameter(params, failure.error)
        if parameter is None:
            raise
        raise RequestValidationError([_request_error(parameter, getattr(params, parameter), failure)]) from None


def _request_error(parameter: str, value: Any, failure: FilteringError) -> dict[str, Any]:
    found = failure.error
    return {
        "type": found["code"],
        "loc": ("query", parameter),
        "msg": error_text(found, _ENGLISH),
        "input": value,
        "ctx": dict(found["params"]),
    }
