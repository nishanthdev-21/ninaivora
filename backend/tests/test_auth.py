import httpx
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    assert client.get("/health").status_code == 200


def test_private_route_needs_token():
    assert client.get("/api/v1/me").status_code == 401


def test_rejected_token(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "http://supabase.test")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon")
    monkeypatch.setattr(httpx, "get", lambda *a, **k: httpx.Response(401))
    assert client.get("/api/v1/me", headers={"Authorization": "Bearer bad"}).status_code == 401
