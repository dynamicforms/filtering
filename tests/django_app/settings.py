"""Django settings of the database executors' tests.

`default` is a SQLite file. With `FILTERING_TEST_POSTGRES_URL` set (`postgres://user:password@host:port/any`), the
alias `postgres` is the database `filtering_test` on that server, which the tests create and drop.
"""

import os
import tempfile

from urllib.parse import unquote, urlsplit

POSTGRES_URL_VARIABLE = "FILTERING_TEST_POSTGRES_URL"
POSTGRES_ALIAS = "postgres"
POSTGRES_DATABASE = "filtering_test"


def _postgres(url: str) -> dict:
    parts = urlsplit(url)
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": POSTGRES_DATABASE,
        "USER": unquote(parts.username or ""),
        "PASSWORD": unquote(parts.password or ""),
        "HOST": parts.hostname or "",
        "PORT": str(parts.port or ""),
    }


# A file, not ":memory:": Django's async ORM and adorm's Django driver use connections of other threads.
SQLITE_PATH = os.path.join(tempfile.gettempdir(), f"filtering-test-{os.getpid()}.sqlite3")

SECRET_KEY = "filtering-tests"  # noqa: S105 - not a credential
INSTALLED_APPS = ["django_app"]
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": SQLITE_PATH}}
if os.environ.get(POSTGRES_URL_VARIABLE):
    DATABASES[POSTGRES_ALIAS] = _postgres(os.environ[POSTGRES_URL_VARIABLE])
USE_TZ = True
TIME_ZONE = "UTC"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
