"""The `number` kind (§4.2, FLT-OPD-004, FLT-MCH-009)."""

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


def is_number_value(value: Any) -> bool:
    """Whether `value` is a number value of a record (FLT-OPD-004): a canonical decimal string or a finite JSON
    number (`int`, `float`; not `bool`)."""
    if isinstance(value, str):
        return _CANONICAL.fullmatch(value) is not None and value != "-0"
    if isinstance(value, bool):
        return False
    return isinstance(value, int) or (isinstance(value, float) and math.isfinite(value))


def decimal_text(value: str | int | float) -> str:
    """A number value as a canonical decimal string; a `float` gives the digits of its shortest round-trip form
    (`repr`), without an exponent."""
    if isinstance(value, str):
        return value
    if isinstance(value, int):
        return str(value)
    mantissa, _, exponent = repr(abs(value)).partition("e")
    integer, _, fraction = mantissa.partition(".")
    digits = integer + fraction
    point = len(integer) + int(exponent or "0")
    if point <= 0:
        digits = "0" * (1 - point) + digits
        point = 1
    elif point > len(digits):
        digits += "0" * (point - len(digits))
    return canonical_number(digits[:point], digits[point:], value < 0)


def number_decimal(value: str | int | float) -> Decimal:
    """A number value as a `Decimal`; a `float` as the decimal of `decimal_text`."""
    return Decimal(decimal_text(value))


class NumberKind(BaseKind):
    name = "number"
    help = ("format", "compare")

    def read(self, text: str, _field: FieldDefinition, context: KindContext) -> Any:
        return read_number(text, context.conventions.decimal)

    def is_value(self, value: Any, _field: FieldDefinition, _context: KindContext) -> bool:
        return is_number_value(value)

    def format(self, value: Any, context: KindContext) -> str:
        return decimal_text(value).replace(".", context.conventions.decimal)

    def match(self, condition: Condition, value: Any, _context: MatchContext) -> bool:
        op = condition["op"]
        if op == "empty" or isinstance(value, bool):
            return False
        operand = number_decimal(condition["value"])
        if isinstance(value, float):
            if not math.isfinite(value):
                return False
            return compare(sign(value, float(operand)), op)
        if isinstance(value, Decimal):
            if not value.is_finite():
                return False
        elif not isinstance(value, int):
            return False
        return compare(sign(Decimal(value), operand), op)
