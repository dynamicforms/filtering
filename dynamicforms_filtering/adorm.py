"""The adorm executor (FLT-PLG-014, extra `adorm`): a record as an `adorm.Q`.

```python
q = await filter_q(record, FIELDS, {"tags": "tags__name", "recipients": RecipientsBinding()}, model=Message)
rows = [row async for row in Message.objects.filter(q)]
```

Bindings, translators and the semantics are those of `dynamicforms_filtering.database`; a binding's `prepare()` may
be a coroutine function, so a binding can resolve values with its own queries. `model` is the queried model: a
condition on a path that crosses one of its multi-valued relations is an `Exists` subquery of its own (FLT-PLG-013).

Regular expressions, the diacritic folding of `contains` and `eq` (extension `unaccent`) and the time of day of a
date-time column (`PathBinding(source="datetime")`) use PostgreSQL SQL.
"""

import datetime as dt
import inspect

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

try:
    from adorm import DataError, Exists, F, Func, ManyToMany, OuterRef, Q, ReverseForeignKey, Upper, Value
    from adorm.models import get_relations, registry as model_registry
    from adorm.query import Exact, GreaterThan, GreaterThanOrEqual, IContains, LessThan, LessThanOrEqual, Query
except ModuleNotFoundError as missing:
    if missing.name is None or missing.name.split(".")[0] != "adorm":
        raise
    raise ImportError(
        'dynamicforms_filtering.adorm needs the extra "adorm": pip install "dynamicforms-filtering[adorm]"'
    ) from missing

from .database import (
    Backend,
    Binding,
    Bindings,
    BUILT_IN_TRANSLATORS,
    PathBinding,
    Plan,
    Registry,
    TranslationContext,
    Translator,
)
from .errors import error, FilteringError
from .filtering import Fields, Filtering
from .regex import translate

INVALID_REGULAR_EXPRESSION = "2201B"

REGISTRY = Registry(BUILT_IN_TRANSLATORS)
"""The translators `filter_q` uses by default."""

_LOOKUPS = {
    "exact": Exact,
    "gt": GreaterThan,
    "gte": GreaterThanOrEqual,
    "lt": LessThan,
    "lte": LessThanOrEqual,
}


class FilteringWallTime(Func):
    """The wall-clock time of day of a date-time (`timestamptz`) in a time zone: `(<date-time> AT TIME ZONE
    <zone>)::time`."""

    arity = 2
    default_output_type = dt.time
    templates = {"postgresql": "((%(expressions)s)::time)"}
    arg_joiner = " AT TIME ZONE "


class FilteringUnaccent(Func):
    """A text without diacritics: PostgreSQL `UNACCENT` (extension `unaccent`)."""

    arity = 1
    default_output_type = str
    templates = {"postgresql": "UNACCENT(%(expressions)s)"}


def _model_class(model: Any) -> Any:
    return model_registry.get(model) if isinstance(model, str) else model


class AdormBackend(Backend):
    """The ORM operations of the translation on adorm."""

    def q(self, *args: Any, **kwargs: Any) -> Q:
        return Q(*args, **kwargs)

    def regex(self, path: str, pattern: str) -> Q:
        return Q(**{f"{path}__iregex": translate(pattern, "postgres")})

    def unaccented(self, path: str, name: str, value: str) -> Q:
        column, operand = FilteringUnaccent(F(path)), FilteringUnaccent(Value(value))
        lookup = Exact(Upper(column), Upper(operand)) if name == "iexact" else IContains(column, operand)
        # A lookup expression is NULL for a NULL column; the explicit test keeps `not` true for it.
        return Q(**{f"{path}__isnull": False}) & Q(lookup)

    def compare(self, lhs: Any, name: str, value: Any) -> Q:
        return Q(_LOOKUPS[name](lhs, value))

    def wall_time(self, path: str, zone: str) -> Any:
        return FilteringWallTime(F(path), Value(zone))

    def is_many(self, model: Any, path: str) -> bool:
        current = _model_class(model)
        for name in path.split("__"):
            relation = get_relations(current).get(name)
            if relation is None:
                return False
            if isinstance(relation, (ReverseForeignKey, ManyToMany)):
                return True
            current = relation.target_model()
        return False

    def each(self, model: Any, q: Any) -> Q:
        label = model if isinstance(model, str) else model._meta.label
        return Q(Exists(Query(label).filter(pk=OuterRef("pk")).filter(q)))


BACKEND = AdormBackend()


async def filter_q(
    record: dict[str, Any] | None,
    fields: Fields,
    bindings: Bindings | None = None,
    *,
    model: Any,
    filtering: Filtering | None = None,
    registry: Registry | None = None,
    now: dt.datetime | None = None,
) -> Q:
    """The `Q` of the rows `record` selects; `Q()` for a `None` record or `where: null`.

    `bindings` maps field names to a path, a `PathBinding` or an object with `condition()` (and optionally a
    `prepare()`, awaited when it returns an awaitable); a field without a binding is read from the path of its name.
    `model` is the queried adorm model class (`queryset.model`) or its label. `now` (an aware `datetime`, default the
    current time) is the moment relative values count from. Raises `FilteringError` for a record that
    does not validate against `fields` and `unsupported_operator` for a condition without a translator; `ValueError`
    for a binding of a field not in `fields`; `TypeError` for a `None` model."""
    plan = Plan(
        record,
        fields,
        bindings,
        filtering=filtering,
        backend=BACKEND,
        registry=registry or REGISTRY,
        model=model,
        now=now,
    )
    prepared = {}
    for name, prepare, conditions, context in plan.preparations():
        result = prepare(conditions, context)
        prepared[name] = await result if inspect.isawaitable(result) else result
    return plan.q(prepared)


def register(kind: str, op: str, translator: Translator) -> None:
    """Translates conditions of `kind` with `op` by `translator` in `filter_q`'s default registry."""
    REGISTRY.register(kind, op, translator)


@contextmanager
def regex_errors() -> Iterator[None]:
    """Re-raises the database's rejection of a regular expression as `FilteringError` `invalid_regex`; works around
    `await`. On PostgreSQL the failed statement aborts the transaction: run the query in `adorm.atomic()` to continue
    it."""
    try:
        yield
    except DataError as exc:
        if exc.sqlstate != INVALID_REGULAR_EXPRESSION:
            raise
        raise FilteringError(error("invalid_regex")) from exc


__all__ = [
    "BACKEND",
    "REGISTRY",
    "AdormBackend",
    "Binding",
    "FilteringUnaccent",
    "FilteringWallTime",
    "PathBinding",
    "Registry",
    "TranslationContext",
    "filter_q",
    "register",
    "regex_errors",
]
