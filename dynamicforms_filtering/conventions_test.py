import pytest

from .conventions import candidates, canonical_case, conventions, is_well_formed, LocaleConventions
from .filtering import Filtering


@pytest.mark.parametrize(
    ("tag", "expected"),
    [
        ("sl", (",", "DMY", ".", False)),
        ("en", (".", "MDY", "/", True)),
        ("en-GB", (".", "DMY", "/", False)),
        ("en-gb", (".", "DMY", "/", False)),
        ("de", (",", "DMY", ".", False)),
        ("ja", (".", "YMD", "/", False)),
        ("sl-SI-x-private", (",", "DMY", ".", False)),
        ("zz", (".", "YMD", "-", False)),
        ("root", (".", "YMD", "-", False)),
    ],
)
def test_conventions_come_from_the_table_with_subtags_dropped(tag, expected):
    found = conventions(tag)
    assert (found.decimal, found.date_order, found.date_separator, found.hour12) == expected


def test_canonical_case_and_candidates():
    assert canonical_case("EN-gb") == "en-GB"
    assert canonical_case("sr-latn-rs") == "sr-Latn-RS"
    assert canonical_case("es-419") == "es-419"
    assert canonical_case("x-abcd") == "x-abcd"
    assert canonical_case("de-u-co-phonebk") == "de-u-co-phonebk"
    assert candidates("sr-latn-rs") == ["sr-Latn-RS", "sr-Latn", "sr"]


@pytest.mark.parametrize("tag", ["sl", "en-GB", "sr-Latn-RS", "es-419", "de-u-co-phonebk", "x-private", "root"])
def test_well_formed_tags(tag):
    assert is_well_formed(tag)


@pytest.mark.parametrize("tag", ["", "e", "en_GB", "en-", "-en", "toolonglanguage", "en-GB-x", 5, None])
def test_malformed_tags(tag):
    assert not is_well_formed(tag)


def test_instance_locales_merge_over_the_table_entry():
    filtering = Filtering(locales={"sl": {"hour12": True}, "xx-YY": {"decimal": ","}})
    assert filtering.conventions("sl") == LocaleConventions(",", "DMY", ".", True)
    assert filtering.conventions("xx-yy").decimal == ","
    assert filtering.conventions("xx-YY-z1").date_order == "YMD"


def test_instance_locales_refuse_invalid_entries():
    with pytest.raises(ValueError, match="well-formed"):
        Filtering(locales={"en_GB": {}})
    with pytest.raises(ValueError, match="date separator"):
        Filtering(locales={"sl": {"dateSeparator": ","}})
    with pytest.raises(ValueError, match="Unknown"):
        Filtering(locales={"sl": {"thousands": " "}})
