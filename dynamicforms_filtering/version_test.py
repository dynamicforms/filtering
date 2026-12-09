import json
import tomllib

from pathlib import Path

import dynamicforms_filtering

ROOT = Path(__file__).resolve().parent.parent


def test_version_matches_the_manifests():
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    package_json = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    assert dynamicforms_filtering.__version__ == pyproject["project"]["version"]
    assert dynamicforms_filtering.__version__ == package_json["version"]
