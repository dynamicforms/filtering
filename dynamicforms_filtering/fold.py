"""Character classes of the text syntax (§4.1) and the case fold (FLT-MCH-005)."""

import unicodedata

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


def strip_marks(text: str) -> str:
    """`text` in NFD without the code points of general category `M*`."""
    return "".join(ch for ch in unicodedata.normalize("NFD", text) if not unicodedata.category(ch).startswith("M"))


def fold_marks(text: str, locale: str) -> str:
    """`fold` followed by `strip_marks`."""
    return strip_marks(fold(text, locale))
