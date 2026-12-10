"""Runner of a test-vector directory against a `Filtering` instance (FLT-VEC-008).

A vector file is a JSON object whose `cases` array holds the cases; its other keys are defaults of every case. A
case's `fields` is a field list or the name of a list in the directory's `fields.json`. The subdirectory names the
case schema: `operands`, `format`, `parse`, `validate`, `match`, `describe`, `errors` (FLT-VEC-003 to FLT-VEC-007).
"""

import datetime as dt
import json

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from .catalogue import simple_translator
from .filtering import DEFAULT, Filtering

GROUPS = ("operands", "format", "parse", "validate", "match", "describe", "errors")

Status = Literal["passed", "failed", "skipped"]


@dataclass(frozen=True)
class VectorCase:
    """One case of a vector file; `data` has the file's defaults merged in."""

    group: str
    file: Path
    name: str
    data: dict[str, Any]

    @property
    def id(self) -> str:
        """`<group>/<file>:<name>`, unique within a directory."""
        return f"{self.group}/{self.file.name}:{self.name}"


@dataclass(frozen=True)
class CaseResult:
    """The outcome of one case; `message` says what differs or why the case was skipped."""

    case: VectorCase
    status: Status
    message: str = ""


def _same(a: Any, b: Any) -> bool:
    """Structural JSON equality that tells booleans from numbers."""
    if isinstance(a, bool) or isinstance(b, bool):
        return type(a) is type(b) and a == b
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_same(a[key], b[key]) for key in a)
    if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b, strict=True))
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    return type(a) is type(b) and a == b


def _same_error(actual: Any, expected: Any) -> bool:
    if expected is None or actual is None:
        return expected is None and actual is None
    keys = set(expected) | {"code"}
    return all(_same(actual.get(key), expected.get(key)) for key in keys)


def load_cases(directory: str | Path) -> list[VectorCase]:
    """Every case of the vector files in `directory`, by group, file and position."""
    root = Path(directory)
    cases = []
    for group in GROUPS:
        for path in sorted((root / group).glob("*.json")) if (root / group).is_dir() else ():
            content = json.loads(path.read_text(encoding="utf-8"))
            defaults = {key: value for key, value in content.items() if key != "cases"}
            for item in content.get("cases", []):
                cases.append(VectorCase(group, path, item.get("name", ""), {**defaults, **item}))
    return cases


class VectorRunner:
    """Runs vector cases against `filtering`; `translator(locale)` returns the `t` of describe and errors cases (the
    shipped catalogue by default); `now` is the moment relative values count from in match cases without `now`
    (default the current time)."""

    def __init__(
        self,
        directory: str | Path,
        filtering: Filtering | None = None,
        translator: Callable[[str], Callable[..., str]] | None = None,
        now: dt.datetime | None = None,
    ):
        self.directory = Path(directory)
        self.now = now
        self.filtering = filtering or DEFAULT
        self.translator = translator or _default_translator()
        fields_file = self.directory / "fields.json"
        self.field_lists = json.loads(fields_file.read_text(encoding="utf-8")) if fields_file.is_file() else {}

    def cases(self) -> list[VectorCase]:
        """The cases of the directory."""
        return load_cases(self.directory)

    def fields(self, case: VectorCase) -> Any:
        fields = case.data.get("fields", [])
        return self.field_lists[fields] if isinstance(fields, str) else fields

    def run(self, case: VectorCase) -> CaseResult:
        """The outcome of one case."""
        try:
            message = getattr(self, f"_{case.group}")(case)
        except _SkipError as skip:
            return CaseResult(case, "skipped", str(skip))
        except Exception as exc:  # noqa: BLE001 - a raising case is a failing case
            return CaseResult(case, "failed", f"raised {type(exc).__name__}: {exc}")
        return CaseResult(case, "failed", message) if message else CaseResult(case, "passed")

    def run_all(self) -> list[CaseResult]:
        """The outcomes of every case of the directory."""
        return [self.run(case) for case in self.cases()]

    def _record(self, case: VectorCase) -> Any:
        data = case.data
        if "record" in data:
            return data["record"]
        result = self.filtering.parse(data["text"], self.fields(case), locale=data["locale"], zone=data.get("zone"))
        if result.error is not None:
            raise AssertionError(f"parse error {result.error}")
        return result.record

    def _operands(self, case: VectorCase) -> str | None:
        data = case.data
        actual = self.filtering.read(data["kind"], data["text"], data["locale"], data.get("options"), data.get("zone"))
        return None if _same(actual, data["value"]) else f"read {actual!r}, expected {data['value']!r}"

    def _format(self, case: VectorCase) -> str | None:
        data = case.data
        text = self.filtering.format(data["kind"], data["value"], data["locale"])
        if text != data["text"]:
            return f"format gave {text!r}, expected {data['text']!r}"
        back = self.filtering.read(data["kind"], text, data["locale"], data.get("options"), data.get("zone"))
        return None if _same(back, data["value"]) else f"read back {back!r}, expected {data['value']!r}"

    def _parse(self, case: VectorCase) -> str | None:
        data = case.data
        result = self.filtering.parse(data["text"], self.fields(case), locale=data["locale"], zone=data.get("zone"))
        if "error" in data and data["error"] is not None:
            if _same_error(result.error, data["error"]):
                return None
            return f"gave {result.error or result.record!r}, expected error {data['error']!r}"
        if result.error is not None:
            return f"gave error {result.error!r}"
        return None if _same(result.record, data["record"]) else f"gave {result.record!r}"

    def _validate(self, case: VectorCase) -> str | None:
        actual = self.filtering.validate(case.data["record"], self.fields(case))
        expected = case.data.get("error")
        return None if _same_error(actual, expected) else f"gave {actual!r}, expected {expected!r}"

    def _match(self, case: VectorCase) -> str | None:
        from .errors import FilteringError
        from .memory import matcher

        data = case.data
        try:
            predicate = matcher(
                self._record(case),
                self.fields(case),
                collation=data.get("collation", "locale"),
                filtering=self.filtering,
                now=case_now(case) or self.now,
            )
            actual = [index for index, row in enumerate(data["rows"]) if predicate(row)]
        except FilteringError as exc:
            if exc.error["code"].endswith(".collation_unavailable"):
                raise _SkipError("locale collation unavailable") from None
            raise
        return None if actual == list(data["expect"]) else f"matched {actual}, expected {data['expect']}"

    def _describe(self, case: VectorCase) -> str | None:
        data = case.data
        text = self.filtering.describe(self._record(case), self.fields(case), self.translator(data["locale"]))
        return None if text == data["expect"] else f"gave {text!r}, expected {data['expect']!r}"

    def _errors(self, case: VectorCase) -> str | None:
        data = case.data
        text = self.filtering.error_text(data["error"], self.translator(data["locale"]))
        return None if text == data["expect"] else f"gave {text!r}, expected {data['expect']!r}"


def case_now(case: VectorCase) -> dt.datetime | None:
    """The `now` of a match case (an ISO 8601 instant), or None."""
    now = case.data.get("now")
    return None if now is None else dt.datetime.fromisoformat(now)


class _SkipError(Exception):
    pass


def _default_translator() -> Callable[[str], Callable[..., str]]:
    try:
        from .i18n import translator
    except ImportError:
        return simple_translator
    return translator


def run_vectors(directory: str | Path, filtering: Filtering | None = None) -> list[CaseResult]:
    """The failing cases of `directory` run against `filtering` (the default instance when None)."""
    return [result for result in VectorRunner(directory, filtering).run_all() if result.status == "failed"]
