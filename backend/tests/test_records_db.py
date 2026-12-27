"""Runs only with TEST_DATABASE_URL: an empty, disposable Postgres (never a real project)."""
import os

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app import main

URL = os.getenv("TEST_DATABASE_URL")
A, B = "00000000-0000-0000-0000-00000000000a", "00000000-0000-0000-0000-00000000000b"


@pytest.mark.skipif(not URL, reason="no TEST_DATABASE_URL")
def test_crud_and_isolation(monkeypatch):
    main.engine = create_engine(URL)
    with main.engine.begin() as db:
        db.execute(text("create schema auth; create table auth.users (id uuid primary key)"))
        db.execute(text("create function auth.uid() returns uuid language sql as 'select null::uuid'"))
        db.execute(text(f"insert into auth.users values ('{A}'), ('{B}')"))
    monkeypatch.setenv("DATABASE_URL", URL)
    command.upgrade(Config("alembic.ini"), "head")
    client, user = TestClient(main.app), [A]
    main.app.dependency_overrides[main.current_user] = lambda: user[0]

    habit = {"kind": "habit", "title": "Read", "day": "2026-12-27"}
    hid = client.post("/api/v1/records", json=habit).json()["id"]
    log = {**habit, "kind": "habit_log", "parent_id": hid}
    assert client.post("/api/v1/records", json=log).status_code == 201
    assert client.post("/api/v1/records", json=log).status_code == 409
    assert len(client.get("/api/v1/records?q=rea").json()) == 1

    user[0] = B
    assert client.get("/api/v1/records").json() == []
    assert client.patch(f"/api/v1/records/{hid}", json=habit).status_code == 404
    assert client.delete(f"/api/v1/records/{hid}").status_code == 404
    assert client.post("/api/v1/records", json=log).status_code == 409
    assert client.get("/api/v1/export").json()["records"] == []
    main.app.dependency_overrides.clear()
