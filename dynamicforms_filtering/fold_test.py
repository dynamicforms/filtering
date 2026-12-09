from .fold import fold, fold_marks, strip_marks, WHITESPACE


def test_fold_is_nfc_then_lower_case():
    assert fold("ČRKA", "sl") == "črka"
    assert fold("Straße", "de") == "straße"


def test_fold_tailors_dotted_and_dotless_i_for_turkic_languages():
    assert fold("İstanbul ISPARTA", "tr") == "istanbul ısparta"
    assert fold("IĞDIR", "az-Latn") == "ığdır"
    assert fold("I", "en") == "i"


def test_strip_marks_removes_combining_marks():
    assert strip_marks("Kovač Ćiril") == "Kovac Ciril"
    assert fold_marks("ČRKA", "sl") == "crka"


def test_whitespace_is_the_white_space_property():
    assert " " in WHITESPACE
    assert "　" in WHITESPACE
    assert "\u001c" not in WHITESPACE
    assert "﻿" not in WHITESPACE
