"""Checks the shared test vectors in `tests/vectors/` against the file schema of `tests/vectors/README.md`.

The TypeScript suite runs the same checks. Executing the cases against the implementation goes through the vector
runner (FLT-VEC-008).
"""

import json
import re

from pathlib import Path
from typing import Any

import pytest

VECTORS = Path(__file__).resolve().parent / "vectors"

ERROR_CODE = re.compile(r"^filtering\.[a-z][a-z0-9_]*$")
INSTANT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{3})?Z")
FIELD_KEYS = {"name", "label", "aliases", "kind", "search", "options"}
SECTIONS = ("describe", "errors", "format", "match", "operands", "parse", "validate")


class Fraction(float):
    """A JSON number written with a fraction or an exponent."""


def load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"), parse_float=Fraction)


def vector_files() -> list[Path]:
    return sorted(VECTORS.rglob("*.json"))


FIELD_LISTS: dict[str, Any] = load(VECTORS / "fields.json")


def fractions(value: Any, path: str = "") -> list[str]:
    """JSON pointers of the numbers with a fraction or an exponent outside `rows`, the `value` of `number` and
    `duration` conditions and the seconds of relative values."""
    found, stack = [], [(value, path)]
    while stack:
        item, pointer = stack.pop()
        if isinstance(item, Fraction):
            found.append(pointer)
        elif isinstance(item, dict):
            numeric_value = item.get("kind") in ("number", "duration") and "op" in item
            relative = item.keys() == {"relative"}
            stack.extend(
                (child, f"{pointer}/{key}")
                for key, child in item.items()
                if key != "rows" and not (numeric_value and key == "value") and not relative
            )
        elif isinstance(item, list):
            stack.extend((child, f"{pointer}/{index}") for index, child in enumerate(item))
    return sorted(found)


def is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def check_field(field: Any, where: str) -> None:
    assert isinstance(field, dict), where
    assert set(field) <= FIELD_KEYS, (where, set(field) - FIELD_KEYS)
    for key in ("name", "label"):
        assert isinstance(field.get(key), str), where
        assert field[key], where
    kind = field.get("kind")
    kinds = kind if isinstance(kind, list) else [kind]
    assert kinds, where
    assert all(isinstance(k, str) for k in kinds), where
    assert all(kinds), where
    assert all(isinstance(alias, str) for alias in field.get("aliases", [])), where
    assert isinstance(field.get("search", True), bool), where
    assert isinstance(field.get("options", {}), dict), where


def check_field_list(fields: Any, where: str) -> None:
    assert isinstance(fields, list), where
    assert fields, where
    for index, field in enumerate(fields):
        check_field(field, f"{where}[{index}]")
    names = [field["name"] for field in fields]
    assert len(names) == len(set(names)), (where, names)


def check_fields_ref(fields: Any, where: str) -> None:
    if isinstance(fields, str):
        assert fields in FIELD_LISTS, (where, fields)
    else:
        check_field_list(fields, where)


def check_error(error: Any, where: str, *, position: bool = False, path: bool = False) -> None:
    assert isinstance(error, dict), where
    assert set(error) <= {"code", "position", "path", "params"}, where
    assert isinstance(error.get("code"), str), where
    assert ERROR_CODE.match(error["code"]), where
    assert isinstance(error.get("params"), dict), where
    if "position" in error or position:
        assert is_int(error.get("position")), where
        assert error["position"] >= 0, where
    if "path" in error or path:
        assert isinstance(error.get("path"), str), where
        assert error["path"] == "" or error["path"].startswith("/"), where


def check_term(term: Any, where: str) -> None:
    assert isinstance(term, dict), where
    assert {"text", "position", "fields"} <= set(term) <= {"text", "position", "fields", "negated"}, where
    assert isinstance(term["text"], str), where
    assert is_int(term["position"]), where
    assert term["position"] >= 0, where
    assert term["fields"] is None or all(isinstance(name, str) for name in term["fields"]), where
    assert term.get("negated", True) is True, where


def check_node(node: Any, where: str) -> None:
    assert isinstance(node, dict), where
    if "field" in node:
        assert {"field", "kind", "op"} <= set(node) <= {"field", "kind", "op", "value"}, where
        assert all(isinstance(node[key], str) and node[key] for key in ("field", "kind", "op")), where
        assert ("value" in node) == (node["op"] != "empty"), where
        return
    if "not" in node:
        assert set(node) == {"not"}, where
        check_node(node["not"], f"{where}/not")
        return
    group = "all" if "all" in node else "any"
    assert set(node) - {"term"} == {group}, where
    assert isinstance(node[group], list), where
    for index, child in enumerate(node[group]):
        check_node(child, f"{where}/{group}/{index}")
    if "term" in node:
        check_term(node["term"], f"{where}/term")


def check_record(record: Any, where: str) -> None:
    assert isinstance(record, dict), where
    assert {"version", "locale", "where"} <= set(record) <= {"version", "locale", "zone", "where"}, where
    assert record["version"] == 1, where
    for key in ("locale", "zone"):
        assert isinstance(record.get(key, "UTC"), str), where
        assert record.get(key, "UTC"), where
    if record["where"] is not None:
        check_node(record["where"], f"{where}/where")


def check_keys(case: dict, required: set[str], optional: set[str], where: str) -> None:
    keys = set(case)
    assert required <= keys, (where, required - keys)
    assert keys <= required | optional, (where, keys - required - optional)


def strings(case: dict, keys: tuple[str, ...], where: str) -> None:
    for key in keys:
        assert isinstance(case.get(key), str), (where, key)


def one_of(case: dict, keys: tuple[str, str], where: str) -> str:
    present = [key for key in keys if key in case]
    assert len(present) == 1, (where, present)
    return present[0]


def check_operand(case: dict, where: str) -> None:
    check_keys(case, {"name", "kind", "locale", "text", "value"}, {"options"}, where)
    strings(case, ("kind", "locale", "text"), where)
    assert isinstance(case.get("options", {}), dict), where


def check_format(case: dict, where: str) -> None:
    check_keys(case, {"name", "kind", "locale", "value", "text"}, set(), where)
    strings(case, ("kind", "locale", "text"), where)
    assert case["value"] is not None, where


def check_parse(case: dict, where: str) -> None:
    check_keys(case, {"name", "text", "locale", "fields"}, {"zone", "record", "error"}, where)
    strings(case, ("text", "locale"), where)
    assert isinstance(case.get("zone", "UTC"), str), where
    check_fields_ref(case["fields"], where)
    if one_of(case, ("record", "error"), where) == "record":
        check_record(case["record"], where)
    else:
        # The zone is an option of parse, not text: its error has no position.
        check_error(case["error"], where, position=case["error"].get("code") != "filtering.unknown_zone")
        assert "path" not in case["error"], where


def check_validate(case: dict, where: str) -> None:
    check_keys(case, {"name", "fields", "record", "error"}, set(), where)
    check_fields_ref(case["fields"], where)
    if case["error"] is not None:
        check_error(case["error"], where, path=True)
        assert "position" not in case["error"], where


def check_match(case: dict, where: str) -> None:
    optional = {"record", "text", "locale", "zone", "collation", "memoryOnly", "now"}
    check_keys(case, {"name", "fields", "rows", "expect"}, optional, where)
    check_fields_ref(case["fields"], where)
    if one_of(case, ("record", "text"), where) == "record":
        assert "locale" not in case, where
        assert "zone" not in case, where
        check_record(case["record"], where)
    else:
        strings(case, ("text", "locale"), where)
        assert isinstance(case.get("zone", "UTC"), str), where
    assert isinstance(case["rows"], list), where
    expect = case["expect"]
    assert isinstance(expect, list), where
    assert all(is_int(index) for index in expect), where
    assert expect == sorted(set(expect)), where
    assert all(0 <= index < len(case["rows"]) for index in expect), where
    assert case.get("collation", "locale") in ("fold", "locale"), where
    assert case.get("memoryOnly", True) is True, where
    assert "now" not in case or INSTANT.fullmatch(case["now"]), where


def check_describe(case: dict, where: str) -> None:
    check_keys(case, {"name", "fields", "locale", "expect"}, {"record", "text"}, where)
    check_fields_ref(case["fields"], where)
    strings(case, ("locale", "expect"), where)
    if one_of(case, ("record", "text"), where) == "record":
        check_record(case["record"], where)
    else:
        assert isinstance(case["text"], str), where


def check_error_text(case: dict, where: str) -> None:
    check_keys(case, {"name", "locale", "error", "expect"}, set(), where)
    strings(case, ("locale", "expect"), where)
    check_error(case["error"], where)


CHECKS = {
    "describe": check_describe,
    "errors": check_error_text,
    "format": check_format,
    "match": check_match,
    "operands": check_operand,
    "parse": check_parse,
    "validate": check_validate,
}


def test_the_directory_holds_only_json_and_its_schema():
    others = [path for path in VECTORS.rglob("*") if path.is_file() and path.suffix != ".json"]
    assert [path.relative_to(VECTORS).as_posix() for path in others] == ["README.md"]
    sections = {path.parent.name for path in vector_files() if path.parent != VECTORS}
    assert sections == set(SECTIONS), sections
    assert all(path.parent.parent == VECTORS for path in vector_files() if path.parent != VECTORS)


def test_fields_json_holds_named_field_lists():
    assert isinstance(FIELD_LISTS, dict)
    assert FIELD_LISTS
    for name, fields in FIELD_LISTS.items():
        check_field_list(fields, f"fields.json/{name}")


@pytest.mark.parametrize("path", vector_files(), ids=lambda path: path.relative_to(VECTORS).as_posix())
def test_vector_file_has_the_schema_of_its_section(path: Path):
    data = load(path)
    assert fractions(data) == [], path
    if path.parent == VECTORS:
        assert path.name == "fields.json"
        return
    assert isinstance(data, dict), path
    assert set(data) == {"cases"}, path
    cases = data["cases"]
    assert isinstance(cases, list), path
    assert cases, path
    names = [case.get("name") if isinstance(case, dict) else None for case in cases]
    assert all(isinstance(name, str) and name for name in names), path
    assert len(names) == len(set(names)), [name for name in names if names.count(name) > 1]
    check = CHECKS[path.parent.name]
    for case in cases:
        check(case, f"{path.relative_to(VECTORS).as_posix()}: {case['name']}")
