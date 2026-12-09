"""The in-memory executor (FLT-PLG-002): a record as a predicate over rows, with the semantics of §7.7."""

from collections.abc import Callable, Iterable, Mapping
from typing import Any

from .errors import error, FilteringError
from .fields import FieldDefinition
from .filtering import DEFAULT, Fields, Filtering
from .kinds.base import Collation, FoldCollation, MatchContext, Node

MISSING: Any = object()

Accessor = Callable[[Any, FieldDefinition], Any]


def default_value(row: Any, field: FieldDefinition) -> Any:
    """The row value of `field` (FLT-MCH-002): `row[name]` of a mapping, else the attribute; `MISSING` when absent."""
    if isinstance(row, Mapping):
        return row[field.name] if field.name in row else MISSING
    return getattr(row, field.name, MISSING)


class LocaleCollation:
    """The ICU collator of a locale at primary strength (extra `[icu]`)."""

    name = "locale"

    def __init__(self, locale: str):
        import icu  # noqa: PLC0415 - optional dependency

        self._collator = icu.Collator.createInstance(icu.Locale(locale.replace("-", "_")))
        self._collator.setStrength(icu.Collator.PRIMARY)

    def compare(self, a: str, b: str) -> int:
        return self._collator.compare(a, b)


def _collation(name: "str | Collation", locale: str) -> Collation:
    if not isinstance(name, str):
        return name
    if name == "fold":
        return FoldCollation(locale)
    if name == "locale":
        try:
            return LocaleCollation(locale)
        except ImportError:
            raise FilteringError(error("collation_unavailable", collation=name)) from None
    raise ValueError(f"Unknown collation: {name!r}")


def _is_list(value: Any) -> bool:
    return isinstance(value, (list, tuple))


class _Matcher:
    def __init__(
        self,
        filtering: Filtering,
        record: dict[str, Any],
        fields: tuple[FieldDefinition, ...],
        value: Accessor,
        collation: "str | Collation",
    ):
        self.filtering = filtering
        self.where = record["where"]
        self.fields = {definition.name: definition for definition in fields}
        self.value = value
        locale = record["locale"]
        collation_object = _collation(collation, locale)
        base = filtering.context(locale, record.get("zone"))
        self.contexts = {
            name: MatchContext(
                base.locale, base.conventions, base.zone, filtering, collation=collation_object, field=definition
            )
            for name, definition in self.fields.items()
        }

    def __call__(self, row: Any) -> bool:
        return self.where is None or self.node(self.where, row)

    def node(self, node: Node, row: Any) -> bool:
        if "all" in node:
            return all(self.node(child, row) for child in node["all"])
        if "any" in node:
            return any(self.node(child, row) for child in node["any"])
        if "not" in node:
            return not self.node(node["not"], row)
        return self.condition(node, row)

    def condition(self, condition: dict[str, Any], row: Any) -> bool:
        definition = self.fields[condition["field"]]
        kind = self.filtering.kind(condition["kind"])
        context = self.contexts[definition.name]
        value = self.value(row, definition)
        empty = condition["op"] == "empty"
        if value is None or value is MISSING:
            return empty
        if _is_list(value):
            if empty and not value:
                return True
            return any(self.element(kind, condition, item, context) for item in value)
        return bool(kind.match(condition, value, context))

    @staticmethod
    def element(kind: Any, condition: dict[str, Any], item: Any, context: MatchContext) -> bool:
        if _is_list(item):
            return False
        if item is None:
            return condition["op"] == "empty"
        return bool(kind.match(condition, item, context))


def matcher(
    record: dict[str, Any] | None,
    fields: Fields,
    *,
    value: Accessor | None = None,
    collation: "str | Collation" = "fold",
    filtering: Filtering | None = None,
) -> Callable[[Any], bool]:
    """A predicate that holds for the rows `record` selects; every row for a `None` record. `collation` is `"fold"`,
    `"locale"` or a `Collation`. Raises `FilteringError` for an invalid record and for `"locale"` without PyICU."""
    filtering = filtering or DEFAULT
    if record is None:
        return lambda _row: True
    definitions = filtering.fields(fields)
    found = filtering.validate(record, definitions)
    if found is not None:
        raise FilteringError(found)
    return _Matcher(filtering, record, definitions, value or default_value, collation)


def filter_rows(record: dict[str, Any] | None, fields: Fields, rows: Iterable[Any], **options: Any) -> list[Any]:
    """The rows `record` selects, in their order; every row for a `None` record. `options` as for `matcher`."""
    predicate = matcher(record, fields, **options)
    return [row for row in rows if predicate(row)]
