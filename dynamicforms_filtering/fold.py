"""Character classes of the text syntax (§4.1), the case fold (FLT-MCH-005) and the diacritic fold (FLT-MCH-006)."""

import json
import unicodedata

from functools import cache
from importlib.resources import files

WHITESPACE = frozenset("\t\n\v\f\r \x85\xa0                　")
DIGITS = frozenset("0123456789")


def language(locale: str) -> str:
    """The language subtag of `locale`, lower case."""
    return locale.replace("_", "-").split("-", 1)[0].lower()


def fold(text: str, locale: str) -> str:
    """NFC, then the Unicode default lower case; `I` → `ı` and `İ` → `i` first for `tr` and `az`."""
    text = unicodedata.normalize("NFC", text)
    if language(locale) in ("tr", "az"):
        text = text.replace("I", "ı").replace("İ", "i")
    return text.lower()


@cache
def _unaccent_table() -> dict[int, str]:
    data = json.loads((files(__package__) / "data" / "unaccent.json").read_text(encoding="utf-8"))
    return {ord(source): target for source, target in data["rules"].items()}


def unaccent(text: str) -> str:
    """`text` with every code point replaced by the default rules of the PostgreSQL extension `unaccent`
    (`data/unaccent.json`); code points without a rule stay."""
    return text.translate(_unaccent_table())


def fold_marks(text: str, locale: str) -> str:
    """The diacritic fold (FLT-MCH-006): `fold`, `unaccent`, then `fold` of the replacements."""
    return fold(unaccent(fold(text, locale)), locale)
