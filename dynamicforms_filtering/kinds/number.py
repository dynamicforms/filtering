"""The `number` kind (§5.2, FLT-OPD-004, FLT-MCH-009)."""

import math
import re

from decimal import Decimal
from typing import Any

from ..fields import FieldDefinition
from .base import BaseKind, compare, Condition, KindContext, MatchContext, sign

_CANONICAL = re.compile(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]*[1-9])?")


def canonical_number(integer: str, fraction: str | None, negative: bool) -> str:
    """The canonical decimal string of a sign, integer digits and fraction digits."""
    integer = integer.lstrip("0") or "0"
    fraction = (fraction or "").rstrip("0")
    text = f"{integer}.{fraction}" if fraction else integer
    return f"-{text}" if negative and text != "0" else text


def read_number(text: str, decimal: str) -> str | None:
    """The canonical decimal string of `text` written with the decimal separator `decimal`, or None."""
    match = re.fullmatch(rf"(-?)([0-9]+)(?:{re.escape(decimal)}([0-9]+))?", text)
    if match is None:
        return None
    return canonical_number(match[2], match[3], bool(match[1]))


class NumberKind(BaseKind):
    name = "number"
    help = ("format", "compare")

    def read(self, text: str, _field: FieldDefinition, context: KindContext) -> Any:
        return read_number(text, context.conventions.decimal)

    def is_value(self, value: Any, _field: FieldDefinition, _context: KindContext) -> bool:
        return isinstance(value, str) and _CANONICAL.fullmatch(value) is not None and value != "-0"

    def format(self, value: Any, context: KindContext) -> str:
        return str(value).replace(".", context.conventions.decimal)

    def match(self, condition: Condition, value: Any, _context: MatchContext) -> bool:
        op = condition["op"]
        if op == "empty" or isinstance(value, bool):
            return False
        if isinstance(value, float):
            if not math.isfinite(value):
                return False
            return compare(sign(value, float(condition["value"])), op)
        if isinstance(value, Decimal):
            if not value.is_finite():
                return False
        elif not isinstance(value, int):
            return False
        return compare(sign(Decimal(value), Decimal(condition["value"])), op)
