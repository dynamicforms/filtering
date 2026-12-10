import json

from pathlib import Path

from .fold import fold, fold_marks, unaccent, WHITESPACE


def test_fold_is_nfc_then_lower_case():
    assert fold("ČRKA", "sl") == "črka"
    assert fold("Straße", "de") == "straße"


def test_fold_tailors_dotted_and_dotless_i_for_turkic_languages():
    assert fold("İstanbul ISPARTA", "tr") == "istanbul ısparta"
    assert fold("IĞDIR", "az-Latn") == "ığdır"
    assert fold("I", "en") == "i"


def test_unaccent_applies_the_postgresql_rules():
    assert unaccent("Kovač Ćiril") == "Kovac Ciril"
    assert unaccent("Đorđe Łódź Straße Æsop Œuvre ﬁx İ") == "Dorde Lodz Strasse AEsop OEuvre fix I"
    assert unaccent("“a” – © ½") == '"a" - (C)  1/2'
    assert unaccent("č") == "c"


def test_unaccent_keeps_code_points_without_a_rule():
    assert unaccent("שָׁלוֹם") == "שָׁלוֹם"
    assert unaccent("й ӂ") == "й ӂ"


def test_fold_marks_folds_case_around_the_rules():
    assert fold_marks("ČRKA", "sl") == "crka"
    assert fold_marks("© ẞ", "sl") == "(c) ss"
    assert fold_marks("İstanbul", "tr") == fold_marks("istanbul", "tr") == "istanbul"


def test_the_table_is_the_generated_rules_file():
    data = json.loads((Path(__file__).parent / "data" / "unaccent.json").read_text(encoding="utf-8"))
    assert data["version"].startswith("REL_")
    assert all(len(source) == 1 for source in data["rules"])


def test_whitespace_is_the_white_space_property():
    assert " " in WHITESPACE
    assert "　" in WHITESPACE
    assert "\u001c" not in WHITESPACE
    assert "﻿" not in WHITESPACE
