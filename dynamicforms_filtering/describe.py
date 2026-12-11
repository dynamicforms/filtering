"""Descriptions of records, error texts and help (docs/guide/translations.md)."""

from collections.abc import Callable
from typing import Any, TYPE_CHECKING, TypedDict

from .errors import ERROR_NAMESPACE, ErrorObject
from .fields import FieldDefinition
from .kinds.base import KindContext, Node
from .kinds.choice import choice_list
from .kinds.duration import describe_duration, DurationKind, UNITS, whole_seconds
from .kinds.relative import is_relative, RELATIVE_KINDS, relative_seconds

if TYPE_CHECKING:
    from .filtering import Filtering

Translate = Callable[..., str]

SYNTAX_HELP = (
    "words",
    "phrase",
    "field",
    "alternatives",
    "comparison",
    "equality",
    "range",
    "negation",
    "empty",
    "regex",
)
KEY = "filtering.describe"
MERGED_OPS = frozenset({"eq", "in", "gt", "gte", "lt", "lte"})
"""Operators whose phrases in one term group merge into one phrase of all their values."""


class HelpSection(TypedDict):
    """A translated help heading and its items."""

    heading: str
    items: list[str]


def _t(t: Translate, key: str, params: dict[str, Any] | None = None) -> str:
    return t(key) if params is None else t(key, params)


class _Describer:
    def __init__(
        self, filtering: "Filtering", record: dict[str, Any], fields: tuple[FieldDefinition, ...], t: Translate
    ):
        self.filtering = filtering
        self.record = record
        self.t = t
        self.fields = {definition.name: definition for definition in fields}
        locale = record["locale"]
        self.context = KindContext(locale, filtering.conventions(locale), record.get("zone"), filtering)

    def describe(self) -> str:
        where = self.record.get("where")
        if where is None:
            return ""
        if "all" in where:
            return _upper_first(self.join(self.all_parts(where["all"]), "and"))
        return self.node(where, False)

    def join(self, parts: list[str], separator: str) -> str:
        return _t(self.t, f"{KEY}.{separator}").join(parts)

    def label(self, name: str) -> str:
        definition = self.fields.get(name)
        return definition.label if definition is not None else name

    def format_value(self, condition: Node, value: Any) -> str:
        """`value` as its kind formats it; a relative value as words."""
        if condition["kind"] in RELATIVE_KINDS and is_relative(value):
            seconds = relative_seconds(value)
            if seconds == 0:
                return _t(self.t, f"{KEY}.relative.now")
            direction = "future" if seconds > 0 else "past"
            return _t(self.t, f"{KEY}.relative.{direction}", {"offset": describe_duration(abs(seconds))})
        if not self.filtering.has_kind(condition["kind"]):
            return str(value)
        definition = self.fields.get(condition["field"])
        seconds = whole_seconds(value)
        if type(self.filtering.kind(condition["kind"])) is DurationKind and seconds is not None:
            unit = definition.options.get("unit") if definition is not None else None
            return describe_duration(seconds, unit if isinstance(unit, str) and unit in UNITS else "s")
        return self.filtering.format_value(condition["kind"], value, self.context, definition)

    def own_phrase(self, condition: Node) -> str | None:
        """The phrase a kind supplies for `condition`, else None."""
        definition = self.fields.get(condition["field"])
        if definition is None or not self.filtering.has_kind(condition["kind"]):
            return None
        own = self.filtering.kind(condition["kind"]).describe(condition, definition, self.context)
        return None if own is None else _t(self.t, own[0], own[1])

    def values(self, condition: Node) -> list[str]:
        """The formatted values of `condition`: the labels of its codes for `in`, else its value."""
        value = condition.get("value")
        if condition["op"] == "in" and isinstance(value, list):
            labels = {choice["value"]: choice["label"] for choice in choice_list(self.fields.get(condition["field"]))}
            return [labels.get(_code(code), _code(code)) for code in value]
        return [self.format_value(condition, value)]

    def phrase(self, condition: Node) -> str:
        """The condition phrase of a condition: the kind's own phrase, else `filtering.describe.op.<op>`."""
        own = self.own_phrase(condition)
        if own is not None:
            return own
        key = f"{KEY}.op.{condition['op']}"
        if condition["op"] == "empty":
            return _t(self.t, key)
        return _t(self.t, key, {"value": self.join(self.values(condition), "or")})

    def between(self, low: Node | None, high: Node | None) -> str | None:
        """The `between` phrase of `gte` `low` and `lte` `high` on one field and kind, else None."""
        if low is None or high is None or "field" not in low or "field" not in high:
            return None
        if low["op"] != "gte" or high["op"] != "lte" or low["field"] != high["field"] or low["kind"] != high["kind"]:
            return None
        params = {"from": self.format_value(low, low.get("value")), "to": self.format_value(high, high.get("value"))}
        return _t(self.t, f"{KEY}.op.between", params)

    def all_parts(self, children: list[Node]) -> list[str]:
        """The descriptions of the children of an `all`, a `gte` and `lte` pair as one range."""
        parts: list[str] = []
        index = 0
        while index < len(children):
            child = children[index]
            found = self.between(child, children[index + 1] if index + 1 < len(children) else None)
            if found is not None:
                parts.append(_t(self.t, f"{KEY}.condition", {"field": self.label(child["field"]), "condition": found}))
                index += 2
            else:
                parts.append(self.node(child, len(children) > 1))
                index += 1
        return parts

    def term_phrases(self, nodes: list[Node]) -> list[str]:
        """The condition phrases of the nodes of a term group, same-op phrases merged."""
        entries: list[str | tuple[str, list[str]]] = []
        merged: dict[str, tuple[str, list[str]]] = {}
        for node in nodes:
            if "field" not in node:
                children = node.get("all")
                found = self.between(*children) if isinstance(children, list) and len(children) == 2 else None
                entries.append(found if found is not None else self.node(node, True))
                continue
            own = self.own_phrase(node)
            if own is not None or node["op"] not in MERGED_OPS:
                entries.append(own if own is not None else self.phrase(node))
                continue
            entry = merged.get(node["op"])
            if entry is None:
                entry = merged[node["op"]] = (node["op"], [])
                entries.append(entry)
            entry[1].extend(self.values(node))
        phrases = [
            entry
            if isinstance(entry, str)
            else _t(self.t, f"{KEY}.op.{entry[0]}", {"value": self.join(list(dict.fromkeys(entry[1])), "or")})
            for entry in entries
        ]
        return list(dict.fromkeys(phrases))

    def term(self, term: dict[str, Any], nodes: list[Node], key: str) -> str:
        if not nodes:
            text = term["text"]
            if term.get("negated") and text.startswith("!"):
                text = text[1:]
            no_match = _t(self.t, f"{KEY}.noMatch", {"text": text})
            if key == "term":
                return no_match
            return _t(self.t, f"{KEY}.not", {"content": _t(self.t, f"{KEY}.group", {"content": no_match})})
        names = term.get("fields")
        field = _t(self.t, f"{KEY}.anyField") if names is None else self.join([self.label(n) for n in names], "or")
        return _t(self.t, f"{KEY}.{key}", {"field": field, "condition": self.join(self.term_phrases(nodes), "or")})

    def node(self, node: Node, wrap: bool) -> str:
        """A node.

        `wrap`: the node is the operand of a `not` or a child of a group with more than one child; a group described
        in more than one part is then wrapped in `group`.
        """
        if "field" in node:
            return _t(self.t, f"{KEY}.condition", {"field": self.label(node["field"]), "condition": self.phrase(node)})
        if "not" in node:
            child = node["not"]
            term = child.get("term") if "field" not in child and "not" not in child else None
            if isinstance(term, dict) and term.get("negated"):
                return self.term(term, child.get("all", child.get("any", [])), "notTerm")
            return _t(self.t, f"{KEY}.not", {"content": self.node(child, True)})
        children = node.get("all", node.get("any", []))
        if node.get("term"):
            return self.term(node["term"], children, "term")
        if not children:
            return _t(self.t, f"{KEY}.everyRow" if "all" in node else f"{KEY}.noRow")
        parts = (
            self.all_parts(children) if "all" in node else [self.node(child, len(children) > 1) for child in children]
        )
        content = self.join(parts, "and" if "all" in node else "or")
        return _t(self.t, f"{KEY}.group", {"content": content}) if wrap and len(parts) > 1 else content


def _upper_first(text: str) -> str:
    return text[:1].upper() + text[1:]


def _code(code: Any) -> str:
    if isinstance(code, bool):
        return "true" if code else "false"
    return code if isinstance(code, str) else str(code)


def describe_record(
    filtering: "Filtering", record: dict[str, Any], fields: tuple[FieldDefinition, ...], t: Translate
) -> str:
    """The description of `record` in the language of `t`; see `Filtering.describe`."""
    return _Describer(filtering, record, fields, t).describe()


def error_text(error: ErrorObject, t: Translate) -> str:
    """`t("filtering.errors.<code>", params)` with `column` (1-based) for an error with a position (FLT-DSC-007)."""
    params = dict(error.get("params") or {})
    if "position" in error:
        params["column"] = error["position"] + 1
    namespace, _, code = error["code"].rpartition(".")
    return t(f"{namespace or ERROR_NAMESPACE}.errors.{code}", params)


def help_sections(filtering: "Filtering", fields: tuple[FieldDefinition, ...], t: Translate) -> list[HelpSection]:
    """The syntax section, then one section per kind used by `fields`; see `Filtering.help`."""
    used = {kind for definition in fields for kind in definition.kinds}
    sections: list[HelpSection] = [
        {
            "heading": t("filtering.help.syntax.heading"),
            "items": [t(f"filtering.help.syntax.items.{item}") for item in SYNTAX_HELP],
        }
    ]
    seen: set[str] = set()
    for name in filtering.kind_names:
        kind = filtering.kind(name)
        section = getattr(kind, "help_section", None) or f"filtering.help.kinds.{name}"
        if name not in used or not kind.help or section in seen:
            continue
        seen.add(section)
        field_help = getattr(kind, "field_help", None)
        field_items = (
            [field_help(definition) for definition in fields if name in definition.kinds] if field_help else []
        )
        sections.append(
            {
                "heading": t(f"{section}.heading"),
                "items": [t(f"{section}.items.{item}") for item in kind.help]
                + [t(key, params) for key, params in filter(None, field_items)],
            }
        )
    return sections


def escape_html(text: str) -> str:
    """`text` with `&`, `<`, `>`, `"`, `'` as numeric character references."""
    return "".join(f"&#{ord(ch)};" if ch in "&<>\"'" else ch for ch in text)


def help_html(sections: list[HelpSection]) -> str:
    """The help sections as `<p><strong>heading</strong></p><ul><li>…</li></ul>`, every text HTML-escaped."""
    return "".join(
        f"<p><strong>{escape_html(section['heading'])}</strong></p><ul>"
        + "".join(f"<li>{escape_html(item)}</li>" for item in section["items"])
        + "</ul>"
        for section in sections
    )
