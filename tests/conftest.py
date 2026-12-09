"""Django for the database executors' tests (`django_app`), configured once per process before the test modules are
imported; nothing without Django. Fixtures create the tables on SQLite and on the PostgreSQL server of
`FILTERING_TEST_POSTGRES_URL`."""

import os

import pytest

try:
    import django
except ImportError:  # pragma: no cover - the django extra is not installed
    django = None

if django is not None:
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "django_app.settings")
    django.setup()


def _create_tables(alias: str) -> None:
    from django.db import connections
    from django_app.models import MODELS

    with connections[alias].schema_editor() as editor:
        for model in MODELS:
            editor.create_model(model)


@pytest.fixture(scope="session")
def sqlite_tables():
    """The tables of `django_app` in the SQLite database `default`; the file is removed after the session."""
    if django is None:
        pytest.skip("Django is not installed")
    from django.db import connections
    from django_app.settings import SQLITE_PATH

    _create_tables("default")
    try:
        yield "default"
    finally:
        connections["default"].close()
        if os.path.exists(SQLITE_PATH):
            os.unlink(SQLITE_PATH)


@pytest.fixture(scope="session")
def postgres_tables():
    """The database `filtering_test` with the extension `unaccent` and the tables of `django_app` on the server of
    `FILTERING_TEST_POSTGRES_URL`, dropped after the session. Returns the Django alias. Skips without the variable or
    psycopg."""
    if django is None:
        pytest.skip("Django is not installed")
    from django_app.settings import POSTGRES_ALIAS, POSTGRES_URL_VARIABLE

    if not os.environ.get(POSTGRES_URL_VARIABLE):
        pytest.skip(f"{POSTGRES_URL_VARIABLE} names no PostgreSQL server")
    psycopg = pytest.importorskip("psycopg")
    from django.db import connections
    from psycopg import sql

    settings = connections[POSTGRES_ALIAS].settings_dict
    server = {
        key: value
        for key, value in {
            "user": settings["USER"],
            "password": settings["PASSWORD"],
            "host": settings["HOST"],
            "port": settings["PORT"],
        }.items()
        if value
    }
    name = sql.Identifier(settings["NAME"])
    with psycopg.connect(dbname="postgres", autocommit=True, **server) as admin:
        admin.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(name))
        admin.execute(sql.SQL("CREATE DATABASE {}").format(name))
    with psycopg.connect(dbname=settings["NAME"], autocommit=True, **server) as database:
        database.execute("CREATE EXTENSION IF NOT EXISTS unaccent")
    _create_tables(POSTGRES_ALIAS)
    try:
        yield POSTGRES_ALIAS
    finally:
        connections[POSTGRES_ALIAS].close()
        with psycopg.connect(dbname="postgres", autocommit=True, **server) as admin:
            admin.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(name))
