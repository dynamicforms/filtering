import pytest

pytest.importorskip("vue_i18n")

from .catalogue import simple_translator  # noqa: E402
from .i18n import translator  # noqa: E402


def test_translator_renders_the_catalogue_with_the_en_fallback():
    t = translator("sl-SI", {"en": {"filtering": {"extra": "Extra {n}"}}})
    assert t("filtering.errors.too_long", {"limit": 5}) == "Iskalno besedilo je daljše od 5 znakov."
    assert t("filtering.extra", {"n": 1}) == "Extra 1"


def test_messages_override_the_catalogue():
    t = translator("en", {"en": {"filtering": {"describe": {"and": " & "}}}})
    assert t("filtering.describe.and") == " & "
    assert t("filtering.describe.or") == " or "


@pytest.mark.parametrize("locale", ["en", "sl"])
def test_simple_translator_agrees_with_vue_i18n(locale):
    params = {"field": "Age", "value": "x", "column": 3, "limit": 4, "operator": "gt", "zone": "Z", "version": 2}
    full, simple = translator(locale), simple_translator(locale)
    for key in ("errors.invalid_value", "errors.missing_operand", "describe.op.between", "help.kinds.text.items.order"):
        assert simple(f"filtering.{key}", params) == full(f"filtering.{key}", params)
