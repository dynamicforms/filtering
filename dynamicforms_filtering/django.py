"""The Django ORM executor (FLT-PLG-014, extra `django`): a record as a `django.db.models.Q`.

```python
q = filter_q(record, FIELDS, {"tags": "tags__name", "sent_at": PathBinding("sent_at", to_db=epoch)}, model=Message)
Message.objects.filter(q)
```

Bindings, translators and the semantics are those of `dynamicforms_filtering.database`. `model` is the queried model:
a condition on a path that crosses one of its multi-valued relations is an `Exists` subquery of its own (FLT-PLG-013).

Regular expressions and the diacritic folding of `contains` and `eq` run on PostgreSQL and SQLite; on other databases
such a condition raises `NotSupportedError`. On PostgreSQL the folding needs the extension `unaccent`.
"""

import copy
import datetime as dt
import inspect

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any
from zoneinfo import ZoneInfo

try:
    from django.conf import settings
    from django.core.exceptions import FieldDoesNotExist
    from django.db import DataError, NotSupportedError
    from django.db.models import Exists, F, Func, OuterRef, Q, TextField, Value
    from django.db.models.functions import TruncTime, Upper
    from django.db.models.lookups import (
        Exact,
        GreaterThan,
        GreaterThanOrEqual,
        IContains,
        IRegex,
        LessThan,
        LessThanOrEqual,
    )
except ModuleNotFoundError as missing:
    if missing.name is None or missing.name.split(".")[0] != "django":
        raise
    raise ImportError(
        'dynamicforms_filtering.django needs the extra "django": pip install "dynamicforms-filtering[django]"'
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
from .fold import strip_marks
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


REGEX_DIALECTS = {"postgresql": "postgres", "sqlite": "python"}
"""The regex dialect (FLT-OPR-006) of each database vendor that runs `regex` conditions."""


class PortableIRegex(IRegex):
    """`iregex` with a pattern of the portable subset (FLT-OPR-005), translated for the database it runs on. Raises
    `NotSupportedError` on a vendor not in `REGEX_DIALECTS`."""

    def as_sql(self, compiler: Any, connection: Any) -> Any:
        dialect = REGEX_DIALECTS.get(connection.vendor)
        if dialect is None:
            raise NotSupportedError(
                f"Filtering runs regex conditions on PostgreSQL and SQLite, not on {connection.vendor}"
            )
        translated = copy.copy(self)
        translated.rhs = translate(self.rhs, dialect)
        return super(PortableIRegex, translated).as_sql(compiler, connection)


SQLITE_UNACCENT = "FILTERING_UNACCENT"
"""The SQLite function `Unaccent` registers on the connection it compiles for."""


def _sqlite_unaccent(text: Any) -> Any:
    return strip_marks(text) if isinstance(text, str) else text


class Unaccent(Func):
    """A text without diacritics: PostgreSQL `UNACCENT` (extension `unaccent`); on SQLite a function that removes the
    combining marks of FLT-MCH-006. Raises `NotSupportedError` on other databases."""

    function = "UNACCENT"
    output_field = TextField()

    def as_sql(self, compiler: Any, connection: Any, **extra: Any) -> Any:
        if connection.vendor != "postgresql":
            raise NotSupportedError(f"Filtering folds diacritics on PostgreSQL and SQLite, not on {connection.vendor}")
        return super().as_sql(compiler, connection, **extra)

    def as_sqlite(self, compiler: Any, connection: Any, **extra: Any) -> Any:
        connection.ensure_connection()
        connection.connection.create_function(SQLITE_UNACCENT, 1, _sqlite_unaccent, deterministic=True)
        return super().as_sql(compiler, connection, function=SQLITE_UNACCENT, **extra)


class DjangoBackend(Backend):
    """The ORM operations of the translation on Django."""

    def q(self, *args: Any, **kwargs: Any) -> Q:
        return Q(*args, **kwargs)

    def regex(self, path: str, pattern: str) -> Q:
        # A lookup expression is NULL for a NULL column; the explicit test keeps `not` true for it.
        return Q(**{f"{path}__isnull": False}) & Q(PortableIRegex(F(path), pattern))

    def unaccented(self, path: str, name: str, value: str) -> Q:
        column, operand = Unaccent(F(path)), Unaccent(Value(value, output_field=TextField()))
        if name == "iexact":
            lookup = Exact(Upper(column), Upper(operand))
        else:
            lookup = IContains(column, operand)
        # A lookup expression is NULL for a NULL column; the explicit test keeps `not` true for it.
        return Q(**{f"{path}__isnull": False}) & Q(lookup)

    def compare(self, lhs: Any, name: str, value: Any) -> Q:
        return Q(_LOOKUPS[name](lhs, value))

    def wall_time(self, path: str, zone: str) -> Any:
        return TruncTime(path, tzinfo=ZoneInfo(zone))

    def instant(self, millis: int, zone: str) -> Any:
        value = super().instant(millis, zone)
        if settings.USE_TZ:
            return value
        return value.astimezone(ZoneInfo(zone)).replace(tzinfo=None)

    def is_many(self, model: Any, path: str) -> bool:
        current = model
        for name in path.split("__"):
            try:
                field = current._meta.get_field(name)
            except FieldDoesNotExist:
                return False
            if not field.is_relation:
                return False
            if field.many_to_many or field.one_to_many:
                return True
            current = field.related_model
        return False

    def each(self, model: Any, q: Any) -> Q:
        return Q(Exists(model._base_manager.filter(pk=OuterRef("pk")).filter(q)))


BACKEND = DjangoBackend()


def filter_q(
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
    synchronous `prepare()`); a field without a binding is read from the path of its name. `model` is the queried
    model class (`queryset.model`). `now` (an aware `datetime`, default the current time) is the moment relative
    values count from. Raises `FilteringError` for a record that does not validate against `fields` and
    `unsupported_operator` for a condition without a translator; `ValueError` for a binding of a field not in
    `fields`; `TypeError` for a `None` model or an asynchronous `prepare()`."""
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
        if inspect.isawaitable(result):
            if inspect.iscoroutine(result):
                result.close()
            raise TypeError(f"The binding of {name!r} has an asynchronous prepare(); the Django executor calls it sync")
        prepared[name] = result
    return plan.q(prepared)


def register(kind: str, op: str, translator: Translator) -> None:
    """Translates conditions of `kind` with `op` by `translator` in `filter_q`'s default registry."""
    REGISTRY.register(kind, op, translator)


def _sqlstate(exc: BaseException) -> str | None:
    cause = exc.__cause__
    return getattr(cause, "sqlstate", None) or getattr(cause, "pgcode", None)


@contextmanager
def regex_errors() -> Iterator[None]:
    """Re-raises the database's rejection of a regular expression as `FilteringError` `invalid_regex`. On PostgreSQL
    the failed statement aborts the transaction: run the query in a savepoint (`atomic()`) to continue it."""
    try:
        yield
    except DataError as exc:
        if _sqlstate(exc) != INVALID_REGULAR_EXPRESSION:
            raise
        raise FilteringError(error("invalid_regex")) from exc


__all__ = [
    "BACKEND",
    "REGISTRY",
    "Binding",
    "DjangoBackend",
    "PathBinding",
    "PortableIRegex",
    "REGEX_DIALECTS",
    "Registry",
    "TranslationContext",
    "Unaccent",
    "filter_q",
    "register",
    "regex_errors",
]
