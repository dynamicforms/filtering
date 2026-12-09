import pytest

from ..fields import FieldDefinition
from ..filtering import DEFAULT
from .base import Alternative, FoldCollation, MatchContext

STATUS = FieldDefinition(
    name="status",
    label="Status",
    kind="choice",
    options={
        "choices": [
            {"value": "open", "label": "Odprto"},
            {"value": "draft", "label": "Osnutek"},
            {"value": "7", "label": "Črka"},
        ]
    },
)
KIND = DEFAULT.kind("choice")
CONTEXT = DEFAULT.context("sl")


@pytest.mark.parametrize(
    ("operator", "operands", "codes"),
    [
        ("plain", ("o",), ["open", "draft"]),
        ("plain", ("ODP",), ["open"]),
        ("eq", ("odprto",), ["open"]),
        ("eq", ("odp",), None),
        ("regex", ("^č",), ["7"]),
        ("range", ("a", "p"), ["open", "draft"]),
        ("gt", ("osnutek",), ["7"]),
        ("plain", ("x",), None),
    ],
)
def test_labels_select_codes(operator, operands, codes):
    node = KIND.resolve(Alternative(operator, operands, "", 0), STATUS, CONTEXT)
    if codes is None:
        assert node is None
    else:
        assert node == {"field": "status", "kind": "choice", "op": "in", "value": codes}


def test_empty_resolves_without_labels():
    node = KIND.resolve(Alternative("empty", (), '=""', 0), STATUS, CONTEXT)
    assert node == {"field": "status", "kind": "choice", "op": "empty"}


@pytest.mark.parametrize(
    ("value", "error"),
    [
        (["open"], None),
        (["draft", "open"], None),
        ([], "[]"),
        ("open", "open"),
        ([1], "[1]"),
        (["nope"], "nope"),
        (["open", "open"], '["open","open"]'),
    ],
)
def test_validate_codes(value, error):
    found = KIND.validate({"field": "status", "kind": "choice", "op": "in", "value": value}, STATUS, CONTEXT)
    assert (found and found["params"]["value"]) == error


def test_match_reads_integers_as_codes():
    context = MatchContext("sl", CONTEXT.conventions, None, DEFAULT, collation=FoldCollation("sl"), field=STATUS)
    condition = {"field": "status", "kind": "choice", "op": "in", "value": ["7", "open"]}
    assert KIND.match(condition, 7, context)
    assert KIND.match(condition, "open", context)
    assert not KIND.match(condition, True, context)
    assert not KIND.match(condition, "draft", context)


def test_format_with_the_field_writes_labels():
    assert DEFAULT.format("choice", ["open", "7"], "sl", field=STATUS) == "Odprto;Črka"
    assert DEFAULT.format("choice", ["open"], "sl") == "open"
