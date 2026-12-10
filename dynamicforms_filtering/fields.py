"""Field definitions (§3) and the checks of a field list."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from types import MappingProxyType
from typing import Any


@dataclass(frozen=True)
class FieldDefinition:
    """What the parser and the executors know about one field; option keys are camelCase."""

    name: str
    label: str
    kind: str | tuple[str, ...]
    aliases: tuple[str, ...] = ()
    search: bool = True
    options: Mapping[str, Any] = field(default_factory=dict)

    def __post_init__(self):
        if not isinstance(self.kind, str):
            object.__setattr__(self, "kind", tuple(self.kind))
        object.__setattr__(self, "aliases", tuple(self.aliases))
        object.__setattr__(self, "options", MappingProxyType(dict(self.options)))

    @property
    def kinds(self) -> tuple[str, ...]:
        """The field's operand kinds in order of preference."""
        return (self.kind,) if isinstance(self.kind, str) else self.kind  # type: ignore[return-value]

    @classmethod
    def from_json(cls, data: Mapping[str, Any]) -> "FieldDefinition":
        """A field definition from its JSON form (`name`, `label`, `aliases`, `kind`, `search`, `options`)."""
        unknown = set(data) - {"name", "label", "aliases", "kind", "search", "options"}
        if unknown:
            raise ValueError(f"Unknown field definition keys: {sorted(unknown)}")
        kind = data["kind"]
        return cls(
            name=data["name"],
            label=data["label"],
            kind=kind if isinstance(kind, str) else tuple(kind),
            aliases=tuple(data.get("aliases", ())),
            search=data.get("search", True),
            options=data.get("options", {}),
        )

    def to_json(self) -> dict[str, Any]:
        """The JSON form of the definition."""
        return {
            "name": self.name,
            "label": self.label,
            "aliases": list(self.aliases),
            "kind": self.kind if isinstance(self.kind, str) else list(self.kind),
            "search": self.search,
            "options": dict(self.options),
        }


def field_list(fields: Iterable[FieldDefinition | Mapping[str, Any]]) -> tuple[FieldDefinition, ...]:
    """`fields` as definitions; JSON forms are converted."""
    return tuple(item if isinstance(item, FieldDefinition) else FieldDefinition.from_json(item) for item in fields)


def check_fields(fields: tuple[FieldDefinition, ...], kinds: Iterable[str]) -> None:
    """Raises `ValueError` for a duplicate name, an empty label, an unregistered kind or invalid choices."""
    registered = set(kinds)
    names: set[str] = set()
    for definition in fields:
        if not isinstance(definition.name, str) or not definition.name:
            raise ValueError(f"Field name must be a non-empty string: {definition.name!r}")
        if definition.name in names:
            raise ValueError(f"Duplicate field name: {definition.name!r}")
        names.add(definition.name)
        if not isinstance(definition.label, str) or not definition.label:
            raise ValueError(f"Field {definition.name!r} has an empty label")
        if not definition.kinds:
            raise ValueError(f"Field {definition.name!r} has no kind")
        for kind in definition.kinds:
            if kind not in registered:
                raise ValueError(f"Field {definition.name!r} has an unregistered kind {kind!r}")
        if "choice" in definition.kinds:
            _check_choices(definition)


def _check_choices(definition: FieldDefinition) -> None:
    choices = definition.options.get("choices")
    if not isinstance(choices, (list, tuple)):
        raise ValueError(f"Choice field {definition.name!r} has no choices")
    codes: set[str] = set()
    for choice in choices:
        if not isinstance(choice, Mapping) or not isinstance(choice.get("value"), str):
            raise ValueError(f"Choice field {definition.name!r} has a choice without a string value: {choice!r}")
        if not isinstance(choice.get("label"), str):
            raise ValueError(f"Choice field {definition.name!r} has a choice without a label: {choice!r}")
        if choice["value"] in codes:
            raise ValueError(f"Choice field {definition.name!r} has a duplicate code {choice['value']!r}")
        codes.add(choice["value"])
