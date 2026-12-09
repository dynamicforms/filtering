import pytest

from .regex import check, compile_python, translate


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
    ],
)
def test_translated_semantics(pattern, text, found):
    assert (compile_python(pattern).search(text) is not None) is found


def test_postgres_translation_leaves_out_nul():
    assert "\\u0000" not in translate("\\D", "postgres")
    assert "\\u0000" in translate("\\D", "python")
