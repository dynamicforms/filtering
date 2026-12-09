"""Operand kinds: the contract, the helpers that build kinds and the built-in kinds."""

from .base import (
    Alternative,
    BaseKind,
    Collation,
    Condition,
    condition,
    FoldCollation,
    KindContext,
    MatchContext,
    Node,
    OperandKind,
    period_kind,
    PeriodKind,
    scalar_kind,
    ScalarKind,
)
from .choice import ChoiceKind
from .dates import DateKind, DatetimeKind, TimeKind
from .duration import DurationKind
from .number import NumberKind
from .text import TextKind

BUILT_IN_KINDS: tuple[OperandKind, ...] = (
    TextKind(),
    NumberKind(),
    DateKind(),
    DatetimeKind(),
    TimeKind(),
    DurationKind(),
    ChoiceKind(),
)

__all__ = [
    "BUILT_IN_KINDS",
    "Alternative",
    "BaseKind",
    "ChoiceKind",
    "Collation",
    "Condition",
    "DateKind",
    "DatetimeKind",
    "DurationKind",
    "FoldCollation",
    "KindContext",
    "MatchContext",
    "Node",
    "NumberKind",
    "OperandKind",
    "PeriodKind",
    "ScalarKind",
    "TextKind",
    "TimeKind",
    "condition",
    "period_kind",
    "scalar_kind",
]
