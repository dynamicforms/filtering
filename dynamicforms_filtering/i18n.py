"""A vue-i18n-python translator over the shipped catalogue (FLT-DSC-010, extra `[i18n]`)."""

from collections.abc import Callable, Mapping
from typing import Any

from vue_i18n import create_core_context, translate
from vue_i18n.plurals import rule_for

from .catalogue import FALLBACK, messages as merged_messages


def translator(locale: str, messages: Mapping[str, Mapping[str, Any]] | None = None) -> Callable[..., str]:
    """`t(key, params=None)` for `locale` over the shipped catalogue with `messages` (`{locale: {...}}`) merged over
    it; the fallback locale is `en`."""
    catalogue = merged_messages(messages)
    rules = {}
    for name in catalogue:
        try:
            rules[name] = rule_for(name)
        except (KeyError, ValueError, LookupError):
            continue
    context = create_core_context(
        locale=locale, fallback_locale=FALLBACK, messages=catalogue, plural_rules=rules, fallback_warn=False
    )

    def t(key: str, params: Mapping[str, Any] | None = None) -> str:
        return translate(context, key, dict(params or {}))

    return t
