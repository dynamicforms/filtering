import pytest

from ..fields import FieldDefinition
from ..filtering import DEFAULT
from .base import FoldCollation, MatchContext

PLAIN = FieldDefinition(name="t", label="T", kind="text")
MARKED = FieldDefinition(name="t", label="T", kind="text", options={"foldDiacritics": False})


def _match(op, value, row, field=PLAIN, locale="sl"):
    base = DEFAULT.context(locale)
    context = MatchContext(base.locale, base.conventions, None, DEFAULT, collation=FoldCollation(locale), field=field)
    return DEFAULT.kind("text").match({"field": "t", "kind": "text", "op": op, "value": value}, row, context)


@pytest.mark.parametrize(
    ("op", "value", "row", "expected"),
    [
        ("contains", "nov", "Novak", True),
        ("contains", "kovac", "Kovač", True),
        ("eq", "Kovač", "kovac", True),
        ("contains", "Č", "črka", True),
        ("eq", "ana", "ANA", True),
        ("eq", "ana", "Ana ", False),
        ("regex", "^nov", "Novak", True),
        ("regex", "^nov", "Ivan Novak", False),
        ("regex", "^kovac$", "Kovač", False),
        ("regex", "č$", "Kovač", True),
        ("gt", "c", "Zupan", True),
        ("gt", "č", "Zupan", False),
        ("lte", "m", "M", True),
        ("contains", "x", 5, False),
        ("empty", None, "", True),
        ("empty", None, " ", False),
    ],
)
def test_text_matching(op, value, row, expected):
    assert _match(op, value, row) is expected


def test_fold_diacritics_false_keeps_them_significant():
    assert not _match("contains", "kovac", "Kovač", MARKED)
    assert not _match("eq", "Kovač", "kovac", MARKED)
    assert _match("contains", "KOVAČ", "Kovač", MARKED)


def test_turkish_fold():
    assert _match("contains", "ı", "ISPARTA", MARKED, locale="tr")
    assert not _match("contains", "i", "ISPARTA", MARKED, locale="tr")
    assert _match("contains", "i", "ISPARTA", MARKED, locale="en")


def test_the_diacritic_fold_follows_unaccent():
    assert _match("contains", "i", "ISPARTA", locale="tr")
    assert _match("contains", "lodz", "Łódź")
    assert _match("eq", "dorde", "Đorđe")
    assert _match("contains", "strasse", "STRASSE Straße")
    assert not _match("contains", "שלום", "שָׁלוֹם")
