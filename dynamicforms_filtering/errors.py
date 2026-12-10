"""Error objects (FLT-ERR-001) and the exception that carries one."""

from typing import Any, NotRequired, TypedDict

ERROR_NAMESPACE = "filtering"


class ErrorObject(TypedDict):
    """An error: `code` is `<namespace>.<code>`, `position` 0-based in code points, `path` a JSON Pointer."""

    code: str
    position: NotRequired[int]
    path: NotRequired[str]
    params: dict[str, Any]


class FilteringError(Exception):
    """Raised by executors for a record that does not validate; `error` is the error object."""

    def __init__(self, error: ErrorObject):
        super().__init__(error["code"])
        self.error = error


def error(
    code: str, *, position: int | None = None, path: str | None = None, namespace: str = ERROR_NAMESPACE, **params: Any
) -> ErrorObject:
    """An error object with the keys in the order `code`, `position`, `path`, `params`."""
    result: dict[str, Any] = {"code": f"{namespace}.{code}"}
    if position is not None:
        result["position"] = position
    if path is not None:
        result["path"] = path
    result["params"] = params
    return result  # type: ignore[return-value]
