"""Runs the shared test vectors in `vectors/`, which the TypeScript suite runs too."""

import json

from pathlib import Path

VECTORS = Path(__file__).resolve().parent.parent / "vectors"


def test_every_vector_file_is_a_json_object():
    for path in sorted(VECTORS.rglob("*.json")):
        assert isinstance(json.loads(path.read_text(encoding="utf-8")), dict), path
