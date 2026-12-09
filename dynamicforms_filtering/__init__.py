"""dynamicforms-filtering - platform-agnostic filter records, a text-to-filter parser and filter executors."""

from importlib.metadata import version
from typing import Any

from .conventions import LocaleConventions
from .describe import HelpSection, Translate
from .errors import ERROR_NAMESPACE, ErrorObject, FilteringError
from .fields import FieldDefinition
from .filtering import DEFAULT, Fields, Filtering, Limits, Operator
from .fold import fold
from .kinds import (
    Alternative,
    BaseKind,
    BUILT_IN_KINDS,
    Collation,
    KindContext,
    MatchContext,
    OperandKind,
    period_kind,
    PeriodKind,
    scalar_kind,
    ScalarKind,
)
from .parse import ParseResult
from .record import ConditionNode, dumps, FilterRecord, TermAnnotation

__version__ = version("dynamicforms-filtering")


def parse(text: str, fields: Fields, *, locale: str, zone: str | None = None) -> ParseResult:
    """The record of the filter text `text`, or its first error (FLT-TXT-001); default instance."""
    return DEFAULT.parse(text, fields, locale=locale, zone=zone)


def validate(record: Any, fields: Fields) -> ErrorObject | None:
    """The first error of `record`, or None (FLT-ERR-003); default instance."""
    return DEFAULT.validate(record, fields)


def describe(record: dict[str, Any], fields: Fields, t: Translate) -> str:
    """The description of `record` in the language of `t` (FLT-DSC-001); default instance."""
    return DEFAULT.describe(record, fields, t)


def error_text(error: ErrorObject, t: Translate) -> str:
    """The text of an error (FLT-DSC-007)."""
    return DEFAULT.error_text(error, t)


def help(fields: Fields, t: Translate) -> list[HelpSection]:  # noqa: A001 - the specified name
    """The help sections for `fields` (FLT-DSC-009); default instance."""
    return DEFAULT.help(fields, t)


def help_html(fields: Fields, t: Translate) -> str:
    """`help` as HTML (FLT-DSC-009); default instance."""
    return DEFAULT.help_html(fields, t)


def format(kind: str, value: Any, locale: str) -> str:  # noqa: A001 - the specified name
    """A canonical value of `kind` as text in `locale` (FLT-DSC-006); default instance."""
    return DEFAULT.format(kind, value, locale)


def conventions(locale: str) -> LocaleConventions:
    """The conventions of `locale` (FLT-LOC-002); default instance."""
    return DEFAULT.conventions(locale)


__all__ = [
    "BUILT_IN_KINDS",
    "DEFAULT",
    "ERROR_NAMESPACE",
    "Alternative",
    "BaseKind",
    "Collation",
    "ConditionNode",
    "ErrorObject",
    "FieldDefinition",
    "FilterRecord",
    "Filtering",
    "FilteringError",
    "HelpSection",
    "KindContext",
    "Limits",
    "LocaleConventions",
    "MatchContext",
    "OperandKind",
    "Operator",
    "ParseResult",
    "PeriodKind",
    "ScalarKind",
    "TermAnnotation",
    "Translate",
    "__version__",
    "conventions",
    "describe",
    "dumps",
    "error_text",
    "fold",
    "format",
    "help",
    "help_html",
    "parse",
    "period_kind",
    "scalar_kind",
    "validate",
]
