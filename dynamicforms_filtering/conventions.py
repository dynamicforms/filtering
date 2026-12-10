"""Locale conventions from the shipped CLDR table, with the lookup that drops subtags down to `root`."""

import json
import re

from collections.abc import Mapping
from dataclasses import dataclass, replace
from functools import cache
from importlib.resources import files
from typing import Any, Literal

DateOrder = Literal["DMY", "MDY", "YMD"]


@dataclass(frozen=True)
class LocaleConventions:
    """Decimal separator, numeric date order, date separator and clock format of a locale."""

    decimal: str
    date_order: DateOrder
    date_separator: str
    hour12: bool


ROOT = LocaleConventions(decimal=".", date_order="YMD", date_separator="-", hour12=False)

# BCP 47 `langtag` of RFC 5646 (without the irregular grandfathered tags) and a private-use-only tag.
_LANGTAG = re.compile(
    r"""
    (?:
      (?:[a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4}|[a-z]{5,8})
      (?:-[a-z]{4})?
      (?:-(?:[a-z]{2}|[0-9]{3}))?
      (?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*
      (?:-[0-9a-wyz](?:-[a-z0-9]{2,8})+)*
      (?:-x(?:-[a-z0-9]{1,8})+)?
    |
      x(?:-[a-z0-9]{1,8})+
    )
    """,
    re.VERBOSE | re.ASCII,
)


def is_well_formed(tag: Any) -> bool:
    """Whether `tag` is a well-formed BCP 47 language tag (letter case ignored)."""
    return isinstance(tag, str) and _LANGTAG.fullmatch(tag.lower()) is not None


def canonical_case(tag: str) -> str:
    """`tag` with BCP 47 letter case: language lower case, script title case, region upper case (`en-GB`)."""
    parts = tag.split("-")
    result = [parts[0].lower()]
    singleton = result[0] == "x"
    for part in parts[1:]:
        if singleton or len(part) == 1:
            singleton = True
            result.append(part.lower())
        elif len(part) == 4 and part.isalpha():
            result.append(part.title())
        elif (len(part) == 2 and part.isalpha()) or (len(part) == 3 and part.isdigit()):
            result.append(part.upper())
        else:
            result.append(part.lower())
    return "-".join(result)


def _from_json(entry: Mapping[str, Any], base: LocaleConventions = ROOT) -> LocaleConventions:
    keys = {
        "decimal": "decimal",
        "dateOrder": "date_order",
        "date_order": "date_order",
        "dateSeparator": "date_separator",
        "date_separator": "date_separator",
        "hour12": "hour12",
    }
    changes = {keys[key]: value for key, value in entry.items() if key in keys}
    unknown = set(entry) - set(keys)
    if unknown:
        raise ValueError(f"Unknown locale convention keys: {sorted(unknown)}")
    return replace(base, **changes)


@cache
def builtin_table() -> dict[str, LocaleConventions]:
    """The shipped table, by canonical tag; `root` included."""
    data = json.loads((files(__package__) / "data" / "locale-conventions.json").read_text(encoding="utf-8"))
    return {tag: _from_json(entry) for tag, entry in data["conventions"].items()}


def candidates(tag: str) -> list[str]:
    """The tags lookup tries for `tag`, in order: the canonical tag, then with the last subtag dropped repeatedly."""
    parts = canonical_case(tag).split("-")
    return ["-".join(parts[:n]) for n in range(len(parts), 0, -1)]


def lookup(tag: str, table: Mapping[str, LocaleConventions] | None = None) -> LocaleConventions:
    """The conventions of `tag`: the full tag, then shorter tags, then `root`."""
    table = builtin_table() if table is None else table
    for candidate in candidates(tag):
        if candidate in table:
            return table[candidate]
    return table.get("root", ROOT)


def merged_table(locales: Mapping[str, Mapping[str, Any] | LocaleConventions] | None) -> dict[str, LocaleConventions]:
    """The built-in table with `locales` merged over the entries of the same tag (or of the lookup result)."""
    table = dict(builtin_table())
    for tag, entry in (locales or {}).items():
        if not is_well_formed(tag):
            raise ValueError(f"Not a well-formed BCP 47 tag: {tag!r}")
        key = canonical_case(tag)
        base = lookup(key, table)
        if isinstance(entry, LocaleConventions):
            table[key] = entry
        else:
            table[key] = _from_json(entry, base)
        _check(table[key], tag)
    return table


def _check(conventions: LocaleConventions, tag: str) -> None:
    if len(conventions.decimal) != 1 or conventions.decimal.isdigit() or conventions.decimal in ';:"':
        raise ValueError(f"Invalid decimal separator for {tag!r}: {conventions.decimal!r}")
    if conventions.date_order not in ("DMY", "MDY", "YMD"):
        raise ValueError(f"Invalid date order for {tag!r}: {conventions.date_order!r}")
    if conventions.date_separator not in (".", "/", "-"):
        raise ValueError(f"Invalid date separator for {tag!r}: {conventions.date_separator!r}")
    if not isinstance(conventions.hour12, bool):
        raise ValueError(f"Invalid hour12 for {tag!r}: {conventions.hour12!r}")


def conventions(locale: str) -> LocaleConventions:
    """The built-in conventions of `locale`: the case-canonical tag, then without its last subtag, …, then `root`."""
    return lookup(locale)
