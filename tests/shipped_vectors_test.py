"""Runs every case of `vectors/` against the default instance; `match` cases go through the in-memory executor."""

from pathlib import Path

import pytest

from dynamicforms_filtering.vectors import VectorRunner

RUNNER = VectorRunner(Path(__file__).resolve().parent.parent / "vectors")
RESULTS = RUNNER.run_all()


@pytest.mark.parametrize("result", RESULTS, ids=[f"{r.case.file}: {r.case.name}" for r in RESULTS])
def test_shipped_vector(result):
    if result.status == "skipped":
        pytest.skip(result.message)
    assert result.status == "passed", result.message
