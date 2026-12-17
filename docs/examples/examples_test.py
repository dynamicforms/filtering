"""The documentation examples, run as they are shown."""

import datetime as dt
import json

from pathlib import Path

import pytest

from extending import search
from quick_start import quick_start


def test_quick_start():
    assert quick_start() == {"ids": [1, 4], "description": "Walking time < 30 min and Transfers ≤ 1"}


@pytest.mark.parametrize(
    ("text", "ids"),
    [("departure:morning", [1, 3]), ("departure:morning walk:~30", [1]), ("departure:<8:00", [1])],
)
def test_extension_kind_and_operator(text, ids):
    assert search(text) == ids


def test_extension_kind_in_django():
    django = pytest.importorskip("django")
    from django.conf import settings

    if not settings.configured:
        settings.configure()
        django.setup()
    from daypart_django import departure_q
    from django.db import models

    class Leg(models.Model):
        departs = models.TimeField()

        class Meta:
            app_label = "examples"

    class Journey(models.Model):
        first_leg = models.ForeignKey(Leg, on_delete=models.CASCADE)

        class Meta:
            app_label = "examples"

    expected = models.Q(first_leg__departs__gte=dt.time(6), first_leg__departs__lt=dt.time(12))
    assert departure_q("departure:morning", Journey) == expected


def test_fastapi_viewsets():
    pytest.importorskip("fastapi_viewsets")
    from fastapi.testclient import TestClient
    from journeys_api import app

    client = TestClient(app)
    response = client.get("/journeys", params={"q": "walk:<30min transfers:<=1", "locale": "en-GB"})
    assert response.json() == [{"id": 1, "walk": 25, "transfers": 0}]
    response = client.get("/journeys", params={"q": "walk:soon", "locale": "en-GB"})
    assert response.status_code == 422
    assert response.json()["field_errors"]["q"][0]["code"] == "filtering.invalid_value"


def _parameters_by_path(document):
    """The GET parameters of each path: `name`, `in` and the `x-filtering-fields` of the schema."""
    reduced = {}
    for path, item in document["paths"].items():
        if "parameters" not in item.get("get", {}):
            continue
        parameters = []
        for parameter in item["get"]["parameters"]:
            entry = {"name": parameter["name"], "in": parameter["in"]}
            if "x-filtering-fields" in parameter.get("schema", {}):
                entry["schema"] = {"x-filtering-fields": parameter["schema"]["x-filtering-fields"]}
            parameters.append(entry)
        reduced[path] = {"get": {"parameters": parameters}}
    return {"paths": reduced}


def test_fastapi_viewsets_schema_of_the_client_example():
    """`journeys-schema.json`, the `/schema` the client example of `examples.spec.ts` reads, is `journeys_api`'s."""
    pytest.importorskip("fastapi_viewsets")
    from fastapi.testclient import TestClient
    from journeys_api import app

    document = TestClient(app).get("/journeys/schema").json()
    expected = json.loads((Path(__file__).parent / "journeys-schema.json").read_text(encoding="utf-8"))
    assert _parameters_by_path(document) == expected
