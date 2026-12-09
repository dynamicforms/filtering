"""The operand kind contract (FLT-EXT-002) and the helpers that build kinds (FLT-EXT-006)."""

import json

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol, runtime_checkable, TYPE_CHECKING, TypeVar
from zoneinfo import ZoneInfo

from ..conventions import LocaleConventions
from ..errors import error, ErrorObject
from ..fields import FieldDefinition
from ..fold import fold
from ..periods import zone_info

if TYPE_CHECKING:
    from ..filtering import Filtering

V = TypeVar("V")
Node = dict[str, Any]
Condition = dict[str, Any]

ABSENT: Any = object()
COMPARISONS = ("gt", "gte", "lt", "lte")


@dataclass(frozen=True)
class Alternative:
    """One operand with its syntax operator; `operands` has one entry, two for `range` (None for a missing end),
    none for `empty`."""

    operator: str
    operands: tuple[str | None, ...]
    text: str
    position: int


@dataclass(frozen=True)
class KindContext:
    """The record locale and its conventions, the record zone and the `Filtering` instance."""

    locale: str
    conventions: LocaleConventions
    zone: str | None
    filtering: "Filtering"

    @property
    def zone_info(self) -> ZoneInfo | None:
        """The record zone, or None without one."""
        return None if self.zone is None else zone_info(self.zone)


class Collation(Protocol):
    """Order of text values: `compare` returns a negative number, zero or a positive number."""

    name: str

    def compare(self, a: str, b: str) -> int: ...


class FoldCollation:
    """The `fold` collation (FLT-MCH-008): folded texts compared code point by code point."""

    name = "fold"

    def __init__(self, locale: str):
        self.locale = locale

    def compare(self, a: str, b: str) -> int:
        a, b = fold(a, self.locale), fold(b, self.locale)
        return (a > b) - (a < b)


@dataclass(frozen=True)
class MatchContext(KindContext):
    """A `KindContext` with the executor's collation, the definition of the field the condition names and the moment
    of filtering in epoch milliseconds (None: the current time)."""

    collation: Collation
    field: FieldDefinition | None = None
    now: int | None = None


@runtime_checkable
class OperandKind(Protocol):
    """A type of value: its text forms, canonical value, operators and matching rules."""

    name: str
    syntax: tuple[str, ...]
    operators: tuple[str, ...]
    needs_zone: bool
    help: tuple[str, ...]

    def resolve(self, alternative: Alternative, field: FieldDefinition, context: KindContext) -> Node | None: ...

    def validate(self, condition: Condition, field: FieldDefinition, context: KindContext) -> ErrorObject | None: ...

    def format(self, value: Any, context: KindContext) -> str: ...

    def match(self, condition: Condition, value: Any, context: MatchContext) -> bool: ...

    def describe(
        self, condition: Condition, field: FieldDefinition, context: KindContext
    ) -> tuple[str, dict] | None: ...


def condition(field: str, kind: str, op: str, value: Any = ABSENT) -> Condition:
    """A condition with the keys in record order; `value` left out when absent."""
    result: Condition = {"field": field, "kind": kind, "op": op}
    if value is not ABSENT:
        result["value"] = value
    return result


def compare(order: int, op: str) -> bool:
    """Whether `order` (sign of row value minus operand) satisfies the comparison `op`; `eq` for zero."""
    if op == "eq":
        return order == 0
    if op == "gt":
        return order > 0
    if op == "gte":
        return order >= 0
    if op == "lt":
        return order < 0
    if op == "lte":
        return order <= 0
    return False


def sign(a: Any, b: Any) -> int:
    """-1, 0 or 1 as `a` is below, equal to or above `b`."""
    return (a > b) - (a < b)


def display_value(value: Any) -> str:
    """A value as the `value` parameter of an error: a string as it is, any other value as compact JSON."""
    if isinstance(value, str):
        return value
    if value is ABSENT:
        return "undefined"
    try:
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)
    except RecursionError:
        return _deep_json(value)


def _deep_json(value: Any) -> str:
    """Compact JSON of `value` built without recursion, for values nested deeper than the recursion limit."""
    parts: list[str] = []
    pending: list[tuple[bool, Any]] = [(False, value)]
    while pending:
        literal, item = pending.pop()
        if literal:
            parts.append(item)
        elif isinstance(item, (list, tuple)):
            pending.append((True, "]"))
            for index in reversed(range(len(item))):
                pending.append((False, item[index]))
                if index:
                    pending.append((True, ","))
            pending.append((True, "["))
        elif isinstance(item, dict):
            pending.append((True, "}"))
            entries = list(item.items())
            for index in reversed(range(len(entries))):
                key, child = entries[index]
                pending.append((False, child))
                pending.append((True, json.dumps(str(key), ensure_ascii=False) + ":"))
                if index:
                    pending.append((True, ","))
            pending.append((True, "{"))
        else:
            parts.append(json.dumps(item, ensure_ascii=False, default=str))
    return "".join(parts)


def invalid_value(value: Any, field: FieldDefinition) -> ErrorObject:
    """The `invalid_value` error of a value of a field."""
    return error("invalid_value", value=display_value(value), field=field.label)


class BaseKind:
    """A kind whose syntax operators map one-to-one to record operators, `plain` to `plain_op`, a range to `gte` and
    `lte`. Subclasses implement `read`, `is_value` and `match`."""

    name: str = ""
    syntax: tuple[str, ...] = ("plain", "eq", "gt", "gte", "lt", "lte", "range", "empty")
    operators: tuple[str, ...] = ("eq", "gt", "gte", "lt", "lte", "empty")
    needs_zone: bool = False
    help: tuple[str, ...] = ()
    help_section: str | None = None
    plain_op: str = "eq"

    def read(self, text: str, field: FieldDefinition, context: KindContext) -> Any:
        """The canonical value of the operand `text`, or None when it is not a value of the kind."""
        raise NotImplementedError

    def is_value(self, value: Any, field: FieldDefinition, context: KindContext) -> bool:
        """Whether `value` is canonical for the kind."""
        try:
            return self.read(self.format(value, context), field, context) == value
        except (TypeError, ValueError, AttributeError):
            return False

    def resolve(self, alternative: Alternative, field: FieldDefinition, context: KindContext) -> Node | None:
        op = alternative.operator
        if op == "empty":
            return condition(field.name, self.name, "empty")
        if op == "range":
            nodes = []
            for bound, operand in zip(("gte", "lte"), alternative.operands, strict=True):
                if operand is None:
                    continue
                value = self.read(operand, field, context)
                if value is None:
                    return None
                nodes.append(condition(field.name, self.name, bound, value))
            if not nodes:
                return None
            return nodes[0] if len(nodes) == 1 else {"all": nodes}
        value = self.read(alternative.operands[0], field, context)  # type: ignore[arg-type]
        if value is None:
            return None
        return condition(field.name, self.name, self.plain_op if op == "plain" else op, value)

    def validate(self, condition: Condition, field: FieldDefinition, context: KindContext) -> ErrorObject | None:
        if condition["op"] == "empty":
            return None
        if not self.is_value(condition.get("value", ABSENT), field, context):
            return invalid_value(condition.get("value", ABSENT), field)
        return None

    def format(self, value: Any, _context: KindContext) -> str:
        return str(value)

    def is_empty(self, _value: Any) -> bool:
        """Whether a row value that is neither null nor a list counts as empty (FLT-MCH-016)."""
        return False

    def match(self, condition: Condition, value: Any, context: MatchContext) -> bool:
        raise NotImplementedError

    def describe(
        self, _condition: Condition, _field: FieldDefinition, _context: KindContext
    ) -> tuple[str, dict] | None:
        return None


class ScalarKind(BaseKind):
    """A kind of point values with an order: `key` orders canonical values, `row` reads row values."""

    def key(self, value: Any, _context: KindContext) -> Any:
        return value

    def row(self, value: Any, context: MatchContext) -> Any:
        """The comparable key of a row value, or None when the kind does not read it."""
        raise NotImplementedError

    def match(self, condition: Condition, value: Any, context: MatchContext) -> bool:
        if condition["op"] == "empty":
            return self.is_empty(value)
        point = self.row(value, context)
        if point is None:
            return False
        return compare(sign(point, self.key(condition["value"], context)), condition["op"])


class PeriodKind(BaseKind):
    """A kind whose values denote half-open periods `[s, e)` (FLT-MCH-011)."""

    def bounds(self, value: Any, context: KindContext) -> tuple[Any, Any]:
        raise NotImplementedError

    def row(self, value: Any, context: MatchContext) -> Any:
        """The point of a row value, comparable with the bounds, or None when the kind does not read it."""
        raise NotImplementedError

    def match(self, condition: Condition, value: Any, context: MatchContext) -> bool:
        op = condition["op"]
        if op == "empty":
            return self.is_empty(value)
        point = self.row(value, context)
        if point is None:
            return False
        start, end = self.bounds(condition["value"], context)
        if op == "eq":
            return start <= point < end
        if op == "gt":
            return point >= end
        if op == "gte":
            return point >= start
        if op == "lt":
            return point < start
        if op == "lte":
            return point < end
        return False


Read = Callable[[str, FieldDefinition, KindContext], Any]
Format = Callable[[Any, KindContext], str]
IsValue = Callable[[Any, FieldDefinition, KindContext], bool]


class _Built:
    def __init__(self, name, read, row, format_, is_value, needs_zone, help_):
        self.name = name
        self.needs_zone = needs_zone
        self.help = tuple(help_)
        self._read, self._row, self._format, self._is_value = read, row, format_, is_value

    def read(self, text, field, context):
        return self._read(text, field, context)

    def row(self, value, context):
        return self._row(value, context)

    def format(self, value, context):
        return str(value) if self._format is None else self._format(value, context)

    def is_value(self, value, field, context):
        if self._is_value is None:
            return BaseKind.is_value(self, value, field, context)  # type: ignore[arg-type]
        return self._is_value(value, field, context)


class _ScalarKind(_Built, ScalarKind):
    def __init__(self, name, read, key, row, format_, is_value, needs_zone, help_):
        super().__init__(name, read, row, format_, is_value, needs_zone, help_)
        self._key = key

    def key(self, value, context):
        return self._key(value, context)


class _PeriodKind(_Built, PeriodKind):
    def __init__(self, name, read, bounds, row, format_, is_value, needs_zone, help_):
        super().__init__(name, read, row, format_, is_value, needs_zone, help_)
        self._bounds = bounds

    def bounds(self, value, context):
        return self._bounds(value, context)


def scalar_kind(
    name: str,
    *,
    read: Read,
    key: Callable[[Any, KindContext], Any],
    row: Callable[[Any, MatchContext], Any],
    format: Format | None = None,  # noqa: A002 - the contract's name
    is_value: IsValue | None = None,
    needs_zone: bool = False,
    help: tuple[str, ...] = (),  # noqa: A002 - the contract's name
) -> ScalarKind:
    """A kind of ordered point values: plain and `=` → `eq`, comparisons, range and `empty` (§5.2).

    `read(text, field, context)` returns the canonical value of an operand or None; `key(value, context)` orders
    canonical values; `row(value, context)` returns the key of a row value or None for a value the kind does not read;
    `format(value, context)` writes a canonical value as text (default `str`); `is_value(value, field, context)`
    checks a canonical value (default: `format` then `read` gives the value back).
    """
    return _ScalarKind(name, read, key, row, format, is_value, needs_zone, help)


def period_kind(
    name: str,
    *,
    read: Read,
    bounds: Callable[[Any, KindContext], tuple[Any, Any]],
    row: Callable[[Any, MatchContext], Any],
    format: Format | None = None,  # noqa: A002 - the contract's name
    is_value: IsValue | None = None,
    needs_zone: bool = False,
    help: tuple[str, ...] = (),  # noqa: A002 - the contract's name
) -> PeriodKind:
    """A kind of period values with the semantics of FLT-MCH-011: `bounds(value, context)` returns `[s, e)`, `row`
    the point of a row value comparable with them; the other arguments as for `scalar_kind`."""
    return _PeriodKind(name, read, bounds, row, format, is_value, needs_zone, help)
