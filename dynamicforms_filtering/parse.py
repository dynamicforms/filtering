"""The text-to-record parser of the search syntax (docs/guide/syntax.md)."""

import re

from dataclasses import dataclass
from typing import Any, NamedTuple, TYPE_CHECKING

from .errors import error, ErrorObject
from .fields import FieldDefinition
from .fold import fold_marks, WHITESPACE
from .kinds.base import Alternative, KindContext, Node
from .kinds.relative import needs_relative_zone
from .periods import zone_info
from .regex import check

if TYPE_CHECKING:
    from .filtering import Filtering

# Opening quote → its closing quote. A run opened by one closes only with its partner.
QUOTES = {'"': '"', "„": "“", "“": "”", "»": "«", "«": "»"}


class ParseResult(NamedTuple):
    """The record of a parse, or its error; exactly one of them is not None."""

    record: dict[str, Any] | None
    error: ErrorObject | None


@dataclass(frozen=True)
class _Char:
    ch: str
    position: int
    quoted: bool = False
    mark: bool = False

    def syntax(self, ch: str) -> bool:
        return self.ch == ch and not self.quoted and not self.mark


@dataclass
class _Token:
    chars: list[_Char]
    start: int
    end: int


class _ParseError(Exception):
    def __init__(self, error: ErrorObject):
        super().__init__(error["code"])
        self.error = error


def _fail(code: str, position: int, **params: Any) -> _ParseError:
    return _ParseError(error(code, position=position, **params))


def tokenize(text: str) -> tuple[list[_Token], int | None]:
    """The tokens of `text` and the position of an unclosed quote; the token with that quote is left out."""
    tokens: list[_Token] = []
    current: _Token | None = None
    closer: str | None = None
    opened = -1
    for position, ch in enumerate(text):
        if closer is None and ch in WHITESPACE:
            if current is not None:
                tokens.append(current)
            current = None
            continue
        if current is None:
            current = _Token([], position, position)
        current.end = position + 1
        if closer is None and ch in QUOTES:
            closer, opened = QUOTES[ch], position
            current.chars.append(_Char(ch, position, mark=True))
        elif closer is not None and ch == closer:
            closer = None
            current.chars.append(_Char(ch, position, mark=True))
        else:
            current.chars.append(_Char(ch, position, quoted=closer is not None))
    if closer is not None:
        return tokens, opened
    if current is not None:
        tokens.append(current)
    return tokens, None


def _content(chars: list[_Char]) -> list[_Char]:
    return [c for c in chars if not c.mark]


def _text(chars: list[_Char]) -> str:
    return "".join(c.ch for c in chars if not c.mark)


def _split(chars: list[_Char]) -> list[list[_Char]]:
    parts: list[list[_Char]] = [[]]
    for c in chars:
        if c.syntax(";"):
            parts.append([])
        else:
            parts[-1].append(c)
    return [part for part in parts if _content(part)]


# Kinds whose operands are unit sequences: durations and relative offsets.
_UNIT_KINDS = frozenset(("duration", "date", "datetime", "time"))
_UNIT_LEAD = re.compile(r"(min|[dhs])(?![a-z])", re.IGNORECASE | re.ASCII)
_NUMBER_LEAD = re.compile(r"[0-9]+(min|[dhs])(?![a-z])", re.IGNORECASE | re.ASCII)
_ENDS_WITH_UNIT = re.compile(r"[0-9](min|[dhs])$", re.IGNORECASE | re.ASCII)
_DIGITS = re.compile(r"[0-9]+")
_UNIT_ORDER = ("d", "h", "min", "s")


def _follows(last: re.Match | None, following: re.Match | None) -> bool:
    """Whether the unit of `following` comes after the unit of `last` in a sequence (`h` after `d`)."""
    if last is None or following is None:
        return False
    return _UNIT_ORDER.index(following[1].lower()) > _UNIT_ORDER.index(last[1].lower())


class _Parser:
    def __init__(self, filtering: "Filtering", text: str, fields: tuple[FieldDefinition, ...], context: KindContext):
        self.filtering = filtering
        self.text = text
        self.fields = fields
        self.context = context
        self.symbols = sorted(filtering.operators.items(), key=lambda item: -len(item[1]))

    def alternative(self, chars: list[_Char]) -> Alternative:
        """One alternative, recognised in order: regex, comparison, `=""`, `=`, extension operator, range, plain."""
        content = _content(chars)
        position = chars[0].position
        source = self.text[position : chars[-1].position + 1]
        first = content[0]

        def make(operator: str, *operands: str | None) -> Alternative:
            return Alternative(operator, operands, source, position)

        if len(content) >= 3 and first.syntax("/") and content[-1].syntax("/"):
            pattern = "".join(c.ch for c in content[1:-1])
            if not check(pattern, self.filtering.limits.regex_length):
                raise _fail("invalid_regex", first.position)
            return make("regex", pattern)
        if first.syntax(">") or first.syntax("<"):
            length = 2 if len(content) > 1 and content[1].syntax("=") else 1
            operator = {">": "gt", "<": "lt"}[first.ch] + ("e" if length == 2 else "")
            return make(operator, self.operand(content[length:], first.position))
        if len(chars) == 3 and chars[0].syntax("=") and chars[1].mark and chars[2].mark:
            return make("empty")
        if first.syntax("="):
            return make("eq", self.operand(content[1:], first.position))
        for name, symbol in self.symbols:
            if len(content) >= len(symbol) and all(c.syntax(s) for c, s in zip(content, symbol, strict=False)):
                return make(name, self.operand(content[len(symbol) :], first.position))
        for index in range(len(content) - 1):
            if content[index].syntax(".") and content[index + 1].syntax("."):
                low, high = content[:index], content[index + 2 :]
                if not low and not high:
                    raise _fail("empty_range", content[index].position)
                return make("range", _text(low) or None, _text(high) or None)
        return make("plain", _text(content))

    @staticmethod
    def operand(chars: list[_Char], position: int) -> str:
        if not chars:
            raise _fail("missing_operand", position)
        return _text(chars)

    def prefix_fields(self, prefix: list[_Char]) -> list[FieldDefinition]:
        content = _content(prefix)
        if not content:
            return []
        exact = all(c.quoted for c in content)
        folded = fold_marks(_text(content), self.context.locale)

        def matches(name: str) -> bool:
            name = fold_marks(name, self.context.locale)
            return name == folded if exact else folded in name

        return [
            definition
            for definition in self.fields
            if definition.label and any(matches(name) for name in (definition.label, *definition.aliases) if name)
        ]

    def has_unit_prefix(self, token: _Token) -> bool:
        """Whether `token` is a term with a prefix that names a field of a kind in `_UNIT_KINDS`."""
        chars = token.chars
        body = chars[1:] if chars and chars[0].syntax("!") else chars
        colon = self.colon(body)
        if colon is None:
            return False
        kinds = (kind for definition in self.prefix_fields(body[:colon]) for kind in definition.kinds)
        return any(kind in _UNIT_KINDS for kind in kinds)

    @staticmethod
    def plain(tokens: list[_Token], index: int) -> bool:
        """Whether `tokens[index]` exists and has no quoted or quote characters."""
        return index < len(tokens) and not any(c.quoted or c.mark for c in tokens[index].chars)

    def join_units(self, tokens: list[_Token]) -> list[_Token]:
        """`tokens` with the spaces inside a unit sequence of a prefixed duration or relative term removed: a number
        and its unit (`walk:<5 min`), and the next number of a sequence after a larger unit (`walk:<1 h 30 min`)."""
        joined: list[_Token] = []
        index = 0
        while index < len(tokens):
            token = tokens[index]
            if not self.has_unit_prefix(token):
                joined.append(token)
                index += 1
                continue
            chars, end = token.chars, token.end
            while index + 1 < len(tokens):
                following = tokens[index + 1]
                last = chars[-1]
                if last.quoted or last.mark or not self.plain(tokens, index + 1):
                    break
                text = _text(following.chars)
                tail = "".join(c.ch for c in chars[-4:])
                after_number = last.ch in "0123456789" and _UNIT_LEAD.match(text) is not None
                if _DIGITS.fullmatch(text) is not None:
                    unit = _UNIT_LEAD.match(_text(tokens[index + 2].chars)) if self.plain(tokens, index + 2) else None
                else:
                    unit = _NUMBER_LEAD.match(text)
                after_unit = _follows(_ENDS_WITH_UNIT.search(tail), unit)
                if not after_number and not after_unit:
                    break
                chars, end = [*chars, *following.chars], following.end
                index += 1
            joined.append(_Token(chars, token.start, end))
            index += 1
        return joined

    def term(self, token: _Token) -> Node | None:
        chars = token.chars
        negated = bool(chars) and chars[0].syntax("!")
        body = chars[1:] if negated else chars

        matched: list[FieldDefinition] = []
        value = body
        colon = self.colon(body)
        if colon is not None:
            matched = self.prefix_fields(body[:colon])
            if matched:
                value = body[colon + 1 :]
        parts = _split(value)
        if not parts:
            if matched:
                raise _fail("empty_value", body[colon].position)  # type: ignore[index]
            if negated:
                raise _fail("empty_negation", token.start)
            return None

        candidates: list[tuple[int, int, ErrorObject]] = []
        alternatives: list[Alternative] = []
        for part in parts:
            try:
                alternatives.append(self.alternative(part))
            except _ParseError as failure:
                candidates.append((failure.error["position"], len(candidates), failure.error))
                break

        # Every field of the set (list order), every kind of the field (definition order), every alternative (text
        # order) resolves to a node or declines; the term's `any` lists the nodes in that order.
        field_set = matched or [definition for definition in self.fields if definition.search]
        resolved: dict[tuple[int, int, int], Node] = {}
        unresolved: ErrorObject | None = None
        for index, alternative in enumerate(alternatives):
            accepted = False
            for f_index, definition in enumerate(field_set):
                for k_index, kind_name in enumerate(definition.kinds):
                    kind = self.filtering.kind(kind_name)
                    if alternative.operator not in kind.syntax:
                        continue
                    accepted = True
                    node = kind.resolve(alternative, definition, self.context)
                    if node is not None:
                        resolved[(f_index, k_index, index)] = node
            # Only a prefixed term reports an alternative no field resolves, with the first matched field's label.
            if matched and unresolved is None and not any(key[2] == index for key in resolved):
                label = matched[0].label
                position = alternative.position
                if accepted:
                    unresolved = error(
                        "invalid_value", position=position, value=_operand_text(alternative), field=label
                    )
                else:
                    unresolved = error(
                        "unsupported_operator", position=position, operator=alternative.operator, field=label
                    )
        if unresolved is not None:
            candidates.append((unresolved["position"], len(candidates), unresolved))

        nodes = [resolved[key] for key in sorted(resolved)]
        if self.context.zone is None and any(self.needs_zone(node) for node in nodes):
            candidates.append((token.start, len(candidates), error("zone_required", position=token.start)))
        if candidates:  # the first error in text order
            raise _ParseError(min(candidates, key=lambda candidate: candidate[:2])[2])

        annotation: dict[str, Any] = {
            "text": self.text[token.start : token.end],
            "position": token.start,
            "fields": [definition.name for definition in matched] if matched else None,
        }
        if negated:
            annotation["negated"] = True
        node: Node = {"any": nodes, "term": annotation}
        return {"not": node} if negated else node

    @staticmethod
    def colon(body: list[_Char]) -> int | None:
        """Index of the first unquoted `:` after the first content code point, or None."""
        seen = False
        for index, c in enumerate(body):
            if c.mark:
                continue
            if seen and c.syntax(":"):
                return index
            seen = True
        return None

    def needs_zone(self, node: Node) -> bool:
        if "field" in node:
            return self.filtering.kind(node["kind"]).needs_zone or needs_relative_zone(node)
        children = node.get("all") or node.get("any") or ([node["not"]] if "not" in node else [])
        return any(self.needs_zone(child) for child in children)


def _operand_text(alternative: Alternative) -> str:
    if alternative.operator == "range":
        low, high = alternative.operands
        return f"{low or ''}..{high or ''}"
    return alternative.operands[0] if alternative.operands else ""  # type: ignore[return-value]


def count_conditions(node: Node) -> int:
    """The number of conditions in `node`."""
    if "field" in node:
        return 1
    if "not" in node:
        return count_conditions(node["not"])
    return sum(count_conditions(child) for child in node.get("all", node.get("any", [])))


def depth(node: Node) -> int:
    """The number of group levels on the longest path from `node` to a condition."""
    if "field" in node:
        return 0
    if "not" in node:
        return 1 + depth(node["not"])
    return 1 + max((depth(child) for child in node.get("all", node.get("any", []))), default=0)


def parse_text(
    filtering: "Filtering", text: str, fields: tuple[FieldDefinition, ...], locale: str, zone: str | None
) -> ParseResult:
    """`text` as a record over `fields`; see `Filtering.parse`. Positions count code points. The record has `version`,
    `locale`, `zone` when given and `where`: an `all` of the term nodes in text order, None for a text without terms."""
    limits = filtering.limits
    if zone is not None and zone_info(zone) is None:
        return ParseResult(None, error("unknown_zone", zone=zone))
    if len(text) > limits.text_length:
        return ParseResult(None, error("too_long", position=limits.text_length, limit=limits.text_length))
    context = KindContext(locale, filtering.conventions(locale), zone, filtering)
    parser = _Parser(filtering, text, fields, context)
    tokens, unclosed = tokenize(text)
    nodes: list[Node] = []
    conditions = 0
    try:
        for token in parser.join_units(tokens):
            node = parser.term(token)
            if node is None:
                continue
            conditions += count_conditions(node)
            if conditions > limits.conditions:
                raise _fail("too_complex", token.start, limit=limits.conditions)
            if 1 + depth(node) > limits.depth:
                raise _fail("too_complex", token.start, limit=limits.depth)
            nodes.append(node)
    except _ParseError as failure:
        return ParseResult(None, failure.error)
    if unclosed is not None:
        return ParseResult(None, error("unterminated_quote", position=unclosed))
    record: dict[str, Any] = {"version": 1, "locale": locale}
    if zone is not None:
        record["zone"] = zone
    record["where"] = {"all": nodes} if nodes else None
    return ParseResult(record, None)
