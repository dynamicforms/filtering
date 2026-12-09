"""The portable regular expression subset (FLT-OPR-005) and its translation (FLT-OPR-006)."""

import re

from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from .fold import WHITESPACE

META = frozenset("\\.^$|?*+()[]{}/-")
MAX_REPEAT = 1000

_WORD = ((0x30, 0x39), (0x41, 0x5A), (0x5F, 0x5F), (0x61, 0x7A))
_DIGIT = ((0x30, 0x39),)
_SPACE = tuple(sorted((ord(ch), ord(ch)) for ch in WHITESPACE))
_SETS = {"d": _DIGIT, "w": _WORD, "s": _SPACE}

Dialect = Literal["python", "postgres"]


class RegexError(ValueError):
    """The pattern is outside the portable subset."""


@dataclass(frozen=True)
class _Atom:
    kind: str  # "lit", "dot", "start", "end", "esc", "class", "group"
    value: object = None


@dataclass(frozen=True)
class _Piece:
    atom: _Atom
    quantifier: tuple[int, int | None, bool] | None


def _is_assertion(atom: _Atom) -> bool:
    return atom.kind in ("start", "end") or (atom.kind == "esc" and atom.value in ("b", "B"))


class _Parser:
    def __init__(self, pattern: str):
        self.text = pattern
        self.index = 0

    def peek(self, offset: int = 0) -> str | None:
        index = self.index + offset
        return self.text[index] if index < len(self.text) else None

    def fail(self) -> RegexError:
        return RegexError(f"Unsupported regular expression at {self.index}: {self.text!r}")

    def pattern(self) -> list[list[_Piece]]:
        branches = [self.branch()]
        while self.peek() == "|":
            self.index += 1
            branches.append(self.branch())
        return branches

    def branch(self) -> list[_Piece]:
        pieces: list[_Piece] = []
        while self.peek() is not None and self.peek() not in "|)":
            atom = self.atom()
            quantifier = self.quantifier()
            if quantifier is not None and _is_assertion(atom):
                raise self.fail()
            pieces.append(_Piece(atom, quantifier))
        return pieces

    def atom(self) -> _Atom:
        ch = self.peek()
        if ch == ".":
            self.index += 1
            return _Atom("dot")
        if ch == "^":
            self.index += 1
            return _Atom("start")
        if ch == "$":
            self.index += 1
            return _Atom("end")
        if ch == "\\":
            return _Atom("esc", self.escape())
        if ch == "[":
            return self.char_class()
        if ch == "(":
            self.index += 1
            if self.peek() == "?":
                if self.peek(1) != ":":
                    raise self.fail()
                self.index += 2
            content = self.pattern()
            if self.peek() != ")":
                raise self.fail()
            self.index += 1
            return _Atom("group", content)
        if ch is None or ch in META:
            raise self.fail()
        self.index += 1
        return _Atom("lit", ch)

    def escape(self) -> str:
        ch = self.peek(1)
        if ch is None or (ch not in "dDwWsSbB" and ch not in META):
            raise self.fail()
        self.index += 2
        return ch

    def char_class(self) -> _Atom:
        self.index += 1
        negated = self.peek() == "^"
        if negated:
            self.index += 1
        items: list[tuple] = []
        while True:
            ch = self.peek()
            if ch is None:
                raise self.fail()
            if ch == "]":
                if not items:
                    raise self.fail()
                self.index += 1
                return _Atom("class", (negated, tuple(items)))
            if ch == "\\":
                letter = self.escape()
                if letter in "bB":
                    raise self.fail()
                items.append(("esc", letter))
                continue
            self.index += 1
            if self.peek() == "-" and self.peek(1) is not None and self.peek(1) not in "\\]":
                end = self.peek(1)
                if ord(end) < ord(ch):
                    raise self.fail()
                self.index += 2
                items.append(("range", ch, end))
            else:
                items.append(("char", ch))

    def integer(self) -> int:
        start = self.index
        while self.peek() is not None and self.peek() in "0123456789":
            self.index += 1
        if start == self.index:
            raise self.fail()
        return int(self.text[start : self.index])

    def quantifier(self) -> tuple[int, int | None, bool] | None:
        ch = self.peek()
        if ch == "*":
            low, high = 0, None
            self.index += 1
        elif ch == "+":
            low, high = 1, None
            self.index += 1
        elif ch == "?":
            low, high = 0, 1
            self.index += 1
        elif ch == "{":
            self.index += 1
            low = self.integer()
            high = low
            if self.peek() == ",":
                self.index += 1
                high = None if self.peek() == "}" else self.integer()
            if self.peek() != "}" or low > MAX_REPEAT or (high is not None and not low <= high <= MAX_REPEAT):
                raise self.fail()
            self.index += 1
        else:
            return None
        lazy = self.peek() == "?"
        if lazy:
            self.index += 1
        return low, high, lazy


def _unbounded(branches: list[list[_Piece]]) -> bool:
    """Whether the pattern contains an unbounded quantifier; raises for one nested under another."""
    found = False
    for branch in branches:
        for piece in branch:
            inner = _unbounded(piece.atom.value) if piece.atom.kind == "group" else False  # type: ignore[arg-type]
            outer = piece.quantifier is not None and piece.quantifier[1] is None
            if inner and outer:
                raise RegexError("Nested unbounded quantifiers")
            found = found or inner or outer
    return found


@lru_cache(maxsize=512)
def parse_pattern(pattern: str) -> list[list[_Piece]]:
    """The syntax tree of `pattern`; raises `RegexError` outside the subset."""
    parser = _Parser(pattern)
    tree = parser.pattern()
    if parser.index != len(pattern):
        raise parser.fail()
    _unbounded(tree)
    return tree


def check(pattern: str, max_length: int) -> bool:
    """Whether `pattern` belongs to the subset and has at most `max_length` code points."""
    if len(pattern) > max_length:
        return False
    try:
        parse_pattern(pattern)
    except RegexError:
        return False
    return True


def _code(cp: int) -> str:
    return f"\\u{cp:04x}" if cp <= 0xFFFF else f"\\U{cp:08x}"


def _escape(ch: str) -> str:
    cp = ord(ch)
    if cp < 0x20 or ch in WHITESPACE or 0x7F <= cp <= 0x9F:
        return _code(cp)
    return re.escape(ch)


def _ranges(ranges: tuple[tuple[int, int], ...]) -> str:
    return "".join(_code(low) if low == high else f"{_code(low)}-{_code(high)}" for low, high in ranges)


def _complement(ranges: tuple[tuple[int, int], ...], dialect: Dialect) -> tuple[tuple[int, int], ...]:
    result = []
    low = 1 if dialect == "postgres" else 0
    for start, end in sorted(ranges):
        if start > low:
            result.append((low, start - 1))
        low = max(low, end + 1)
    if low <= 0x10FFFF:
        result.append((low, 0x10FFFF))
    return tuple(result)


def _set(letter: str, dialect: Dialect) -> tuple[tuple[int, int], ...]:
    ranges = _SETS[letter.lower()]
    return _complement(ranges, dialect) if letter.isupper() else ranges


_BOUNDARY = "(?:(?<=[{w}])(?![{w}])|(?<![{w}])(?=[{w}]))".format(w=_ranges(_WORD))
_NOT_BOUNDARY = "(?:(?<=[{w}])(?=[{w}])|(?<![{w}])(?![{w}]))".format(w=_ranges(_WORD))
_DOT = "[^\\u000a\\u000d\\u2028\\u2029]"


def _atom(atom: _Atom, dialect: Dialect) -> str:
    """The translated atom."""
    if atom.kind == "lit":
        return _escape(atom.value)  # type: ignore[arg-type]
    if atom.kind == "dot":
        return _DOT
    if atom.kind == "start":
        return "^"
    if atom.kind == "end":
        return "\\Z"
    if atom.kind == "esc":
        letter: str = atom.value  # type: ignore[assignment]
        if letter == "b":
            return _BOUNDARY
        if letter == "B":
            return _NOT_BOUNDARY
        if letter in "dDwWsS":
            return f"[{_ranges(_set(letter, dialect))}]"
        return _escape(letter)
    if atom.kind == "class":
        negated, items = atom.value  # type: ignore[misc]
        parts = []
        for item in items:
            if item[0] == "char":
                parts.append(_escape(item[1]))
            elif item[0] == "range":
                parts.append(f"{_escape(item[1])}-{_escape(item[2])}")
            elif item[1] in "dDwWsS":
                parts.append(_ranges(_set(item[1], dialect)))
            else:
                parts.append(_escape(item[1]))
        return f"[{'^' if negated else ''}{''.join(parts)}]"
    return f"(?:{_pattern(atom.value, dialect)})"  # type: ignore[arg-type]


def _quantifier(quantifier: tuple[int, int | None, bool]) -> str:
    low, high, lazy = quantifier
    if (low, high) == (0, None):
        text = "*"
    elif (low, high) == (1, None):
        text = "+"
    elif (low, high) == (0, 1):
        text = "?"
    elif high == low:
        text = f"{{{low}}}"
    elif high is None:
        text = f"{{{low},}}"
    else:
        text = f"{{{low},{high}}}"
    return text + ("?" if lazy else "")


def _pattern(branches: list[list[_Piece]], dialect: Dialect) -> str:
    result = []
    for branch in branches:
        parts = []
        for piece in branch:
            text = _atom(piece.atom, dialect)
            if piece.quantifier is not None:
                text += _quantifier(piece.quantifier)
            parts.append(text)
        result.append("".join(parts))
    return "|".join(result)


def translate(pattern: str, dialect: Dialect = "python") -> str:
    """`pattern` in the native dialect, case-insensitive matching left to the caller; raises `RegexError`."""
    return _pattern(parse_pattern(pattern), dialect)


@lru_cache(maxsize=512)
def compile_python(pattern: str) -> re.Pattern[str]:
    """`pattern` compiled with `re.IGNORECASE`; raises `RegexError` outside the subset."""
    try:
        return re.compile(translate(pattern), re.IGNORECASE)
    except re.error as exc:
        raise RegexError(str(exc)) from exc
