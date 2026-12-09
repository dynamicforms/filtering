"""The `text` kind (§5.1, FLT-MCH-006, FLT-MCH-007)."""

import unicodedata

from typing import Any

from ..errors import error, ErrorObject
from ..fields import FieldDefinition
from ..fold import fold, fold_marks
from ..regex import check, compile_matcher
from .base import Alternative, BaseKind, compare, Condition, condition, invalid_value, KindContext, MatchContext, Node


def folds_diacritics(field: FieldDefinition | None) -> bool:
    """Whether `contains` and `eq` on `field` ignore diacritics (FLT-MCH-006): unless its option
    `foldDiacritics` is false."""
    return field is None or field.options.get("foldDiacritics") is not False


def fold_text(text: str, locale: str, diacritics: bool) -> str:
    """`fold`, or the diacritic fold `fold_marks` when `diacritics` is True."""
    return fold_marks(text, locale) if diacritics else fold(text, locale)


def text_matches(op: str, operand: str, text: str, locale: str, diacritics: bool, collation: Any) -> bool:
    """Whether `text` satisfies `op operand` with the semantics of the `text` kind; `diacritics` folds diacritics
    marks in `contains` and `eq`."""
    if op == "contains":
        return fold_text(operand, locale, diacritics) in fold_text(text, locale, diacritics)
    if op == "eq":
        return fold_text(operand, locale, diacritics) == fold_text(text, locale, diacritics)
    if op == "regex":
        return compile_matcher(operand).search(unicodedata.normalize("NFC", text))
    return compare(collation.compare(text, operand), op)


class TextKind(BaseKind):
    name = "text"
    syntax = ("plain", "eq", "gt", "gte", "lt", "lte", "range", "regex", "empty")
    operators = ("contains", "eq", "gt", "gte", "lt", "lte", "regex", "empty")
    help = ("contains", "order")
    plain_op = "contains"

    def field_help(self, field: FieldDefinition) -> tuple[str, dict] | None:
        """The help item stating that `field` keeps diacritics significant; None when it folds them."""
        if folds_diacritics(field):
            return None
        return "filtering.help.kinds.text.fieldDiacritics", {"field": field.label}

    def read(self, text: str, _field: FieldDefinition, _context: KindContext) -> Any:
        return text

    def resolve(self, alternative: Alternative, field: FieldDefinition, context: KindContext) -> Node | None:
        if alternative.operator == "regex":
            return condition(field.name, self.name, "regex", alternative.operands[0])
        return super().resolve(alternative, field, context)

    def validate(self, condition: Condition, field: FieldDefinition, context: KindContext) -> ErrorObject | None:
        if condition["op"] == "empty":
            return None
        value = condition["value"]
        if not isinstance(value, str):
            return invalid_value(value, field)
        if condition["op"] == "regex" and not check(value, context.filtering.limits.regex_length):
            return error("invalid_regex")
        return None

    def is_empty(self, value: Any) -> bool:
        return value == ""

    def match(self, condition: Condition, value: Any, context: MatchContext) -> bool:
        if not isinstance(value, str):
            return False
        if condition["op"] == "empty":
            return value == ""
        diacritics = folds_diacritics(context.field)
        return text_matches(condition["op"], condition["value"], value, context.locale, diacritics, context.collation)
