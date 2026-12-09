"""The `Filtering` instance that holds all configuration (FLT-EXT-001, FLT-EXT-010, FLT-EXT-020, §8)."""

import inspect
import unicodedata

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, fields as dataclass_fields
from typing import Any

from .conventions import is_well_formed, LocaleConventions, lookup, merged_table
from .describe import describe_record, error_text, help_html, help_sections, HelpSection, Translate
from .errors import ErrorObject
from .fields import check_fields, field_list, FieldDefinition
from .fold import WHITESPACE
from .kinds import Alternative, BUILT_IN_KINDS, KindContext, OperandKind
from .parse import parse_text, ParseResult, QUOTES
from .record import validate_record

BUILT_IN_SYNTAX = ("plain", "eq", "gt", "gte", "lt", "lte", "range", "regex", "empty")
# Code points of the built-in syntax (§4): an extension operator symbol contains none of them (FLT-EXT-010).
_SYNTAX_CODE_POINTS = frozenset("!:;/><=.,-") | frozenset(QUOTES) | frozenset(QUOTES.values())

Fields = Iterable[FieldDefinition | Mapping[str, Any]]


@dataclass(frozen=True)
class Limits:
    """Limits of the parser and the validator (§8)."""

    text_length: int = 1000
    conditions: int = 500
    depth: int = 16
    regex_length: int = 200

    @classmethod
    def of(cls, limits: "Limits | Mapping[str, int] | None") -> "Limits":
        """`limits` as `Limits`; a mapping may use the snake_case or the camelCase names."""
        if limits is None:
            return cls()
        if isinstance(limits, Limits):
            return limits
        names = {"textLength": "text_length", "regexLength": "regex_length"}
        values = {names.get(key, key): value for key, value in limits.items()}
        known = {item.name for item in dataclass_fields(cls)}
        if set(values) - known:
            raise ValueError(f"Unknown limits: {sorted(set(values) - known)}")
        for key, value in values.items():
            if isinstance(value, bool) or not isinstance(value, int) or value < 1:
                raise ValueError(f"Limit {key} must be a positive integer: {value!r}")
        return cls(**values)


@dataclass(frozen=True)
class Operator:
    """An extension syntax operator: `name` goes into `OperandKind.syntax`, `symbol` is what the user types."""

    name: str
    symbol: str


def _operator(item: Operator | Mapping[str, str]) -> Operator:
    return item if isinstance(item, Operator) else Operator(name=item["name"], symbol=item["symbol"])


def _check_symbol(operator: Operator) -> None:
    symbol = operator.symbol
    if not isinstance(symbol, str) or not symbol:
        raise ValueError(f"Operator {operator.name!r} has an empty symbol")
    for ch in symbol:
        category = unicodedata.category(ch)
        if ch in WHITESPACE or ch in _SYNTAX_CODE_POINTS or category.startswith("L") or category == "Nd":
            raise ValueError(f"Operator symbol {symbol!r} contains {ch!r}")


def _takes_field(kind: OperandKind) -> bool:
    try:
        inspect.signature(kind.format).bind(None, None, None)
    except (TypeError, ValueError):
        return False
    return True


class Filtering:
    """Kinds, extension operators, locale conventions and limits; every function of the library is bound to one."""

    def __init__(
        self,
        kinds: Iterable[OperandKind] = (),
        operators: Iterable[Operator | Mapping[str, str]] = (),
        locales: Mapping[str, Mapping[str, Any] | LocaleConventions] | None = None,
        limits: Limits | Mapping[str, int] | None = None,
    ):
        self.limits = Limits.of(limits)
        self.operators: dict[str, str] = {}
        for item in operators:
            operator = _operator(item)
            if not isinstance(operator.name, str) or not operator.name or operator.name in BUILT_IN_SYNTAX:
                raise ValueError(f"Invalid operator name: {operator.name!r}")
            if operator.name in self.operators:
                raise ValueError(f"Duplicate operator name: {operator.name!r}")
            _check_symbol(operator)
            if operator.symbol in self.operators.values():
                raise ValueError(f"Duplicate operator symbol: {operator.symbol!r}")
            self.operators[operator.name] = operator.symbol
        self._kinds: dict[str, OperandKind] = {kind.name: kind for kind in BUILT_IN_KINDS}
        self.extension_kind_names: list[str] = []
        for kind in kinds:
            self._register(kind)
        self._table = merged_table(locales)

    def _register(self, kind: OperandKind) -> None:
        name = getattr(kind, "name", None)
        if not isinstance(name, str) or not name:
            raise ValueError(f"Kind without a name: {kind!r}")
        if name in self._kinds:
            raise ValueError(f"Kind name {name!r} is reserved or already registered")
        for method in ("resolve", "validate", "format", "match"):
            if not callable(getattr(kind, method, None)):
                raise ValueError(f"Kind {name!r} has no {method}()")
        for operator in kind.syntax:
            if operator not in BUILT_IN_SYNTAX and operator not in self.operators:
                raise ValueError(f"Kind {name!r} lists the unknown syntax operator {operator!r}")
        self._kinds[name] = kind
        self.extension_kind_names.append(name)

    @property
    def kind_names(self) -> tuple[str, ...]:
        """Names of the registered kinds, built-in first."""
        return tuple(self._kinds)

    def has_kind(self, name: str) -> bool:
        """Whether a kind of this name is registered."""
        return name in self._kinds

    def kind(self, name: str) -> OperandKind:
        """The registered kind `name`; raises `KeyError` for an unknown name."""
        return self._kinds[name]

    def conventions(self, locale: str) -> LocaleConventions:
        """The conventions of `locale` (FLT-LOC-002) with this instance's `locales` merged in."""
        return lookup(locale, self._table)

    def context(self, locale: str, zone: str | None = None) -> KindContext:
        """The kind context of a locale and a zone."""
        return KindContext(locale, self.conventions(locale), zone, self)

    def fields(self, fields: Fields) -> tuple[FieldDefinition, ...]:
        """`fields` as definitions; raises `ValueError` for an invalid field list (FLT-FLD-001)."""
        result = field_list(fields)
        check_fields(result, self._kinds)
        return result

    def parse(self, text: str, fields: Fields, *, locale: str, zone: str | None = None) -> ParseResult:
        """The record of the filter text `text`, or its first error (FLT-TXT-001, FLT-ERR-002)."""
        if not is_well_formed(locale):
            raise ValueError(f"Not a well-formed BCP 47 tag: {locale!r}")
        return parse_text(self, text, self.fields(fields), locale, zone)

    def validate(self, record: Any, fields: Fields) -> ErrorObject | None:
        """The first error of `record` in document order, or None (FLT-ERR-003)."""
        return validate_record(self, record, self.fields(fields))

    def describe(self, record: dict[str, Any], fields: Fields, t: Translate) -> str:
        """The description of `record` in the language of `t` (FLT-DSC-001)."""
        return describe_record(self, record, self.fields(fields), t)

    def error_text(self, error: ErrorObject, t: Translate) -> str:
        """The text of an error (FLT-DSC-007)."""
        return error_text(error, t)

    def help(self, fields: Fields, t: Translate) -> list[HelpSection]:
        """The help sections for `fields` (FLT-DSC-009)."""
        return help_sections(self, self.fields(fields), t)

    def help_html(self, fields: Fields, t: Translate) -> str:
        """`help` as HTML (FLT-DSC-009)."""
        return help_html(self.help(fields, t))

    def format(
        self, kind: str, value: Any, locale: str, *, zone: str | None = None, field: FieldDefinition | None = None
    ) -> str:
        """The canonical value `value` of `kind` as text in `locale` (FLT-DSC-006); `choice` writes the labels of
        `field`'s codes."""
        return self.format_value(kind, value, self.context(locale, zone), field)

    def format_value(self, kind: str, value: Any, context: KindContext, field: FieldDefinition | None = None) -> str:
        """`value` formatted by `kind` in `context`; `field` passed to a kind whose `format` takes it."""
        found = self.kind(kind)
        if field is not None and _takes_field(found):
            return found.format(value, context, field)  # type: ignore[call-arg]
        return found.format(value, context)

    def read(
        self, kind: str, text: str, locale: str, options: Mapping[str, Any] | None = None, zone: str | None = None
    ) -> Any:
        """The canonical value of the operand `text` for `kind` in `locale`, or None when the kind declines it."""
        definition = FieldDefinition(name="value", label="value", kind=kind, options=options or {})
        node = self.kind(kind).resolve(Alternative("plain", (text,), text, 0), definition, self.context(locale, zone))
        return None if node is None or "value" not in node else node["value"]


DEFAULT = Filtering()
