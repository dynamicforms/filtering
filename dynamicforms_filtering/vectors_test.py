import json

from .filtering import Filtering
from .vectors import run_vectors, VectorRunner

FIELDS = {
    "people": [{"name": "name", "label": "Name", "kind": "text"}, {"name": "age", "label": "Age", "kind": "number"}]
}


def write(directory, name, content):
    path = directory / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")


def test_runner_reports_passing_and_failing_cases(tmp_path):
    write(tmp_path, "fields.json", FIELDS)
    write(
        tmp_path,
        "operands/number.json",
        {
            "kind": "number",
            "cases": [
                {"name": "comma", "locale": "sl", "text": "1,5", "value": "1.5"},
                {"name": "wrong", "locale": "en", "text": "1,5", "value": "1.5"},
            ],
        },
    )
    write(
        tmp_path,
        "format/number.json",
        {"cases": [{"name": "sl", "kind": "number", "locale": "sl", "value": "-0.5", "text": "-0,5"}]},
    )
    write(
        tmp_path,
        "parse/basic.json",
        {
            "cases": [
                {
                    "name": "prefix",
                    "text": "age:1",
                    "locale": "sl",
                    "fields": "people",
                    "record": {
                        "version": 1,
                        "locale": "sl",
                        "where": {
                            "all": [
                                {
                                    "any": [{"field": "age", "kind": "number", "op": "eq", "value": "1"}],
                                    "term": {"text": "age:1", "position": 0, "fields": ["age"]},
                                }
                            ]
                        },
                    },
                },
                {
                    "name": "error",
                    "text": "age:x",
                    "locale": "sl",
                    "fields": "people",
                    "error": {
                        "code": "filtering.invalid_value",
                        "position": 4,
                        "params": {"value": "x", "field": "Age"},
                    },
                },
            ]
        },
    )
    write(
        tmp_path,
        "validate/basic.json",
        {
            "cases": [
                {
                    "name": "unknown",
                    "fields": "people",
                    "record": {
                        "version": 1,
                        "locale": "sl",
                        "where": {"field": "x", "kind": "text", "op": "eq", "value": "a"},
                    },
                    "error": {"code": "filtering.unknown_field", "path": "/where/field", "params": {"field": "x"}},
                },
                {
                    "name": "valid",
                    "fields": "people",
                    "record": {"version": 1, "locale": "sl", "where": None},
                    "error": None,
                },
            ]
        },
    )
    write(
        tmp_path,
        "match/basic.json",
        {
            "cases": [
                {
                    "name": "text",
                    "fields": "people",
                    "text": "an",
                    "locale": "sl",
                    "rows": [{"name": "Ana"}, {"name": "Bor"}, {}],
                    "expect": [0],
                },
            ]
        },
    )
    write(
        tmp_path,
        "describe/basic.json",
        {
            "cases": [
                {"name": "en", "fields": "people", "locale": "en", "text": "age:1", "expect": "Age is 1"},
            ]
        },
    )
    write(
        tmp_path,
        "errors/basic.json",
        {
            "cases": [
                {
                    "name": "en",
                    "locale": "en",
                    "error": {"code": "filtering.too_long", "position": 3, "params": {"limit": 3}},
                    "expect": "The search text is longer than 3 characters.",
                },
            ]
        },
    )
    runner = VectorRunner(tmp_path)
    results = {result.case.id: result.status for result in runner.run_all()}
    assert results == {
        "operands/number.json:comma": "passed",
        "operands/number.json:wrong": "failed",
        "format/number.json:sl": "passed",
        "parse/basic.json:prefix": "passed",
        "parse/basic.json:error": "passed",
        "validate/basic.json:unknown": "passed",
        "validate/basic.json:valid": "passed",
        "match/basic.json:text": "passed",
        "describe/basic.json:en": "passed",
        "errors/basic.json:en": "passed",
    }
    assert [result.case.name for result in run_vectors(tmp_path, Filtering())] == ["wrong"]
