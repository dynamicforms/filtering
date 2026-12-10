"""The record (§2): typed views, validation (FLT-FMT-001 to FLT-FMT-010) and the byte form (FLT-FMT-007)."""

import json
import math

from typing import Any, NotRequired, TYPE_CHECKING, TypedDict

from .conventions import is_well_formed
from .errors import error, ErrorObject
from .fields import FieldDefinition
from .kinds.base import KindContext
from .kinds.relative import needs_relative_zone
from .periods import zone_info

if TYPE_CHECKING:
    from .filtering import Filtering

VALUE_OPERATORS = ("contains", "eq", "gt", "gte", "lt", "lte", "regex", "in")
GROUP_KEYS = ("all", "any", "not")

_ORDER = {
    "record": ("version", "locale", "zone", "where"),
    "condition": ("field", "kind", "op", "value"),
    "term": ("text", "position", "fields", "negated"),
}


class TermAnnotation(TypedDict):
    """The term a group was parsed from."""

    text: str
    position: int
    fields: list[str] | None
    negated: NotRequired[bool]


class ConditionNode(TypedDict):
    """A test of one field's value."""

    field: str
    kind: str
    op: str
    value: NotRequired[Any]


class FilterRecord(TypedDict):
    """A filter: format version, locale, optional zone and the root node (None selects every row)."""

    version: int
    locale: str
    zone: NotRequired[str]
    where: dict[str, Any] | None


class _InvalidError(Exception):
    def __init__(self, error: ErrorObject):
        super().__init__(error["code"])
        self.error = error


def _invalid(code: str, path: str, **params: Any) -> _InvalidError:
    return _InvalidError(error(code, path=path, **params))


MAX_SAFE_INTEGER = 2**53 - 1


def _is_integer(value: Any) -> bool:
    """Whether `value` is an integer JSON number within the safe range."""
    if isinstance(value, bool):
        return False
    if isinstance(value, float):
        return value.is_integer() and abs(value) <= MAX_SAFE_INTEGER
    return isinstance(value, int) and abs(value) <= MAX_SAFE_INTEGER


def _non_empty_string(value: Any) -> bool:
    return isinstance(value, str) and value != ""


def _is_json(value: Any) -> bool:
    """Whether `value` is a JSON value; iterative, so the depth of `value` is not bounded by the recursion limit."""
    pending = [value]
    while pending:
        item = pending.pop()
        if item is None or isinstance(item, (str, bool, int)):
            continue
        if isinstance(item, float):
            if not math.isfinite(item):
                return False
        elif isinstance(item, list):
            pending.extend(item)
        elif isinstance(item, dict):
            if not all(isinstance(key, str) for key in item):
                return False
            pending.extend(item.values())
        else:
            return False
    return True


_Path = tuple[Any, str] | str
"""A JSON Pointer as `(parent, segment)` links, joined only when an error reports it."""


def _pointer(path: _Path) -> str:
    segments: list[str] = []
    while isinstance(path, tuple):
        path, segment = path
        segments.append(segment)
    return path + "".join(f"/{segment}" for segment in reversed(segments))


def _keys(node: dict[str, Any], allowed: tuple[str, ...], required: tuple[str, ...], path: _Path) -> None:
    if any(key not in allowed for key in node) or any(key not in node for key in required):
        raise _invalid("invalid_record", _pointer(path))


def _is_term(term: Any) -> bool:
    if not isinstance(term, dict):
        return False
    if any(key not in _ORDER["term"] for key in term) or any(key not in term for key in ("text", "position", "fields")):
        return False
    fields = term["fields"]
    return (
        isinstance(term["text"], str)
        and _is_integer(term["position"])
        and term["position"] >= 0
        and (fields is None or (isinstance(fields, list) and all(isinstance(name, str) for name in fields)))
        and ("negated" not in term or term["negated"] is True)
    )


def _structure_node(root: Any, root_path: str) -> None:
    """Checks the node at `root_path`, then its children in pre-order; a fault in a node's own keys or key types is
    reported at its path. Iterative, so the depth of the record is not bounded by the recursion limit."""
    pending: list[tuple[Any, _Path]] = [(root, root_path)]
    while pending:
        node, path = pending.pop()
        if not isinstance(node, dict):
            raise _invalid("invalid_record", _pointer(path))
        group = next((key for key in ("all", "any") if key in node), None)
        if group is not None:
            _keys(node, (group, "term"), (group,), path)
            children = node[group]
            if not isinstance(children, list) or ("term" in node and not _is_term(node["term"])):
                raise _invalid("invalid_record", _pointer(path))
            pending.extend((children[index], ((path, group), str(index))) for index in reversed(range(len(children))))
        elif "not" in node:
            _keys(node, ("not",), ("not",), path)
            pending.append((node["not"], (path, "not")))
        else:
            _keys(node, ("field", "kind", "op", "value"), ("field", "kind", "op"), path)
            if not all(_non_empty_string(node[key]) for key in ("field", "kind", "op")):
                raise _invalid("invalid_record", _pointer(path))
            if "value" in node and not _is_json(node["value"]):
                raise _invalid("invalid_record", _pointer(path))


def _structure(record: dict[str, Any]) -> None:
    _keys(record, ("version", "locale", "zone", "where"), ("version", "locale", "where"), "")
    version = record["version"]
    if isinstance(version, bool) or not isinstance(version, (int, float)) or version != 1:
        raise _invalid("invalid_record", "/version")
    if not _non_empty_string(record["locale"]) or not is_well_formed(record["locale"]):
        raise _invalid("invalid_record", "/locale")
    if "zone" in record and not _non_empty_string(record["zone"]):
        raise _invalid("invalid_record", "/zone")
    if record["where"] is not None:
        _structure_node(record["where"], "/where")


class _Validator:
    def __init__(self, filtering: "Filtering", fields: tuple[FieldDefinition, ...], record: dict[str, Any]):
        self.filtering = filtering
        self.fields = {definition.name: definition for definition in fields}
        self.conditions = 0
        self.zone: str | None = record.get("zone")
        self.context = KindContext(record["locale"], filtering.conventions(record["locale"]), self.zone, filtering)

    def visit(self, root: dict[str, Any]) -> None:
        """Visits the nodes in pre-order; a group deeper than `limits.depth` is refused before its children."""
        pending: list[tuple[dict[str, Any], str, int]] = [(root, "/where", 0)]
        while pending:
            node, path, depth = pending.pop()
            if "field" in node:
                self.condition(node, path)
                continue
            if depth + 1 > self.filtering.limits.depth:
                raise _invalid("too_complex", path, limit=self.filtering.limits.depth)
            if "not" in node:
                pending.append((node["not"], f"{path}/not", depth + 1))
                continue
            group = "all" if "all" in node else "any"
            children = node[group]
            pending.extend(
                (children[index], f"{path}/{group}/{index}", depth + 1) for index in reversed(range(len(children)))
            )

    def condition(self, node: dict[str, Any], path: str) -> None:
        self.conditions += 1
        if self.conditions > self.filtering.limits.conditions:
            raise _invalid("too_complex", path, limit=self.filtering.limits.conditions)
        definition = self.fields.get(node["field"])
        if definition is None:
            raise _invalid("unknown_field", f"{path}/field", field=node["field"])
        if node["kind"] not in definition.kinds or not self.filtering.has_kind(node["kind"]):
            raise _invalid("unsupported_kind", f"{path}/kind", kind=node["kind"], field=definition.label)
        kind = self.filtering.kind(node["kind"])
        op = node["op"]
        if op not in kind.operators:
            raise _invalid("unsupported_operator", f"{path}/op", operator=op, field=definition.label)
        if (op == "empty" and "value" in node) or (op in VALUE_OPERATORS and "value" not in node):
            raise _invalid("invalid_record", path)
        found = kind.validate(node, definition, self.context)
        if found is not None:
            located: dict[str, Any] = {
                "code": found["code"],
                "path": f"{path}/value",
                "params": found.get("params", {}),
            }
            raise _InvalidError(located)  # type: ignore[arg-type]
        if kind.needs_zone and self.zone is None:
            raise _invalid("zone_required", f"{path}/kind")
        if needs_relative_zone(node) and self.zone is None:
            raise _invalid("zone_required", f"{path}/value")


def validate_record(filtering: "Filtering", record: Any, fields: tuple[FieldDefinition, ...]) -> ErrorObject | None:
    """The first error of `record` in document order, or None (FLT-ERR-003); see `Filtering.validate`.

    Structure (§2.2) is checked over the whole record first; then the zone, then every condition in document order.
    """
    try:
        if not isinstance(record, dict):
            raise _invalid("invalid_record", "")
        version = record.get("version")
        if _is_integer(version) and version != 1:
            raise _invalid("unsupported_version", "/version", version=int(version))
        _structure(record)
        if "zone" in record and zone_info(record["zone"]) is None:
            raise _invalid("unknown_zone", "/zone", zone=record["zone"])
        if record["where"] is not None:
            _Validator(filtering, fields, record).visit(record["where"])
    except _InvalidError as invalid:
        return invalid.error
    return None


def _ordered(value: dict[str, Any], keys: tuple[str, ...]) -> dict[str, Any]:
    result = {key: value[key] for key in keys if key in value}
    result.update((key, item) for key, item in value.items() if key not in result)
    return result


def _node(node: Any) -> Any:
    if not isinstance(node, dict):
        return node
    group = next((key for key in GROUP_KEYS if key in node), None)
    if group is None:
        return _ordered(node, _ORDER["condition"])
    result: dict[str, Any] = {}
    content = node[group]
    result[group] = _node(content) if group == "not" else [_node(child) for child in content]
    if isinstance(node.get("term"), dict):
        result["term"] = _ordered(node["term"], _ORDER["term"])
    result.update((key, item) for key, item in node.items() if key not in result)
    return result


def ordered_record(record: dict[str, Any]) -> dict[str, Any]:
    """`record` with the key order of §2.1 and without a `null` zone (FLT-FMT-007)."""
    result = _ordered(record, _ORDER["record"])
    if result.get("zone", "") is None:
        del result["zone"]
    if "where" in result:
        result["where"] = _node(result["where"])
    return result


def dumps(record: dict[str, Any]) -> str:
    """The byte form of a record: §2.1 key order, no `null` zone, `ensure_ascii=False`, compact separators."""
    return json.dumps(ordered_record(record), ensure_ascii=False, separators=(",", ":"))
