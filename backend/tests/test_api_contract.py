"""API behavior tests that never connect to the configured Supabase database."""
import base64
import json
import time
from datetime import date
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app import main

USER = "639e2459-6c46-4638-94b5-48bfd3bbf60a"
RECORD = "7a611d5a-50af-49cb-b7d4-62b41c309c13"
COLLECTION = "ac82e29e-4c6d-44c8-a7a7-84be635ff4fb"
ATTACHMENT = "b1a2f22a-2d9a-4e64-8493-783740f64d9c"


@pytest.fixture
def client():
    main.app.dependency_overrides[main.current_user] = lambda: USER
    with TestClient(main.app) as test_client:
        yield test_client
    main.app.dependency_overrides.clear()


def record(**updates):
    value = {
        "id": RECORD, "kind": "journal", "title": "Entry", "body": "Text",
        "day": "2026-12-28", "done": False, "parent_id": None, "tags": [],
        "pinned": False, "status": "saved", "category": "", "schedule_days": None,
        "start_day": None, "end_day": None, "mood_value": None, "location": "",
        "collection_id": None,
    }
    return {**value, **updates}


def test_unfiltered_timeline_query_and_search(client, monkeypatch):
    calls = []
    monkeypatch.setattr(main, "run", lambda sql, params: calls.append((sql, params)) or [])
    assert client.get("/api/v1/records?offset=0").json() == []
    assert calls[-1][1]["kind"] is None
    assert client.get("/api/v1/records?kind=journal&tag=Work&pinned=true").status_code == 200
    assert calls[-1][1]["tag"] == "work"
    assert calls[-1][1]["pinned"] is True
    assert client.get("/api/v1/search?q=entry").status_code == 200
    assert calls[-1][1]["q"] == "%entry%"


def test_profile_timezone_is_trimmed_and_validated():
    profile = main.ProfileUpdate(display_name="Nina", timezone="  Asia/Kolkata  ")
    assert profile.timezone == "Asia/Kolkata"
    with pytest.raises(ValueError):
        main.ProfileUpdate(display_name="Nina", timezone="Kolkata")
    with pytest.raises(ValueError):
        main.ProfileUpdate(display_name="Nina", timezone="   ")


def test_record_create_normalizes_and_validates_payload(client, monkeypatch):
    captured = {}
    monkeypatch.setattr(main, "run", lambda sql, params: captured.update(sql=sql, params=params) or [record(**params)])
    response = client.post("/api/v1/records", json={
        "kind": "journal", "title": "  First entry  ", "day": "2026-12-28",
        "tags": [" Work ", "work", "Life"], "schedule_days": [4, 0],
    })
    assert response.status_code == 201
    assert captured["params"]["title"] == "First entry"
    assert captured["params"]["tags"] == ["work", "life"]
    assert captured["params"]["schedule_days"] == [0, 4]
    assert "cast(:schedule_days as smallint[])" in captured["sql"]

    assert client.post("/api/v1/records", json={
        "kind": "journal", "title": "   ", "day": "2026-12-28",
    }).status_code == 422
    assert client.post("/api/v1/records", json={
        "kind": "habit", "title": "Read", "day": "2026-12-28", "schedule_days": [7],
    }).status_code == 422


def test_record_patch_assigns_schedule_days_once(client, monkeypatch):
    captured = {}
    monkeypatch.setattr(main, "run", lambda sql, params: captured.update(sql=sql, params=params) or [record(**params)])
    response = client.patch(f"/api/v1/records/{RECORD}", json={
        "kind": "habit", "title": "Read", "day": "2026-12-28", "schedule_days": [0, 2],
    })
    assert response.status_code == 200
    assert captured["sql"].count("schedule_days =") == 1
    assert "cast(:schedule_days as smallint[])" in captured["sql"]
    assert captured["params"]["schedule_days"] == [0, 2]
    assert client.patch(f"/api/v1/records/{RECORD}", json={
        "kind": "journal", "title": "Entry", "day": "2026-12-28", "parent_id": RECORD,
    }).status_code == 422


def test_habit_completion_relationship_rules(client, monkeypatch):
    habit = {"kind": "habit", "status": "active", "schedule_days": [0], "start_day": None, "end_day": None}
    monkeypatch.setattr(main, "run", lambda sql, params: [habit])
    # 2026-12-28 is Monday, represented as weekday zero.
    response = client.post("/api/v1/records", json={
        "kind": "habit_log", "title": "Done", "day": "2026-12-28", "parent_id": RECORD,
    })
    assert response.status_code == 201

    habit["schedule_days"] = [1]
    assert client.post("/api/v1/records", json={
        "kind": "habit_log", "title": "Done", "day": "2026-12-28", "parent_id": RECORD,
    }).status_code == 422
    habit["status"] = "paused"
    assert client.post("/api/v1/records", json={
        "kind": "habit_log", "title": "Done", "day": "2026-12-28", "parent_id": RECORD,
    }).status_code == 409


def test_record_delete_and_export(client, monkeypatch):
    calls = []
    def fake_run(sql, params):
        calls.append(sql)
        if sql.startswith("select storage_path"):
            return []
        if sql.startswith("delete from records"):
            return [{"id": RECORD}]
        return []
    monkeypatch.setattr(main, "run", fake_run)
    assert client.delete(f"/api/v1/records/{RECORD}").json() == {"deleted": True}
    assert len(calls) == 2
    exported = client.get("/api/v1/export")
    assert exported.status_code == 200
    assert exported.json()["version"] == 1
    assert set(exported.json()) == {"version", "exported_at", "profile", "records", "attachments", "collections"}


def test_collections_list_create_update_and_delete(client, monkeypatch):
    calls = []
    monkeypatch.setattr(main, "run", lambda sql, params: calls.append((sql, params)) or [{"id": COLLECTION, "name": params.get("name", "Books"), "description": params.get("description", "")}])
    assert client.get("/api/v1/memory-collections").status_code == 200
    assert client.post("/api/v1/memory-collections", json={"name": "Books"}).status_code == 201
    assert client.patch(f"/api/v1/memory-collections/{COLLECTION}", json={"name": "Reading", "description": "Notes"}).status_code == 200
    assert calls[-1][1]["name"] == "Reading"

    class Result:
        def first(self): return (COLLECTION,)
    class DB:
        def __init__(self): self.statements = []
        def execute(self, query, params):
            self.statements.append(str(query))
            return Result()
    class Engine:
        def __init__(self): self.db = DB()
        def begin(self): return self
        def execute(self, query, params): return self.db.execute(query, params)
        def __enter__(self): return self
        def __exit__(self, *args): return False
    fake_engine = Engine()
    monkeypatch.setattr(main, "engine", fake_engine)
    assert client.delete(f"/api/v1/memory-collections/{COLLECTION}").json() == {"deleted": True}
    assert any("update records set collection_id = null" in sql for sql in fake_engine.db.statements)


def test_calendar_and_insights_contracts(client, monkeypatch):
    calls = []
    def fake_run(sql, params):
        calls.append((sql, params))
        if "count(*) filter" in sql and "as journal_entries" in sql:
            return [{"journal_entries": 0, "memories": 0, "habits": 0, "habit_completions": 0, "goals_completed": 0, "journaling_days": 0, "entries_this_week": 0}]
        if "count(*) as entries" in sql:
            return [{"entries": 0, "days_noted": 0, "journal_entries": 0, "memories": 0, "habit_check_ins": 0, "milestones_completed": 0, "goals_completed": 0}]
        return []
    monkeypatch.setattr(main, "run", fake_run)
    assert client.get("/api/v1/calendar?start=2026-12-01&end=2026-12-31&types=journal,event").status_code == 200
    assert calls[-1][1]["types"] == "journal,event"
    assert client.get("/api/v1/calendar?start=2026-12-01&end=2028-02-01").status_code == 422
    assert client.get("/api/v1/insights/overview").status_code == 200
    assert client.get("/api/v1/insights/weekly?today=2026-12-28").json()["start"] == "2026-12-28"
    assert client.get("/api/v1/insights/monthly?today=2026-12-28").status_code == 200
    assert client.get("/api/v1/insights/yearly?year=2200").status_code == 422
    assert client.get("/api/v1/insights/yearly?year=2025").status_code == 200
    assert client.get("/api/v1/memories/on-this-day?day=2026-12-28").status_code == 200


def test_attachment_ownership_and_metadata(client, monkeypatch):
    calls = []
    monkeypatch.setattr(main, "run", lambda sql, params: calls.append((sql, params)) or ([{"id": RECORD}] if sql.startswith("select id from records") else [{"id": ATTACHMENT, "record_id": RECORD, "storage_path": params.get("storage_path", f"{USER}/file.png"), "original_filename": "file.png", "mime_type": "image/png", "size_bytes": 5, "caption": params.get("caption", "")}]))
    payload = {"record_id": RECORD, "storage_path": f"{USER}/file.png", "original_filename": "file.png", "mime_type": "image/png", "size_bytes": 5}
    assert client.post("/api/v1/attachments", json=payload).status_code == 201
    assert client.post("/api/v1/attachments", json={**payload, "storage_path": "someone-else/file.png"}).status_code == 403
    assert client.get(f"/api/v1/records/{RECORD}/attachments").status_code == 200
    assert client.patch(f"/api/v1/attachments/{ATTACHMENT}", json={"caption": "  A note  "}).json()["caption"] == "A note"

    monkeypatch.setattr(main, "run", lambda sql, params: [{"storage_path": f"{USER}/file.png"}] if sql.startswith("select storage_path") else [{"id": ATTACHMENT}])
    monkeypatch.setattr(main, "remove_private_files", lambda *args: None)
    assert client.delete(f"/api/v1/attachments/{ATTACHMENT}").json() == {"deleted": True}


def test_account_delete_requires_config_and_recent_auth(client, monkeypatch):
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    response = client.delete("/api/v1/account", headers={"Authorization": "Bearer abc.def.ghi"})
    assert response.status_code == 403

    def token_for(auth_time):
        payload = base64.urlsafe_b64encode(json.dumps({"auth_time": auth_time}).encode()).decode().rstrip("=")
        return f"header.{payload}.sig"
    old = token_for(int(time.time()) - 301)
    assert client.delete("/api/v1/account", headers={"Authorization": f"Bearer {old}"}).status_code == 403
    fresh = token_for(int(time.time()))
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "test-only")
    monkeypatch.setenv("SUPABASE_URL", "https://supabase.test")
    monkeypatch.setattr(main, "run", lambda sql, params: [])
    monkeypatch.setattr(main, "remove_private_files", lambda *args: None)
    monkeypatch.setattr(main.httpx, "delete", lambda *args, **kwargs: type("Response", (), {"status_code": 204})())
    assert client.delete("/api/v1/account", headers={"Authorization": f"Bearer {fresh}"}).status_code == 204


def test_import_rewrites_ids_and_returns_count(client, monkeypatch):
    generated = iter([UUID(RECORD), UUID(COLLECTION)])
    class Result:
        def __init__(self, value): self.value = value
        def mappings(self): return self
        def one(self): return {"id": self.value}
    class DB:
        def __init__(self): self.statements = []
        def execute(self, query, params):
            sql = str(query)
            self.statements.append((sql, params))
            return Result(next(generated)) if "returning id" in sql else Result(None)
    class Engine:
        def __init__(self): self.db = DB()
        def begin(self): return self
        def __enter__(self): return self.db
        def __exit__(self, *args): return False
    fake_engine = Engine()
    monkeypatch.setattr(main, "engine", fake_engine)
    source_id = "cb68b0b7-81ce-4769-81a2-421fc56577b5"
    response = client.post("/api/v1/import", json={"version": 1, "records": [{"id": source_id, "kind": "journal", "title": "Imported", "day": "2026-12-28"}]})
    assert response.status_code == 200
    assert response.json() == {"imported": 1}
    assert any("cast(:schedule_days as smallint[])" in sql for sql, _ in fake_engine.db.statements)
