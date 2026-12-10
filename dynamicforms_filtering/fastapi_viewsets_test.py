import asyncio
import datetime as dt
import importlib.util
import json

import pytest

from fastapi import APIRouter, FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient
from fastapi_viewsets.collection_viewset import CollectionViewSet
from fastapi_viewsets.decorators import route_viewset
from fastapi_viewsets.list_query import ListQuery
from fastapi_viewsets.mixins import ListMixin, LookupMixin, PaginatedListMixin
from pydantic import BaseModel, Field

from .errors import error, FilteringError
from .fastapi_viewsets import apply_filtering, filtering_errors, filtering_params, FilteringParams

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


def test_apply_filtering_counts_relative_values_from_now():
    params = Params.model_validate({"q": "released:>=-30d", "zone": "UTC", "locale": "en"})
    september_1959 = dt.datetime(1959, 9, 1, tzinfo=dt.UTC)
    rows = run(apply_filtering(ListQuery(fltr=params), list(TRACKS.values()), FIELDS, now=september_1959))
    assert [row.id for row in rows] == [1, 3]
    rows = run(apply_filtering(ListQuery(fltr=params), list(TRACKS.values()), FIELDS))
    assert rows == []


def test_one_now_serves_every_record_of_the_request(monkeypatch):
    from . import fastapi_viewsets

    seen = []

    def filter_rows(_record, _fields, rows, **options):
        seen.append(options["now"])
        return rows

    monkeypatch.setattr(fastapi_viewsets, "filter_rows", filter_rows)
    where = {"field": "year", "kind": "number", "op": "gt", "value": "1900"}
    params = Params.model_validate({"filter": record(where), "q": "blue", "locale": "en"})
    run(apply_filtering(ListQuery(fltr=params), [], FIELDS))
    assert len(seen) == 2
    assert seen[0] is seen[1]
    assert seen[0].tzinfo is not None


def _failing_executor(monkeypatch, code: str, **params):
    from . import fastapi_viewsets

    def filter_rows(*_args, **_options):
        raise FilteringError(error(code, **params))

    monkeypatch.setattr(fastapi_viewsets, "filter_rows", filter_rows)


def test_executor_errors_are_request_validation_errors(monkeypatch):
    _failing_executor(monkeypatch, "invalid_regex")
    query = ListQuery(fltr=Params.model_validate({"q": "title:/x/", "locale": "en"}))
    with pytest.raises(RequestValidationError) as raised:
        run(apply_filtering(query, [], FIELDS))
    (found,) = raised.value.errors()
    assert found["type"] == "filtering.invalid_regex"
    assert found["loc"] == ("query", "q")


def test_an_unavailable_collation_is_a_server_error(monkeypatch):
    _failing_executor(monkeypatch, "collation_unavailable", collation="locale")
    response = TestClient(client().app, raise_server_exceptions=False).get(
        "/tracks", params={"q": "title:>blue", "locale": "en"}
    )
    assert response.status_code == 500
    assert response.json()["detail_code"] == "fastapi-viewsets.unhandled_error"


@pytest.mark.skipif(importlib.util.find_spec("icu") is not None, reason="PyICU installed")
def test_the_locale_collation_without_pyicu_raises():
    query = ListQuery(fltr=Params.model_validate({"q": "title:>blue", "locale": "en"}))
    with pytest.raises(FilteringError) as raised:
        run(apply_filtering(query, [], FIELDS))
    assert raised.value.error == {"code": "filtering.collation_unavailable", "params": {"collation": "locale"}}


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


def _refuse_regex(query: ListQuery) -> None:
    if any("regex" in json.dumps(record) for _parameter, record in query.fltr.filter_records):
        raise FilteringError(error("invalid_regex"))


class RefusingViewSet(CollectionViewSet[int, Track]):
    """Reads the records through a database that refuses every regular expression, as `regex_errors()` reports it:
    the page, the count, the landed list and the landed lookup."""

    def __init__(self):
        super().__init__(container=dict(TRACKS), pk_field="id")

    async def apply_filter(self, context, query, records):
        records = await apply_filtering(query, records, FIELDS)
        return await super().apply_filter(context, query, records)

    async def get_list(self, context, query):
        with filtering_errors(query):
            return await super().get_list(context, query)

    async def take_page(self, query, records):
        _refuse_regex(query)
        return await super().take_page(query, records)

    async def count_records(self, context, query, records):
        _refuse_regex(query)
        return await super().count_records(context, query, records)

    async def land(self, query, records):
        _refuse_regex(query)
        return await super().land(query, records)


class RefusingPaginatedViewSet(RefusingViewSet, PaginatedListMixin[Track, Params]):
    pass


class RefusingPlainViewSet(RefusingViewSet, ListMixin[Track, Params]):
    pass


class RefusingLookupViewSet(CollectionViewSet[int, Track], LookupMixin[Params, Track]):
    def __init__(self):
        super().__init__(container=dict(TRACKS), pk_field="id")

    async def perform_lookup(self, _context):
        return list(TRACKS.values())

    async def apply_lookup_filter(self, _context, query, records):
        return await apply_filtering(query, records, FIELDS)

    async def get_lookup(self, context, query):
        with filtering_errors(query):
            return await super().get_lookup(context, query)

    async def land_lookup(self, query, records):
        _refuse_regex(query)
        return await super().land_lookup(query, records)


def refusing_client() -> TestClient:
    app = FastAPI()
    router = APIRouter()
    route_viewset(router, base_path="/paginated", pk_field_name="id")(RefusingPaginatedViewSet)
    route_viewset(router, base_path="/plain", pk_field_name="id")(RefusingPlainViewSet)
    route_viewset(router, base_path="/choices", pk_field_name="id")(RefusingLookupViewSet)
    app.include_router(router)
    return TestClient(app)


@pytest.mark.parametrize("path", ["/paginated", "/plain", "/choices/lookup"])
def test_an_error_while_the_query_runs_is_a_field_error_on_its_parameter(path):
    tracks = refusing_client()
    where = {"field": "title", "kind": "text", "op": "regex", "value": "^blue"}
    found = field_error(tracks.get(path, params={"filter": record(where)}), "filter")
    assert found["code"] == "filtering.invalid_regex"
    assert found["detail"]
    response = tracks.get(path, params={"filter": record(None), "q": "title:/^blue/", "locale": "en"})
    assert field_error(response, "q")["code"] == "filtering.invalid_regex"
    response = tracks.get(path, params={"q": "blue", "locale": "en"})
    assert response.status_code == 200, response.json()
    rows = response.json()
    assert [row["id"] for row in (rows["results"] if path == "/paginated" else rows)] == [1, 2]


def _raised_by(query: ListQuery, code: str, **params) -> BaseException:
    with pytest.raises((RequestValidationError, FilteringError)) as raised, filtering_errors(query):
        raise FilteringError(error(code, **params))
    return raised.value


def test_filtering_errors_matches_the_errors_of_apply_filtering():
    where = {"field": "title", "kind": "text", "op": "regex", "value": "x"}
    params = Params.model_validate({"filter": record(where)})
    (found,) = _raised_by(ListQuery(fltr=params), "invalid_regex").errors()
    assert found["type"] == "filtering.invalid_regex"
    assert found["loc"] == ("query", "filter")
    assert found["input"] == params.filter
    assert found["msg"]
    params = Params.model_validate({"filter": record(None), "q": "blue", "locale": "en"})
    (found,) = _raised_by(ListQuery(fltr=params), "too_complex", limit=1).errors()
    assert found["loc"] == ("query", "q")
    assert found["ctx"] == {"limit": 1}


def test_filtering_errors_keeps_errors_it_cannot_place():
    params = Params.model_validate({"q": "blue", "locale": "en"})
    assert isinstance(_raised_by(ListQuery(fltr=params), "collation_unavailable", collation="locale"), FilteringError)
    assert isinstance(_raised_by(ListQuery(), "invalid_regex"), FilteringError)
    assert isinstance(_raised_by(ListQuery(fltr=Params.model_validate({})), "invalid_regex"), FilteringError)
