from fastapi.testclient import TestClient

from app.deps import membership
from app.main import app
from app.routes import messages


class FakeTable:
    def __init__(self, inserted):
        self.inserted = inserted

    def insert(self, row):
        self.inserted.append(row)
        self.data = [{"id": "m1", **row}]
        return self

    def execute(self):
        return self

    def __getattr__(self, _):
        # select/eq/single all just chain
        return lambda *a, **k: self


class FakeDb:
    def __init__(self):
        self.inserted = []

    def table(self, _):
        return FakeTable(self.inserted)


def send(monkeypatch, text):
    db = FakeDb()
    asked = []
    monkeypatch.setattr(messages, "get_client", lambda: db)
    monkeypatch.setattr(messages, "ask_ai", lambda pid, q: asked.append(q) or "on track")
    app.dependency_overrides[membership] = lambda: {"project_id": "p1", "role": "member", "user": {"id": "u1"}}
    try:
        TestClient(app).post("/projects/p1/messages", json={"content": text})
    finally:
        app.dependency_overrides.clear()
    return db.inserted, asked


def test_at_ai_posts_a_reply(monkeypatch):
    inserted, asked = send(monkeypatch, "hey @ai, what's left")
    assert asked == ["hey @ai, what's left"]
    assert inserted[1]["is_ai"] is True
    assert inserted[1]["content"] == "on track"


def test_plain_message_skips_ai(monkeypatch):
    inserted, asked = send(monkeypatch, "@aiden you around")
    assert asked == []
    assert len(inserted) == 1


def test_ai_failure_still_replies(monkeypatch):
    def boom(pid, q):
        raise RuntimeError("db fell over")

    db = FakeDb()
    monkeypatch.setattr(messages, "get_client", lambda: db)
    monkeypatch.setattr(messages, "ask_ai", boom)
    app.dependency_overrides[membership] = lambda: {"project_id": "p1", "role": "member", "user": {"id": "u1"}}
    try:
        TestClient(app).post("/projects/p1/messages", json={"content": "@ai hi"})
    finally:
        app.dependency_overrides.clear()
    assert db.inserted[1]["is_ai"] is True
