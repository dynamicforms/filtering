"""The shipped message catalogue (FLT-DSC-008) and a renderer of its `{name}` placeholders."""

import json
import re

from collections.abc import Callable, Mapping
from functools import cache
from importlib.resources import files
from typing import Any

from .fold import language

LANGUAGES = ("en", "sl")
FALLBACK = "en"

_PLACEHOLDER = re.compile(r"\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}")


@cache
def _load(name: str) -> dict[str, Any]:
    return json.loads((files(__package__) / "data" / "locales" / f"{name}.json").read_text(encoding="utf-8"))


def catalogue(lang: str) -> dict[str, Any]:
    """The shipped messages of a language (`{"filtering": {...}}`); a copy."""
    return json.loads(json.dumps(_load(lang)))


def merge(base: dict[str, Any], extra: Mapping[str, Any]) -> dict[str, Any]:
    """`extra` merged over `base`, nested mappings merged key by key."""
    result = dict(base)
    for key, value in extra.items():
        if isinstance(value, Mapping) and isinstance(result.get(key), dict):
            result[key] = merge(result[key], value)
        else:
            result[key] = value
    return result


def messages(extra: Mapping[str, Mapping[str, Any]] | None = None) -> dict[str, dict[str, Any]]:
    """vue-i18n messages: the shipped catalogue per language with `extra` (`{locale: messages}`) merged over it."""
    result = {lang: catalogue(lang) for lang in LANGUAGES}
    for locale, values in (extra or {}).items():
        result[locale] = merge(result.get(locale, {}), values)
    return result


def _resolve(tree: Mapping[str, Any], key: str) -> str | None:
    node: Any = tree
    for part in key.split("."):
        if not isinstance(node, Mapping) or part not in node:
            return None
        node = node[part]
    return node if isinstance(node, str) else None


def simple_translator(locale: str, extra: Mapping[str, Mapping[str, Any]] | None = None) -> Callable[..., str]:
    """A translator over the catalogue that renders `{name}` placeholders only; the catalogue uses no other syntax.
    Lookup tries the locale, its language, then `en`; a missing key renders as the key."""
    trees = messages(extra)
    chain = [tree for name in dict.fromkeys((locale, language(locale), FALLBACK)) if (tree := trees.get(name))]

    def t(key: str, params: Mapping[str, Any] | None = None) -> str:
        message = next((found for tree in chain if (found := _resolve(tree, key)) is not None), None)
        if message is None:
            return key
        values = params or {}
        return _PLACEHOLDER.sub(lambda match: _text(values.get(match[1], "")), message)

    return t


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False, indent=2)
    return str(value)
