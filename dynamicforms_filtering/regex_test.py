import re
import time

import pytest

from .regex import check, compile_matcher, translate


@pytest.mark.parametrize(
    "pattern",
    [
        "",
        "abc",
        "^nov",
        "a|b|",
        "(a+)b",
        "(?:ab)*",
        "[a-z]+",
        "[^0-9\\-]",
        "a{2}",
        "a{2,}",
        "a{2,5}?",
        "\\d\\w\\s\\.",
        "\\/",
        "(a|a)*b",
        "a{1000}",
        "(a{100}){10}",
    ],
)
def test_patterns_of_the_subset(pattern):
    assert check(pattern, 200)


@pytest.mark.parametrize(
    "pattern",
    [
        "(a+)+",
        "(a*)*",
        "((a+)b)*",
        "(a+){2,}",
        "a**",
        "*a",
        "[]",
        "[^]",
        "[z-a]",
        "[\\b]",
        "(?=a)",
        "(?<n>a)",
        "\\1",
        "\\p{L}",
        "a{3,2}",
        "a{1001}",
        "a{,5}",
        "a{1000}b",
        "(a{100}){11}",
        "/",
        "-",
        "}",
        "(a",
        "a)",
        "^*",
        "\\b+",
        "\\",
    ],
)
def test_patterns_outside_the_subset(pattern):
    assert not check(pattern, 200)


def test_length_limit_counts_code_points():
    assert check("😀" * 3, 3)
    assert not check("😀" * 4, 3)


@pytest.mark.parametrize(
    ("pattern", "text", "found"),
    [
        ("^nov", "Novak", True),
        ("\\d", "٣", False),
        ("\\w", "č", False),
        ("\\s", " ", True),
        ("\\s", "\u001c", False),
        (".", "\n", False),
        ("a$", "a\n", False),
        ("\\bx\\b", "čx", True),
        ("[\\W]", "č", True),
        ("[^\\d]", "5", False),
        ("Č", "č", True),
        ("[a-c]+$", "xBCA", True),
        ("a\\Wb", "asb", False),
        ("a\\Wb", "akb", False),
        ("a\\Wb", "aib", False),
        ("a[\\W]b", "aKb", False),
        ("a\\Wb", "a\u017fb", True),
        ("k", "\u212a", True),
        ("s", "\u017f", False),
        ("i", "\u0131", False),
        ("i", "\u0130", False),
        ("\u0131", "I", False),
        ("[^\\Wx]", "y", True),
        ("[^\\Wx]", "x", False),
        ("[^\\Wx]", "-", False),
        ("[\\Dx]", "X", True),
        ("[\\Dx]", "5", False),
        ("(a?)*b", "aab", True),
        ("^a{2,3}$", "aaaa", False),
        ("", "", True),
    ],
)
def test_matcher_semantics(pattern, text, found):
    assert compile_matcher(pattern).search(text) is found


@pytest.mark.parametrize(
    ("pattern", "text"),
    [
        ("(a|a)*b", "a" * 30),
        (".*.*.*.*.*.*x", "a" * 200),
        ("(a?){25}a{25}", "a" * 24),
        (".*.*x", "a" * 100_000),
    ],
)
def test_matching_is_linear(pattern, text):
    start = time.monotonic()
    assert not compile_matcher(pattern).search(text)
    assert time.monotonic() - start < 1


@pytest.mark.parametrize("dialect", ["python", "postgres"])
def test_negations_stay_negated_classes(dialect):
    translated = translate("a\\W[\\Dx]", dialect)
    assert "\\u0000" not in translated
    assert re.search(translated, "a-y", re.IGNORECASE)
    assert not re.search(translated, "asy", re.IGNORECASE)
    assert not re.search(translated, "a-5", re.IGNORECASE)
