"""The portable regular expression subset (FLT-OPR-005), its matcher and its translation into database dialects."""

import re

from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from .fold import WHITESPACE

META = frozenset("\\.^$|?*+()[]{}/-")
MAX_REPEAT = 1000
MAX_SIZE = 1000

Ranges = tuple[tuple[int, int], ...]

_WORD: Ranges = ((0x30, 0x39), (0x41, 0x5A), (0x5F, 0x5F), (0x61, 0x7A))
_DIGIT: Ranges = ((0x30, 0x39),)
_SPACE: Ranges = tuple(sorted((ord(ch), ord(ch)) for ch in WHITESPACE))
_TERMINATORS: Ranges = ((0x0A, 0x0A), (0x0D, 0x0D), (0x2028, 0x2029))
_SETS = {"d": _DIGIT, "w": _WORD, "s": _SPACE}

Dialect = Literal["python", "postgres"]


class RegexError(ValueError):
    """The pattern is outside the portable subset."""


@dataclass(frozen=True)
class CharSet:
    """The code points of `ranges` and those outside any of `excluded`; the complement of these when `negated`."""

    negated: bool
    ranges: Ranges
    excluded: tuple[Ranges, ...] = ()


@dataclass(frozen=True)
class _Atom:
    kind: str  # "lit", "set", "start", "end", "boundary", "not_boundary", "group"
    value: object = None


@dataclass(frozen=True)
class _Piece:
    atom: _Atom
    quantifier: tuple[int, int | None, bool] | None


_DOT = CharSet(True, _TERMINATORS)
_ASSERTIONS = frozenset(("start", "end", "boundary", "not_boundary"))


def _normalise(ranges: list[tuple[int, int]]) -> Ranges:
    result: list[tuple[int, int]] = []
    for low, high in sorted(ranges):
        if result and low <= result[-1][1] + 1:
            result[-1] = (result[-1][0], max(result[-1][1], high))
        else:
            result.append((low, high))
    return tuple(result)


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
            if quantifier is not None and atom.kind in _ASSERTIONS:
                raise self.fail()
            pieces.append(_Piece(atom, quantifier))
        return pieces

    def atom(self) -> _Atom:
        ch = self.peek()
        if ch == ".":
            self.index += 1
            return _Atom("set", _DOT)
        if ch == "^":
            self.index += 1
            return _Atom("start")
        if ch == "$":
            self.index += 1
            return _Atom("end")
        if ch == "\\":
            letter = self.escape()
            if letter == "b":
                return _Atom("boundary")
            if letter == "B":
                return _Atom("not_boundary")
            if letter in "dDwWsS":
                return _Atom("set", CharSet(letter.isupper(), _SETS[letter.lower()]))
            return _Atom("lit", ord(letter))
        if ch == "[":
            return _Atom("set", self.char_class())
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
        return _Atom("lit", ord(ch))

    def escape(self) -> str:
        ch = self.peek(1)
        if ch is None or (ch not in "dDwWsSbB" and ch not in META):
            raise self.fail()
        self.index += 2
        return ch

    def char_class(self) -> CharSet:
        self.index += 1
        negated = self.peek() == "^"
        if negated:
            self.index += 1
        ranges: list[tuple[int, int]] = []
        excluded: list[Ranges] = []
        items = 0
        while True:
            ch = self.peek()
            if ch is None:
                raise self.fail()
            if ch == "]":
                if not items:
                    raise self.fail()
                self.index += 1
                return CharSet(negated, _normalise(ranges), tuple(excluded))
            items += 1
            if ch == "\\":
                letter = self.escape()
                if letter in "bB":
                    raise self.fail()
                if letter in "dws":
                    ranges.extend(_SETS[letter])
                elif letter in "DWS":
                    excluded.append(_SETS[letter.lower()])
                else:
                    ranges.append((ord(letter), ord(letter)))
                continue
            self.index += 1
            end = self.peek(1)
            if self.peek() == "-" and end is not None and end not in "\\]":
                if ord(end) < ord(ch):
                    raise self.fail()
                self.index += 2
                ranges.append((ord(ch), ord(end)))
            else:
                ranges.append((ord(ch), ord(ch)))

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


def _measure(branches: list[list[_Piece]]) -> tuple[int, bool]:
    """The size of the pattern and whether it contains an unbounded quantifier; raises for one nested under another."""
    size = 0
    found = False
    for branch in branches:
        for piece in branch:
            if piece.atom.kind == "group":
                atom_size, inner = _measure(piece.atom.value)  # type: ignore[arg-type]
            else:
                atom_size, inner = 1, False
            copies = 1
            outer = False
            if piece.quantifier is not None:
                low, high, _lazy = piece.quantifier
                outer = high is None
                copies = max(1, low if high is None else high)
            if inner and outer:
                raise RegexError("Nested unbounded quantifiers")
            size += atom_size * copies
            found = found or inner or outer
    return size, found


@lru_cache(maxsize=512)
def parse_pattern(pattern: str) -> list[list[_Piece]]:
    """The syntax tree of `pattern`; raises `RegexError` outside the subset."""
    parser = _Parser(pattern)
    tree = parser.pattern()
    if parser.index != len(pattern):
        raise parser.fail()
    if _measure(tree)[0] > MAX_SIZE:
        raise RegexError(f"Regular expression larger than {MAX_SIZE}: {pattern!r}")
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


_CASED_END = 0x20000
"""No code point from here on has a lower-case mapping."""

_variant_table: dict[int, tuple[int, ...]] = {}


def _canon(cp: int) -> int:
    """The default lower-case mapping of `cp` when it is one code point, else `cp`."""
    lower = chr(cp).lower()
    return ord(lower) if len(lower) == 1 else cp


def _variants() -> dict[int, tuple[int, ...]]:
    if not _variant_table:
        classes: dict[int, set[int]] = {}
        for cp in range(_CASED_END):
            canon = _canon(cp)
            if canon != cp:
                classes.setdefault(canon, set()).add(cp)
        for canon, members in classes.items():
            if _canon(canon) == canon:
                members.add(canon)
            _variant_table[canon] = tuple(sorted(members))
    return _variant_table


def case_variants(cp: int) -> tuple[int, ...]:
    """The code points that match `cp` case-insensitively (FLT-OPR-005), `cp` included."""
    if cp >= _CASED_END:
        return (cp,)
    return _variants().get(_canon(cp), (cp,))


def _in_ranges(cp: int, ranges: Ranges) -> bool:
    return any(low <= cp <= high for low, high in ranges)


def set_matches(char_set: CharSet, cp: int) -> bool:
    """Whether `cp` matches `char_set` case-insensitively (FLT-OPR-005)."""
    variants = case_variants(cp)
    inside = any(_in_ranges(v, char_set.ranges) for v in variants) or any(
        not any(_in_ranges(v, base) for v in variants) for base in char_set.excluded
    )
    return inside != char_set.negated


_WORD_SET = CharSet(False, _WORD)

_CHAR, _SPLIT, _JMP, _ASSERT, _MATCH = range(5)


class _Program:
    """Instructions: consume one code point, split, jump, assert, match."""

    def __init__(self) -> None:
        self.code: list[list] = []

    def emit(self, *instruction: object) -> int:
        self.code.append(list(instruction))
        return len(self.code) - 1

    def pattern(self, branches: list[list[_Piece]]) -> None:
        exits = []
        for branch in branches[:-1]:
            split = self.emit(_SPLIT, len(self.code) + 1, None)
            self.branch(branch)
            exits.append(self.emit(_JMP, None))
            self.code[split][2] = len(self.code)
        self.branch(branches[-1])
        for jump in exits:
            self.code[jump][1] = len(self.code)

    def branch(self, pieces: list[_Piece]) -> None:
        for piece in pieces:
            if piece.quantifier is None:
                self.atom(piece.atom)
                continue
            low, high, _lazy = piece.quantifier
            for _ in range(low):
                self.atom(piece.atom)
            if high is None:
                split = self.emit(_SPLIT, len(self.code) + 1, None)
                self.atom(piece.atom)
                self.emit(_JMP, split)
                self.code[split][2] = len(self.code)
            else:
                for _ in range(high - low):
                    split = self.emit(_SPLIT, len(self.code) + 1, None)
                    self.atom(piece.atom)
                    self.code[split][2] = len(self.code)

    def atom(self, atom: _Atom) -> None:
        if atom.kind == "group":
            self.pattern(atom.value)  # type: ignore[arg-type]
        elif atom.kind == "lit":
            variants = frozenset(case_variants(atom.value))  # type: ignore[arg-type]
            self.emit(_CHAR, variants.__contains__)
        elif atom.kind == "set":
            char_set: CharSet = atom.value  # type: ignore[assignment]
            self.emit(_CHAR, lambda cp: set_matches(char_set, cp))
        else:
            self.emit(_ASSERT, atom.kind)


class _State:
    """The program positions to enter before a code point, with the context of the assertions."""

    __slots__ = ("entry", "at_start", "prev_word", "next", "final")

    def __init__(self, entry: tuple[int, ...], at_start: bool, prev_word: bool):
        self.entry = entry
        self.at_start = at_start
        self.prev_word = prev_word
        self.next: dict[str, _State | bool] = {}
        self.final: bool | None = None


_MAX_STATES = 1000


class Matcher:
    """A pattern of the subset (FLT-OPR-005) as a program whose positions advance together, one code point at a
    time: the work is linear in the length of the text. Transitions are cached per state (a lazy automaton)."""

    def __init__(self, pattern: str):
        program = _Program()
        program.pattern(parse_pattern(pattern))
        program.emit(_MATCH)
        self._code = program.code
        self._states: dict[tuple[tuple[int, ...], bool, bool], _State] = {}
        self._words: dict[str, bool] = {}

    def _state(self, entry: tuple[int, ...], at_start: bool, prev_word: bool) -> _State:
        key = (entry, at_start, prev_word)
        state = self._states.get(key)
        if state is None:
            if len(self._states) >= _MAX_STATES:
                self._states = {}
            state = self._states[key] = _State(entry, at_start, prev_word)
        return state

    def _closure(self, state: _State, at_end: bool, next_word: bool) -> tuple[list[int], bool]:
        """The consuming positions reachable from the state's entry, and whether the match is reachable."""
        code = self._code
        seen: set[int] = set()
        chars: list[int] = []
        stack = list(reversed(state.entry))
        while stack:
            pc = stack.pop()
            if pc in seen:
                continue
            seen.add(pc)
            op = code[pc]
            if op[0] == _CHAR:
                chars.append(pc)
            elif op[0] == _SPLIT:
                stack.append(op[2])
                stack.append(op[1])
            elif op[0] == _JMP:
                stack.append(op[1])
            elif op[0] == _ASSERT:
                kind = op[1]
                if (
                    (kind == "start" and state.at_start)
                    or (kind == "end" and at_end)
                    or (kind == "boundary" and state.prev_word != next_word)
                    or (kind == "not_boundary" and state.prev_word == next_word)
                ):
                    stack.append(pc + 1)
            else:
                return chars, True
        return chars, False

    def _step(self, state: _State, ch: str) -> "_State | bool":
        cp = ord(ch)
        word = set_matches(_WORD_SET, cp)
        chars, matched = self._closure(state, False, word)
        result: _State | bool
        if matched:
            result = True
        else:
            entry = {0}
            entry.update(pc + 1 for pc in chars if self._code[pc][1](cp))
            result = self._state(tuple(sorted(entry)), False, word)
        state.next[ch] = result
        return result

    def search(self, text: str) -> bool:
        """Whether the pattern matches anywhere in `text`, case-insensitively."""
        state = self._state((0,), True, False)
        for ch in text:
            following = state.next.get(ch)
            if following is None:
                following = self._step(state, ch)
            if following is True:
                return True
            state = following  # type: ignore[assignment]
        if state.final is None:
            state.final = self._closure(state, True, False)[1]
        return state.final


@lru_cache(maxsize=512)
def compile_matcher(pattern: str) -> Matcher:
    """The matcher of `pattern`; raises `RegexError` outside the subset."""
    return Matcher(pattern)


def _code(cp: int) -> str:
    return f"\\u{cp:04x}" if cp <= 0xFFFF else f"\\U{cp:08x}"


def _escape(cp: int) -> str:
    ch = chr(cp)
    if cp < 0x20 or ch in WHITESPACE or 0x7F <= cp <= 0x9F:
        return _code(cp)
    return re.escape(ch)


def _ranges(ranges: Ranges) -> str:
    return "".join(_code(low) if low == high else f"{_code(low)}-{_code(high)}" for low, high in ranges)


def _set(char_set: CharSet) -> str:
    """The translated set. Every negation stays a negated class, never an explicit complement, which
    case-insensitive matching would widen to the case variants of the excluded code points."""
    positive = f"[{_ranges(char_set.ranges)}]" if char_set.ranges else ""
    excluded = [_ranges(base) for base in char_set.excluded]
    if not char_set.negated:
        options = ([positive] if positive else []) + [f"[^{base}]" for base in excluded]
        return options[0] if len(options) == 1 else f"(?:{'|'.join(options)})"
    if not excluded:
        return f"[^{_ranges(char_set.ranges)}]"
    lookaheads = (f"(?!{positive})" if positive else "") + "".join(f"(?=[{base}])" for base in excluded[1:])
    return f"(?:{lookaheads}[{excluded[0]}])"


_BOUNDARY = "(?:(?<=[{w}])(?![{w}])|(?<![{w}])(?=[{w}]))".format(w=_ranges(_WORD))
_NOT_BOUNDARY = "(?:(?<=[{w}])(?=[{w}])|(?<![{w}])(?![{w}]))".format(w=_ranges(_WORD))


def _atom(atom: _Atom, dialect: Dialect) -> str:
    """The translated atom."""
    if atom.kind == "lit":
        return _escape(atom.value)  # type: ignore[arg-type]
    if atom.kind == "set":
        return _set(atom.value)  # type: ignore[arg-type]
    if atom.kind == "start":
        return "^"
    if atom.kind == "end":
        return "\\Z"
    if atom.kind == "boundary":
        return _BOUNDARY
    if atom.kind == "not_boundary":
        return _NOT_BOUNDARY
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
