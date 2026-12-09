"""The translation core of the database executors (FLT-PLG-010 to FLT-PLG-013), shared by `dynamicforms_filtering.adorm`
and `dynamicforms_filtering.django`: a record becomes the `Q` of an ORM through a registry of translators keyed by
`(kind, op)`. The ORM is reached only through a `Backend`, so this module imports neither adorm nor Django."""

import datetime as dt
import time

from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass
from decimal import Decimal, localcontext
from typing import Any, Literal, Protocol, runtime_checkable

from .errors import error, FilteringError
from .fields import FieldDefinition
from .filtering import DEFAULT, Fields, Filtering
from .kinds.base import Condition, KindContext
from .kinds.duration import UNITS, whole_seconds
from .kinds.number import number_decimal
from .kinds.relative import (
    epoch_ms,
    is_relative,
    relative_day_bounds,
    relative_instant_bounds,
    relative_time_bounds,
)
from .kinds.text import folds_diacritics
from .periods import date_bounds, day_start, MAX_ORDINAL, time_bounds

Source = Literal["time", "datetime"]
DAY_MS = 86_400_000


@dataclass(frozen=True)
class PathBinding:
    """A field read from one database path (FLT-PLG-010).

    `path` is an ORM field path (`"email"`, `"tags__name"`). `to_db` converts every value compared with the column
    (an instant to a Unix timestamp, a code to a number). `source` is `"datetime"` for a `time` condition on a
    date-time column: the condition then tests the wall-clock time in the record zone. `unit` (`d`, `h`, `min`, `s`)
    is the storage unit of a numeric `duration` column; without it a `duration` column holds intervals."""

    path: str
    to_db: Callable[[Any], Any] | None = None
    source: Source = "time"
    unit: str | None = None

    def __post_init__(self):
        if not isinstance(self.path, str) or not self.path:
            raise ValueError(f"A path binding needs a non-empty path, not {self.path!r}")
        if self.source not in ("time", "datetime"):
            raise ValueError(f"Unknown source {self.source!r}; expected 'time' or 'datetime'")
        if self.unit is not None and self.unit not in UNITS:
            raise ValueError(f"Unknown unit {self.unit!r}; expected one of {sorted(UNITS)}")

    def db(self, value: Any) -> Any:
        """`value` converted by `to_db`."""
        return value if self.to_db is None else self.to_db(value)


@runtime_checkable
class Binding(Protocol):
    """A field read by the application's own code: `condition` returns the `Q` of one condition on the field. It may
    also implement `prepare(conditions, context)` (FLT-PLG-011); its result is `context.prepared` in `condition`."""

    def condition(self, condition: Condition, context: "TranslationContext") -> Any: ...


BindingSpec = str | PathBinding | Binding
Bindings = Mapping[str, BindingSpec]

Translator = Callable[[Condition, PathBinding, "TranslationContext"], Any]
"""Translates one condition on a path binding: returns a `Q`, `True` (every row) or `False` (no row)."""


class Backend:
    """The ORM operations the translation needs. Subclasses implement them for one ORM."""

    regex_dialect = "postgres"

    def q(self, *args: Any, **kwargs: Any) -> Any:
        """The ORM's `Q(*args, **kwargs)`."""
        raise NotImplementedError

    def lookup(self, path: str, name: str, value: Any) -> Any:
        """`Q(<path>__<name>=value)`."""
        return self.q(**{f"{path}__{name}": value})

    def regex(self, path: str, pattern: str) -> Any:
        """The case-insensitive match of the portable regex `pattern` anywhere in the value of `path`."""
        raise NotImplementedError

    def unaccented(self, path: str, name: str, value: str) -> Any:
        """The lookup `name` (`icontains` or `iexact`) of `value` in the value of `path`, both without diacritics
        (FLT-PLG-012)."""
        raise NotImplementedError

    def compare(self, lhs: Any, name: str, value: Any) -> Any:
        """The condition `lhs <name> value` on an expression; `name` is `exact`, `gt`, `gte`, `lt` or `lte`."""
        raise NotImplementedError

    def wall_time(self, path: str, zone: str) -> Any:
        """The expression of the wall-clock time of day in `zone` of the date-time at `path`."""
        raise NotImplementedError

    def instant(self, millis: int, _zone: str) -> Any:
        """The column value of the instant `millis` (epoch milliseconds); the second argument is the record zone."""
        return dt.datetime(1970, 1, 1, tzinfo=dt.UTC) + dt.timedelta(milliseconds=millis)

    def is_many(self, model: Any, path: str) -> bool:
        """Whether `path` on `model` crosses a multi-valued relation."""
        raise NotImplementedError

    def each(self, model: Any, q: Any) -> Any:
        """`q` evaluated on its own for each row of `model` (an `Exists` subquery over the model)."""
        raise NotImplementedError


class Registry:
    """Translators by `(kind, op)` (FLT-PLG-012)."""

    def __init__(self, translators: Mapping[tuple[str, str], Translator] | None = None):
        self._translators: dict[tuple[str, str], Translator] = dict(translators or {})

    def register(self, kind: str, op: str, translator: Translator) -> None:
        """Translates conditions of `kind` with `op` by `translator`; replaces the translator registered before."""
        if not callable(translator):
            raise TypeError("A translator must be callable")
        self._translators[(kind, op)] = translator

    def get(self, kind: str, op: str) -> Translator | None:
        """The translator of `(kind, op)`, or None."""
        return self._translators.get((kind, op))

    def copy(self) -> "Registry":
        """A registry with the same translators."""
        return Registry(self._translators)


@dataclass(frozen=True)
class TranslationContext:
    """What a translator, a binding's `condition` and `prepare` know: the record, the field, its binding, the kind
    context (locale, conventions, zone), the queried model, the result of the binding's `prepare` and the moment
    relative values count from, in epoch milliseconds."""

    record: Mapping[str, Any]
    field: FieldDefinition
    binding: Any
    kind_context: KindContext
    backend: Backend
    registry: Registry
    model: Any = None
    prepared: Any = None
    now: int = 0

    @property
    def locale(self) -> str:
        """The record locale."""
        return self.kind_context.locale

    @property
    def zone(self) -> str | None:
        """The record zone, or None."""
        return self.kind_context.zone

    @property
    def filtering(self) -> Filtering:
        """The `Filtering` instance."""
        return self.kind_context.filtering

    def q(self, *args: Any, **kwargs: Any) -> Any:
        """The ORM's `Q(*args, **kwargs)`."""
        return self.backend.q(*args, **kwargs)

    def nothing(self) -> Any:
        """The `Q` that holds for no row."""
        return self.backend.q(pk__in=[])

    def path_condition(self, condition: Condition, binding: str | PathBinding) -> Any:
        """The `Q` of `condition` read from the path binding `binding`, through the registry; raises `FilteringError`
        `unsupported_operator` when no translator is registered for the condition's kind and op."""
        path = binding if isinstance(binding, PathBinding) else PathBinding(binding)
        translator = self.registry.get(condition["kind"], condition["op"])
        if translator is None:
            raise FilteringError(_unsupported(condition, self.field, None))
        return _to_q(self, _path_result(translator, condition, path, self))


def _unsupported(condition: Condition, field: FieldDefinition, path: str | None) -> Any:
    return error(
        "unsupported_operator", path=None if path is None else f"{path}/op", operator=condition["op"], field=field.label
    )


def _path_result(translator: Translator, condition: Condition, binding: PathBinding, context: TranslationContext):
    result = translator(condition, binding, context)
    if isinstance(result, bool):
        return result
    if context.backend.is_many(context.model, binding.path):
        return context.backend.each(context.model, result)
    return result


def _to_q(context: TranslationContext, result: Any) -> Any:
    if result is True:
        return context.q()
    if result is False:
        return context.nothing()
    return result


# Built-in translators


def _empty_text(_condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
    backend = context.backend
    return backend.lookup(binding.path, "isnull", True) | backend.lookup(binding.path, "exact", "")


def _isnull(_condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
    return context.backend.lookup(binding.path, "isnull", True)


def _lookup(name: str, convert: Callable[[Any], Any] = lambda value: value) -> Translator:
    def translate(condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
        return context.backend.lookup(binding.path, name, binding.db(convert(condition["value"])))

    return translate


def _text_lookup(name: str) -> Translator:
    def translate(condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
        value = binding.db(condition["value"])
        if folds_diacritics(context.field):
            return context.backend.unaccented(binding.path, name, value)
        return context.backend.lookup(binding.path, name, value)

    return translate


def _text_regex(condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
    return context.backend.regex(binding.path, condition["value"])


def _period(op: str, start: Any, end: Any, binding: PathBinding, context: TranslationContext, lhs: Any = None) -> Any:
    """The period condition of FLT-MCH-011 with the bounds `[start, end)`; None is an unbounded end."""
    backend = context.backend
    parts: list[tuple[str, Any]] = []
    if op == "eq":
        parts = [("gte", start), ("lt", end)]
    elif op == "gt":
        if end is None:
            return False
        parts = [("gte", end)]
    elif op == "gte":
        parts = [("gte", start)]
    elif op == "lt":
        if start is None:
            return False
        parts = [("lt", start)]
    elif op == "lte":
        parts = [("lt", end)]
    parts = [(name, value) for name, value in parts if value is not None]
    present = backend.lookup(binding.path, "isnull", False)
    if not parts:
        return present
    if lhs is None:
        result = backend.lookup(binding.path, parts[0][0], binding.db(parts[0][1]))
        for name, value in parts[1:]:
            result &= backend.lookup(binding.path, name, binding.db(value))
        return result
    # A condition on an expression is NULL for a NULL column; the explicit test keeps `not` true for it.
    result = present
    for name, value in parts:
        result &= backend.compare(lhs, name, binding.db(value))
    return result


def _day(ordinal: int) -> dt.date | None:
    return dt.date.fromordinal(ordinal) if 1 <= ordinal <= MAX_ORDINAL else None


def _date(condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
    value = condition["value"]
    if is_relative(value):
        start, end = relative_day_bounds(value, context.now, context.kind_context.zone_info)  # type: ignore[arg-type]
    else:
        start, end = date_bounds(value)
    return _period(condition["op"], _day(start), _day(end), binding, context)


def _datetime(condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
    zone = context.kind_context.zone_info

    def instant(millis: float) -> Any:
        if millis in (float("inf"), float("-inf")):
            return None
        return context.backend.instant(int(millis), context.zone)  # type: ignore[arg-type]

    if is_relative(condition["value"]):
        start, end = relative_instant_bounds(condition["value"], context.now)
        return _period(condition["op"], instant(start), instant(end), binding, context)
    days = date_bounds(condition["value"])
    start, end = (day_start(day, zone) for day in days)  # type: ignore[arg-type]
    return _period(condition["op"], instant(start), instant(end), binding, context)


def _time_of_day(millis: int) -> dt.time | None:
    if millis >= DAY_MS:
        return None
    seconds, rest = divmod(millis, 1000)
    return dt.time(seconds // 3600, seconds // 60 % 60, seconds % 60, rest * 1000)


def _time(condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
    value = condition["value"]
    if is_relative(value):
        start, end = relative_time_bounds(value, context.now, context.kind_context.zone_info)  # type: ignore[arg-type]
    else:
        start, end = time_bounds(value)
    lhs = None
    if binding.source == "datetime":
        lhs = context.backend.wall_time(binding.path, context.zone)  # type: ignore[arg-type]
    return _period(condition["op"], _time_of_day(start), _time_of_day(end), binding, context, lhs)


def _duration_value(seconds: int, binding: PathBinding) -> Any:
    if binding.unit is None:
        return dt.timedelta(seconds=seconds)
    with localcontext() as decimal_context:
        decimal_context.prec = 50
        return Decimal(seconds) / Decimal(UNITS[binding.unit])


def _duration(name: str) -> Translator:
    def translate(condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
        value = binding.db(_duration_value(whole_seconds(condition["value"]), binding))  # type: ignore[arg-type]
        return context.backend.lookup(binding.path, name, value)

    return translate


def _choice_in(condition: Condition, binding: PathBinding, context: TranslationContext) -> Any:
    return context.backend.lookup(binding.path, "in", [binding.db(code) for code in condition["value"]])


_COMPARISONS = {"eq": "exact", "gt": "gt", "gte": "gte", "lt": "lt", "lte": "lte"}


def _built_in() -> dict[tuple[str, str], Translator]:
    translators: dict[tuple[str, str], Translator] = {
        ("text", "contains"): _text_lookup("icontains"),
        ("text", "eq"): _text_lookup("iexact"),
        ("text", "regex"): _text_regex,
        ("text", "empty"): _empty_text,
        ("number", "empty"): _isnull,
        ("date", "empty"): _isnull,
        ("datetime", "empty"): _isnull,
        ("time", "empty"): _isnull,
        ("duration", "empty"): _isnull,
        ("choice", "in"): _choice_in,
        ("choice", "empty"): _empty_text,
    }
    for op, name in _COMPARISONS.items():
        if op != "eq":
            translators[("text", op)] = _lookup(name)
        translators[("number", op)] = _lookup(name, number_decimal)
        translators[("date", op)] = _date
        translators[("datetime", op)] = _datetime
        translators[("time", op)] = _time
        translators[("duration", op)] = _duration(name)
    return translators


BUILT_IN_TRANSLATORS: Mapping[tuple[str, str], Translator] = _built_in()
"""The built-in path translations of FLT-PLG-012."""


# The executor


def _conditions(node: Any, path: str) -> Iterator[tuple[Condition, str]]:
    for key in ("all", "any"):
        if key in node:
            for index, child in enumerate(node[key]):
                yield from _conditions(child, f"{path}/{key}/{index}")
            return
    if "not" in node:
        yield from _conditions(node["not"], f"{path}/not")
        return
    yield node, path


class Plan:
    """A validated record with its fields and bindings: `preparations()` lists the `prepare` calls, `q(prepared)`
    builds the `Q`. Raises `FilteringError` for an invalid record or a condition without a translator, `ValueError`
    for a binding of an unknown field or of an unknown type, `TypeError` for a `None` model."""

    def __init__(
        self,
        record: Mapping[str, Any] | None,
        fields: Fields,
        bindings: Bindings | None,
        *,
        filtering: Filtering | None,
        backend: Backend,
        registry: Registry,
        model: Any,
        now: dt.datetime | None = None,
    ):
        if model is None:
            raise TypeError("The database executors need the queried model (queryset.model)")
        self.filtering = filtering or DEFAULT
        self.backend = backend
        self.registry = registry
        self.model = model
        self.record = record
        self.now = time.time_ns() // 1_000_000 if now is None else epoch_ms(now)
        definitions = self.filtering.fields(fields)
        self.fields = {definition.name: definition for definition in definitions}
        self.bindings = self._bindings(bindings or {})
        self.where = record.get("where") if isinstance(record, Mapping) else None
        if record is None:
            self.kind_context = None
            self.by_field: dict[str, list[Condition]] = {}
            return
        found = self.filtering.validate(record, definitions)
        if found is not None:
            raise FilteringError(found)
        self.kind_context = self.filtering.context(record["locale"], record.get("zone"))
        self.by_field = {}
        if self.where is None:
            return
        for condition, path in _conditions(self.where, "/where"):
            binding = self.bindings[condition["field"]]
            if isinstance(binding, PathBinding) and registry.get(condition["kind"], condition["op"]) is None:
                raise FilteringError(_unsupported(condition, self.fields[condition["field"]], path))
            self.by_field.setdefault(condition["field"], []).append(condition)

    def _bindings(self, bindings: Bindings) -> dict[str, PathBinding | Binding]:
        unknown = set(bindings) - set(self.fields)
        if unknown:
            raise ValueError(f"Bindings of fields not in the field list: {sorted(unknown)}")
        result: dict[str, PathBinding | Binding] = {}
        for name in self.fields:
            spec = bindings.get(name, name)
            if isinstance(spec, str):
                spec = PathBinding(spec)
            elif not isinstance(spec, PathBinding) and not callable(getattr(spec, "condition", None)):
                raise ValueError(f"The binding of {name!r} is neither a path nor an object with condition()")
            result[name] = spec
        return result

    def context(self, name: str, prepared: Any = None) -> TranslationContext:
        """The translation context of the field `name`."""
        return TranslationContext(
            record=self.record,  # type: ignore[arg-type]
            field=self.fields[name],
            binding=self.bindings[name],
            kind_context=self.kind_context,  # type: ignore[arg-type]
            backend=self.backend,
            registry=self.registry,
            model=self.model,
            prepared=prepared,
            now=self.now,
        )

    def preparations(self) -> list[tuple[str, Callable[..., Any], list[Condition], TranslationContext]]:
        """`(field name, prepare, conditions, context)` of every bound field with `prepare` and a condition, in
        field-list order."""
        result = []
        for name, conditions in sorted(self.by_field.items(), key=lambda item: list(self.fields).index(item[0])):
            prepare = getattr(self.bindings[name], "prepare", None)
            if callable(prepare):
                result.append((name, prepare, list(conditions), self.context(name)))
        return result

    def q(self, prepared: Mapping[str, Any] | None = None) -> Any:
        """The `Q` of the record; `prepared` holds the results of `prepare` by field name."""
        if self.where is None:
            return self.backend.q()
        prepared = prepared or {}
        contexts = {name: self.context(name, prepared.get(name)) for name in self.by_field}
        result = self._node(self.where, contexts)
        if result is True:
            return self.backend.q()
        if result is False:
            return self.backend.q(pk__in=[])
        return result

    def _node(self, node: Any, contexts: dict[str, TranslationContext]) -> Any:
        if "all" in node:
            parts = []
            for child in node["all"]:
                part = self._node(child, contexts)
                if part is False:
                    return False
                if part is not True:
                    parts.append(part)
            return _reduce(parts, True, lambda a, b: a & b)
        if "any" in node:
            parts = []
            for child in node["any"]:
                part = self._node(child, contexts)
                if part is True:
                    return True
                if part is not False:
                    parts.append(part)
            return _reduce(parts, False, lambda a, b: a | b)
        if "not" in node:
            part = self._node(node["not"], contexts)
            return (not part) if isinstance(part, bool) else ~part
        context = contexts[node["field"]]
        binding = context.binding
        if isinstance(binding, PathBinding):
            translator = self.registry.get(node["kind"], node["op"])
            return _path_result(translator, node, binding, context)  # type: ignore[arg-type]
        return binding.condition(node, context)


def _reduce(parts: list[Any], empty: bool, combine: Callable[[Any, Any], Any]) -> Any:
    if not parts:
        return empty
    result = parts[0]
    for part in parts[1:]:
        result = combine(result, part)
    return result
