import asyncio
import importlib.util
import json

import pytest

from fastapi import APIRouter, FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient
from fastapi_viewsets.collection_viewset import CollectionViewSet
from fastapi_viewsets.decorators import route_viewset
from fastapi_viewsets.list_query import ListQuery
from fastapi_viewsets.mixins import ListMixin
from pydantic import BaseModel, Field

from .fastapi_viewsets import apply_filtering, filtering_params, FilteringParams

FIELDS = [
    {"name": "title", "label": "Title", "kind": "text", "aliases": ["t"]},
    {"name": "year", "label": "Year", "kind": "number"},
    {
        "name": "genre",
        "label": "Genre",
        "kind": "choice",
        "search": False,
        "options": {"choices": [{"value": "rock", "label": "Rock"}, {"value": "jazz", "label": "Jazz"}]},
    },
    {"name": "released", "label": "Released", "kind": "datetime"},
]


class Track(BaseModel):
    id: int = Field(json_schema_extra={"autoinc_int": True})
    title: str
    year: int
    genre: str
    released: str


TRACKS = {
    1: Track(id=1, title="Blue in Green", year=1959, genre="jazz", released="1959-08-17T10:00:00Z"),
    2: Track(id=2, title="Blue Train", year=1957, genre="jazz", released="1957-09-15T10:00:00Z"),
    3: Track(id=3, title="Paranoid", year=1970, genre="rock", released="1970-09-18T10:00:00Z"),
}

Params = filtering_params(FIELDS, text=True)


class TrackViewSet(CollectionViewSet[int, Track], ListMixin[Track, Params]):
    def __init__(self):
        super().__init__(container=dict(TRACKS), pk_field="id")

    async def apply_filter(self, context, query, records):
        records = await apply_filtering(query, records, FIELDS)
        return await super().apply_filter(context, query, records)


def client() -> TestClient:
    app = FastAPI()
    router = APIRouter()
    route_viewset(router, base_path="/tracks", pk_field_name="id")(TrackViewSet)
    app.include_router(router)
    return TestClient(app)


def record(where, **root):
    return json.dumps({"version": 1, "locale": "en", **root, "where": where})


def ids(response) -> list[int]:
    assert response.status_code == 200, response.json()
    return [row["id"] for row in response.json()]


def field_error(response, parameter: str) -> dict:
    assert response.status_code == 422, response.json()
    body = response.json()
    assert body["detail_code"] == "fastapi-viewsets.validation_failed"
    return body["field_errors"][parameter][0]


def test_no_filter_lists_every_row():
    assert ids(client().get("/tracks")) == [1, 2, 3]


def test_a_record_filters_the_list():
    where = {"field": "title", "kind": "text", "op": "contains", "value": "blue"}
    assert ids(client().get("/tracks", params={"filter": record(where)})) == [1, 2]
    where = {"any": [{"field": "genre", "kind": "choice", "op": "in", "value": ["rock"]}]}
    assert ids(client().get("/tracks", params={"filter": record(where)})) == [3]
    assert ids(client().get("/tracks", params={"filter": record(None)})) == [1, 2, 3]


def test_text_filters_the_list():
    tracks = client()
    assert ids(tracks.get("/tracks", params={"q": "blue year:<1958", "locale": "en"})) == [2]
    assert ids(tracks.get("/tracks", params={"q": "!t:blue", "locale": "en"})) == [3]
    assert ids(tracks.get("/tracks", params={"q": "released:1959", "locale": "en", "zone": "UTC"})) == [1]
    assert ids(tracks.get("/tracks", params={"q": "  ", "locale": "en"})) == [1, 2, 3]


def test_a_record_and_text_both_hold():
    where = {"field": "genre", "kind": "choice", "op": "in", "value": ["jazz"]}
    response = client().get("/tracks", params={"filter": record(where), "q": "train", "locale": "en"})
    assert ids(response) == [2]


def test_an_invalid_record_is_a_field_error_on_filter():
    where = {"field": "artist", "kind": "text", "op": "contains", "value": "x"}
    found = field_error(client().get("/tracks", params={"filter": record(where)}), "filter")
    assert found["code"] == "filtering.unknown_field"
    assert found["params"] == {"field": "artist"}
    assert found["detail"]


def test_a_filter_that_is_not_json_is_an_invalid_record():
    found = field_error(client().get("/tracks", params={"filter": "{"}), "filter")
    assert found["code"] == "filtering.invalid_record"


def test_a_record_needing_a_zone_without_one():
    where = {"field": "released", "kind": "datetime", "op": "eq", "value": "1959"}
    found = field_error(client().get("/tracks", params={"filter": record(where)}), "filter")
    assert found["code"] == "filtering.zone_required"


def test_text_errors_are_field_errors_on_q():
    tracks = client()
    found = field_error(tracks.get("/tracks", params={"q": '"blue', "locale": "en"}), "q")
    assert found["code"] == "filtering.unterminated_quote"
    found = field_error(tracks.get("/tracks", params={"q": "year:abc", "locale": "en"}), "q")
    assert found["code"] == "filtering.invalid_value"
    assert found["params"] == {"value": "abc", "field": "Year"}
    found = field_error(tracks.get("/tracks", params={"q": "released:1959", "locale": "en"}), "q")
    assert found["code"] == "filtering.zone_required"


def test_locale_and_zone_errors():
    tracks = client()
    found = field_error(tracks.get("/tracks", params={"q": "blue"}), "locale")
    assert found["code"] == "fastapi-viewsets.required"
    response = tracks.get("/tracks", params={"q": "blue", "locale": "en", "zone": "Mars/Base"})
    found = field_error(response, "zone")
    assert found["code"] == "filtering.unknown_zone"
    assert found["params"] == {"zone": "Mars/Base"}
    assert tracks.get("/tracks", params={"q": "blue", "locale": "e n"}).status_code == 422


def test_openapi_describes_the_parameters():
    schema = client().get("/openapi.json").json()
    parameters = {parameter["name"]: parameter for parameter in schema["paths"]["/tracks"]["get"]["parameters"]}
    assert {"filter", "q", "locale", "zone"} <= set(parameters)
    described = parameters["filter"]["description"]
    assert "- `genre`: Genre; `choice`: `in`, `empty`; codes `rock` (Rock), `jazz` (Jazz)" in described
    assert "`title`: Title; `text`: `contains`" in described
    described = parameters["q"]["description"]
    assert "- `genre` (`Genre:`; prefix only): `choice`:" in described
    assert "`title` (`Title:`, `t:`; free text): `text`: `x`, `=x`" in described
    assert "`/re/`" in described
    assert "`released`" in parameters["zone"]["description"]
    assert "BCP 47" in parameters["locale"]["description"]


def test_without_text_only_the_record_parameter():
    model = filtering_params(FIELDS)
    assert set(model.model_fields) == {"filter"}
    assert model.model_validate({"q": "blue"}).filter_records == ()


def test_invalid_field_lists_raise():
    with pytest.raises(ValueError, match="(?i)duplicate"):
        filtering_params([*FIELDS, FIELDS[0]])


def run(coroutine):
    return asyncio.run(coroutine)


def test_apply_filtering_marks_the_stage():
    params = Params.model_validate({"q": "blue", "locale": "en"})
    query = ListQuery(fltr=params)
    rows = run(apply_filtering(query, list(TRACKS.values()), FIELDS))
    assert [row.id for row in rows] == [1, 2]
    assert not query.needs("filter")
    assert run(apply_filtering(ListQuery(), [1, 2], FIELDS)) == [1, 2]


def test_apply_filtering_leaves_pipeline_filters_to_the_default_stage():
    query = ListQuery(fltr=Params.model_validate({"q": "blue", "locale": "en"}), extra_filters=[object()])
    rows = run(apply_filtering(query, iter(TRACKS.values()), FIELDS))
    assert [row.id for row in rows] == [1, 2]
    assert query.needs("filter")


def test_apply_filtering_takes_a_custom_accessor():
    query = ListQuery(fltr=Params.model_validate({"q": "t:x", "locale": "en"}))
    rows = [{"name": "x"}, {"name": "y"}]
    accessor = lambda row, field: row["name"] if field.name == "title" else None  # noqa: E731
    assert run(apply_filtering(query, rows, FIELDS, value=accessor)) == [rows[0]]


def test_apply_filtering_refuses_other_filter_models():
    class Other(BaseModel):
        title: str | None = None

    with pytest.raises(TypeError):
        run(apply_filtering(ListQuery(fltr=Other(title="x")), [], FIELDS))


@pytest.mark.skipif(importlib.util.find_spec("icu") is not None, reason="PyICU installed")
def test_executor_errors_are_request_validation_errors():
    query = ListQuery(fltr=Params.model_validate({"q": "blue", "locale": "en"}))
    with pytest.raises(RequestValidationError) as raised:
        run(apply_filtering(query, [], FIELDS, collation="locale"))
    (found,) = raised.value.errors()
    assert found["type"] == "filtering.collation_unavailable"
    assert found["loc"] == ("query", "q")
    assert found["ctx"] == {"collation": "locale"}


def test_the_model_is_a_filtering_params_subclass():
    assert issubclass(Params, FilteringParams)
    assert Params.filtering_text
    assert [definition.name for definition in Params.filtering_fields] == ["title", "year", "genre", "released"]


def test_a_missing_extra_names_it(monkeypatch):
    import importlib
    import sys

    monkeypatch.delitem(sys.modules, "dynamicforms_filtering.fastapi_viewsets")
    for name in [name for name in sys.modules if name.split(".")[0] == "fastapi_viewsets"]:
        monkeypatch.setitem(sys.modules, name, None)
    with pytest.raises(ImportError, match=r'pip install "dynamicforms-filtering\[fastapi-viewsets\]"'):
        importlib.import_module("dynamicforms_filtering.fastapi_viewsets")
