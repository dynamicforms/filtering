import datetime as dt

from typing import Any

from django.db.models import Model, Q
from extending import daypart_kind, filtering

from dynamicforms_filtering import FieldDefinition
from dynamicforms_filtering.database import PathBinding, TranslationContext
from dynamicforms_filtering.django import filter_q, REGISTRY

HOURS = {"morning": (6, 12), "afternoon": (12, 18), "evening": (18, 22)}


def daypart_eq(condition: dict[str, Any], binding: PathBinding, context: TranslationContext) -> Q:
    """`eq` of a part of the day on a `TimeField`: the column within [start, end)."""
    start, end = HOURS[condition["value"]]
    return context.q(**{f"{binding.path}__gte": dt.time(start), f"{binding.path}__lt": dt.time(end)})


registry = REGISTRY.copy()
registry.register(daypart_kind.name, "eq", daypart_eq)

FIELDS = [FieldDefinition("departure", "Departure", ("time", "app.daypart"))]


def departure_q(text: str, model: type[Model]) -> Q:
    record = filtering.parse(text, FIELDS, locale="en-GB", zone="Europe/Ljubljana").record
    bindings = {"departure": "first_leg__departs"}
    return filter_q(record, FIELDS, bindings, model=model, filtering=filtering, registry=registry)


# departure_q("departure:morning", Journey)
# → Q(first_leg__departs__gte=datetime.time(6, 0), first_leg__departs__lt=datetime.time(12, 0))
