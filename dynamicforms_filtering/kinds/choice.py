"""The `choice` kind (§4.6, FLT-MCH-015, FLT-OPD-007)."""

from typing import Any

from ..errors import ErrorObject
from ..fields import FieldDefinition
from .base import (
    Alternative,
    BaseKind,
    Condition,
    condition,
    FoldCollation,
    invalid_value,
    KindContext,
    MatchContext,
    Node,
)
from .text import folds_diacritics, text_matches

_RECORD_OPS = {"plain": "contains", "eq": "eq", "gt": "gt", "gte": "gte", "lt": "lt", "lte": "lte", "regex": "regex"}


def choice_list(field: FieldDefinition | None) -> list[dict[str, Any]]:
    """The `choices` option of a field; empty when it has none."""
    found = field.options.get("choices") if field is not None else None
    return list(found) if isinstance(found, (list, tuple)) else []


class ChoiceKind(BaseKind):
    """Codes chosen by label: `in` with the codes whose label matches with `text` semantics, in `choices` order."""

    name = "choice"
    syntax = ("plain", "eq", "gt", "gte", "lt", "lte", "range", "regex", "empty")
    operators = ("in", "empty")
    help = ("labels",)

    def _label_matches(self, alternative: Alternative, label: str, field: FieldDefinition, context: KindContext):
        diacritics = folds_diacritics(field)
        collation = FoldCollation(context.locale)
        if alternative.operator == "range":
            low, high = alternative.operands
            return all(
                operand is None or text_matches(op, operand, label, context.locale, diacritics, collation)
                for op, operand in (("gte", low), ("lte", high))
            )
        op = _RECORD_OPS[alternative.operator]
        return text_matches(op, alternative.operands[0], label, context.locale, diacritics, collation)  # type: ignore[arg-type]

    def resolve(self, alternative: Alternative, field: FieldDefinition, context: KindContext) -> Node | None:
        if alternative.operator == "empty":
            return condition(field.name, self.name, "empty")
        codes = [
            choice["value"]
            for choice in choice_list(field)
            if self._label_matches(alternative, choice["label"], field, context)
        ]
        return condition(field.name, self.name, "in", codes) if codes else None

    def validate(self, condition: Condition, field: FieldDefinition, _context: KindContext) -> ErrorObject | None:
        if condition["op"] == "empty":
            return None
        value = condition.get("value")
        if not isinstance(value, list) or not value or not all(isinstance(code, str) for code in value):
            return invalid_value(value, field)
        known = {choice["value"] for choice in choice_list(field)}
        unknown = next((code for code in value if code not in known), None)
        if unknown is not None:
            return invalid_value(unknown, field)
        if len(set(value)) != len(value):
            return invalid_value(value, field)
        return None

    def format(self, value: Any, _context: KindContext, field: FieldDefinition | None = None) -> str:
        labels = {choice["value"]: choice["label"] for choice in choice_list(field)}
        return ";".join(labels.get(code, code) for code in value) if isinstance(value, list) else str(value)

    def is_empty(self, value: Any) -> bool:
        return value == ""

    def match(self, condition: Condition, value: Any, _context: MatchContext) -> bool:
        if isinstance(value, bool) or not isinstance(value, (str, int)):
            return False
        if condition["op"] == "empty":
            return value == ""
        if condition["op"] != "in":
            return False
        return (value if isinstance(value, str) else str(value)) in condition["value"]
