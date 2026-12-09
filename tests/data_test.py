"""Checks the shape of the shipped data files: locale conventions (FLT-LOC-001) and catalogues (FLT-DSC-008)."""

import json
import re

from importlib.resources import files

import pytest

DATA = files("dynamicforms_filtering") / "data"
LANGUAGES = ("en", "sl")

# FLT-ERR-004: code → params; `column` is added for errors with a position (FLT-DSC-007).
ERROR_PARAMS = {
    "unterminated_quote": set(),
    "invalid_regex": set(),
    "missing_operand": set(),
    "empty_range": set(),
    "empty_value": set(),
    "empty_negation": set(),
    "unsupported_operator": {"operator", "field"},
    "invalid_value": {"value", "field"},
    "invalid_record": set(),
    "unsupported_version": {"version"},
    "unknown_field": {"field"},
    "unsupported_kind": {"kind", "field"},
    "zone_required": set(),
    "unknown_zone": {"zone"},
    "too_long": {"limit"},
    "too_complex": {"limit"},
    "collation_unavailable": {"collation"},
}
# Codes raised by `validate` too, whose errors have no position: their messages do not use `column`.
WITHOUT_POSITION = {
    "invalid_regex",
    "unsupported_operator",
    "invalid_value",
    "invalid_record",
    "unsupported_version",
    "unknown_field",
    "unsupported_kind",
    "zone_required",
    "unknown_zone",
    "too_long",
    "too_complex",
    "collation_unavailable",
}
DESCRIBE_PARAMS = {
    "and": set(),
    "or": set(),
    "anyField": set(),
    "term": {"field", "condition"},
    "notTerm": {"field", "condition"},
    "condition": {"field", "condition"},
    "group": {"content"},
    "not": {"content"},
    "noMatch": {"text"},
    "everyRow": set(),
    "noRow": set(),
    "op.contains": {"value"},
    "op.eq": {"value"},
    "op.gt": {"value"},
    "op.gte": {"value"},
    "op.lt": {"value"},
    "op.lte": {"value"},
    "op.regex": {"value"},
    "op.in": {"value"},
    "op.empty": set(),
    "op.between": {"from", "to"},
    "relative.future": {"offset"},
    "relative.past": {"offset"},
    "relative.now": set(),
}
HELP_SYNTAX = (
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
HELP_KINDS = ("text", "number", "date", "time", "duration", "choice")
# Strings of the TS search input `DfFilterInput` (FLT-FLD-006).
INPUT_PARAMS = {
    "label": set(),
    "hint": set(),
    "pressEnter": {"description"},
    "help": set(),
    "helpTitle": set(),
    "fields.heading": set(),
    "fields.item": {"field", "kinds"},
    "fields.aliases": {"field", "aliases"},
    "fields.prefixOnly": {"item"},
}
PLACEHOLDER = re.compile(r"\{(\w+)\}")


def _load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def _flatten(messages, prefix=""):
    flat = {}
    for key, value in messages.items():
        if isinstance(value, dict):
            flat.update(_flatten(value, f"{prefix}{key}."))
        else:
            flat[f"{prefix}{key}"] = value
    return flat


@pytest.fixture(scope="module", params=LANGUAGES)
def catalogue(request):
    return _load(DATA / "locales" / f"{request.param}.json")


def test_locale_conventions_shape():
    table = _load(DATA / "locale-conventions.json")
    assert set(table) == {"cldr", "conventions"}
    assert isinstance(table["cldr"], str)
    assert table["cldr"]
    for tag, entry in table["conventions"].items():
        assert set(entry) == {"decimal", "dateOrder", "dateSeparator", "hour12"}, tag
        assert isinstance(entry["decimal"], str), tag
        assert len(entry["decimal"]) == 1, tag
        assert entry["dateOrder"] in {"DMY", "MDY", "YMD"}, tag
        assert entry["dateSeparator"] in {".", "/", "-"}, tag
        assert isinstance(entry["hour12"], bool), tag


@pytest.mark.parametrize(
    ("tag", "expected"),
    [
        ("root", {"decimal": ".", "dateOrder": "YMD", "dateSeparator": "-", "hour12": False}),
        ("sl", {"decimal": ",", "dateOrder": "DMY", "dateSeparator": ".", "hour12": False}),
        ("en", {"decimal": ".", "dateOrder": "MDY", "dateSeparator": "/", "hour12": True}),
        ("en-GB", {"decimal": ".", "dateOrder": "DMY", "dateSeparator": "/", "hour12": False}),
        ("de", {"decimal": ",", "dateOrder": "DMY", "dateSeparator": ".", "hour12": False}),
        ("ja", {"decimal": ".", "dateOrder": "YMD", "dateSeparator": "/", "hour12": False}),
    ],
)
def test_locale_conventions_examples(tag, expected):
    assert _load(DATA / "locale-conventions.json")["conventions"][tag] == expected


@pytest.mark.parametrize("tag", ["hr", "sr", "sr-Cyrl", "sr-Latn", "it", "fr", "es"])
def test_locale_conventions_cover(tag):
    assert tag in _load(DATA / "locale-conventions.json")["conventions"]


def test_catalogues_have_the_same_keys():
    keys = [set(_flatten(_load(DATA / "locales" / f"{language}.json"))) for language in LANGUAGES]
    assert all(other == keys[0] for other in keys[1:])


def test_catalogue_messages(catalogue):
    assert set(catalogue) == {"filtering"}
    messages = catalogue["filtering"]
    assert set(messages) == {"errors", "describe", "input", "help"}
    input_messages = _flatten(messages["input"])
    assert set(input_messages) == set(INPUT_PARAMS)
    for key, params in INPUT_PARAMS.items():
        assert set(PLACEHOLDER.findall(input_messages[key])) == params, key
    for code, params in ERROR_PARAMS.items():
        used = set(PLACEHOLDER.findall(messages["errors"][code]))
        allowed = params if code in WITHOUT_POSITION else params | {"column"}
        assert used <= allowed, code
    assert set(messages["errors"]) == set(ERROR_PARAMS)
    describe = _flatten(messages["describe"])
    assert set(describe) == set(DESCRIBE_PARAMS)
    for key, params in DESCRIBE_PARAMS.items():
        assert set(PLACEHOLDER.findall(describe[key])) == params, key
    help_messages = messages["help"]
    assert set(help_messages) == {"syntax", "kinds"}
    assert tuple(help_messages["syntax"]["items"]) == HELP_SYNTAX
    assert tuple(help_messages["kinds"]) == HELP_KINDS
    field_items = {
        ("text", "fieldDiacritics"): None,
        ("time", "fieldRelative"): {"timeOfDay", "moment", "day"},
        ("duration", "fieldUnit"): {"d", "h", "min", "s"},
    }
    for (kind, key), variants in field_items.items():
        messages_of_field = help_messages["kinds"][kind][key]
        texts = [messages_of_field] if variants is None else list(messages_of_field.values())
        assert variants is None or set(messages_of_field) == variants, key
        assert all(set(PLACEHOLDER.findall(text)) == {"field"} for text in texts), key
    for name, section in (("syntax", help_messages["syntax"]), *help_messages["kinds"].items()):
        field_keys = {key for kind, key in field_items if kind == name}
        assert set(section) - field_keys == {"heading", "items"}
        messages_without_params = {key: value for key, value in section.items() if key not in field_keys}
        assert not any(PLACEHOLDER.search(text) for text in _flatten(messages_without_params).values())


def test_catalogue_messages_compile(catalogue):
    parser_module = pytest.importorskip("vue_i18n.compiler.parser")
    from vue_i18n.compiler.errors import default_on_error

    parser = parser_module.create_parser(on_error=default_on_error)
    for key, message in _flatten(catalogue).items():
        assert isinstance(message, str), key
        parser.parse(message)
