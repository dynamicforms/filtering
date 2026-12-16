"""The fields of a viewset's `filter` parameter in OpenAPI: `filtering_params` writes `x-filtering-fields`, which must
equal `filter-schema.json`, the schema `tests/filter-schema.spec.ts` reads back into field definitions."""

import datetime as dt
import json

from decimal import Decimal
from pathlib import Path

import pytest

from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient
from fastapi_viewsets.collection_viewset import CollectionViewSet
from fastapi_viewsets.decorators import route_viewset
from fastapi_viewsets.mixins import ListMixin
from pydantic import BaseModel

from dynamicforms_filtering import FieldDefinition, Filtering
from dynamicforms_filtering.fastapi_viewsets import filtering_params
from dynamicforms_filtering.kinds.base import BaseKind


class TagKind(BaseKind):
    """An extension kind with its own `choices` option."""

    name = "app.tag"

    def read(self, text, _field, _context):
        return text

    def match(self, _condition, _value, _context):
        return True


FILTERING = Filtering(kinds=[TagKind()])

CHANNEL_CODES = [f"{channel}:{state}" for channel in ("EMail", "SMS") for state in ("sent", "failed", "pending")]

FIELDS = (
    FieldDefinition("subject", "Subject", "text"),
    FieldDefinition(
        "channels", "Delivery", "choice", options={"choices": [{"value": c, "label": c} for c in CHANNEL_CODES]}
    ),
    FieldDefinition(
        "status",
        "Status",
        "choice",
        search=False,
        options={"choices": [{"value": "sent", "label": "Sent"}, {"value": "failed", "label": "Failed"}]},
    ),
    FieldDefinition("created_at", "Created", "datetime", aliases=("times",)),
    FieldDefinition("walk", "Walking time", "duration", aliases=("walk",), options={"unit": "min"}),
    FieldDefinition("arrival", "Arrival", ("datetime", "time")),
    FieldDefinition("tags", "Tags", "app.tag", options={"choices": ["red", "blue"]}),
)


class Row(BaseModel):
    id: int


class RowViewSet(CollectionViewSet[int, Row], ListMixin[Row, filtering_params(FIELDS, filtering=FILTERING)]):
    def __init__(self):
        super().__init__(container={}, pk_field="id")


def test_the_filter_schema_carries_the_fields_without_texts():
    app = FastAPI()
    router = APIRouter()
    route_viewset(router, base_path="/rows", pk_field_name="id")(RowViewSet)
    app.include_router(router)
    document = TestClient(app).get("/openapi.json").json()
    (parameter,) = [p for p in document["paths"]["/rows"]["get"]["parameters"] if p["name"] == "filter"]
    expected = json.loads((Path(__file__).parent / "filter-schema.json").read_text(encoding="utf-8"))
    assert parameter["schema"]["x-filtering-fields"] == expected["x-filtering-fields"]


@pytest.mark.parametrize("value", [len, {"at": dt.date(2026, 1, 1)}, {1, 2}, Decimal("1.5"), float("nan"), {1: "a"}])
def test_an_option_that_is_not_json_is_refused_when_the_model_is_built(value):
    fields = [FieldDefinition("tags", "Tags", "app.tag", options={"limit": value})]
    with pytest.raises(ValueError, match="Field 'tags': the value of option 'limit' is not a JSON value"):
        filtering_params(fields, filtering=FILTERING)
