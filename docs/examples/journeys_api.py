from fastapi import APIRouter, FastAPI
from fastapi_viewsets.collection_viewset import CollectionViewSet
from fastapi_viewsets.decorators import route_viewset
from fastapi_viewsets.mixins import ListMixin
from pydantic import BaseModel, Field

from dynamicforms_filtering import FieldDefinition
from dynamicforms_filtering.fastapi_viewsets import apply_filtering, filtering_params

FIELDS = [
    FieldDefinition("walk", "Walking time", "duration", options={"unit": "min", "valueUnit": "min"}),
    FieldDefinition("transfers", "Transfers", "number"),
]


class Journey(BaseModel):
    id: int = Field(json_schema_extra={"autoinc_int": True})
    walk: int
    transfers: int


JOURNEYS = {
    1: Journey(id=1, walk=25, transfers=0),
    2: Journey(id=2, walk=40, transfers=0),
    3: Journey(id=3, walk=10, transfers=2),
}

JourneyFilter = filtering_params(FIELDS, text=True, name="JourneyFilter")


class JourneyViewSet(CollectionViewSet[int, Journey], ListMixin[Journey, JourneyFilter]):
    def __init__(self):
        super().__init__(container=dict(JOURNEYS), pk_field="id")

    async def apply_filter(self, context, query, records):
        records = await apply_filtering(query, records, FIELDS)
        return await super().apply_filter(context, query, records)


app = FastAPI()
router = APIRouter()
route_viewset(router, base_path="/journeys", pk_field_name="id")(JourneyViewSet)
app.include_router(router)

# GET /journeys?q=walk:<30min transfers:<=1&locale=en-GB → [{"id": 1, "walk": 25, "transfers": 0}]
# GET /journeys?q=walk:soon&locale=en-GB → 422, field_errors.q[0].code == "filtering.invalid_value"
