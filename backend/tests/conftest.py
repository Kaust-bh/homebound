from __future__ import annotations

from datetime import date
from pathlib import Path

import pytest
from fastapi import Request
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.auth import AuthenticatedUser, get_current_user
from app.db.base import Base
from app.db.session import get_db, make_engine
from app.main import app
from app.rate_limit import rate_limiter
from app.services.calendar_service import seed_mit_manipal_calendar
from app.storage import LocalPrivateStorage, get_private_storage


@pytest.fixture(autouse=True)
def isolated_app_state(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    engine = make_engine(f"sqlite:///{tmp_path / 'test.db'}")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    storage = LocalPrivateStorage(tmp_path / "private")

    with sessions() as init_session:
        seed_mit_manipal_calendar(init_session)

    def db_dependency():
        session = sessions()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = db_dependency
    def test_auth(request: Request):
        user_id = request.headers.get("X-Test-User", "test-user")
        return AuthenticatedUser(id=user_id, email=f"{user_id}@example.test")

    app.dependency_overrides[get_current_user] = test_auth
    app.dependency_overrides[get_private_storage] = lambda: storage
    monkeypatch.setattr(rate_limiter, "check", lambda _request, now=None: None)
    yield
    app.dependency_overrides.clear()
    Base.metadata.drop_all(engine)
    engine.dispose()


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def create_test_semester(client: TestClient) -> str:
    response = client.post("/api/semesters", json={"name": "Synthetic term", "start_date": "2027-01-01", "end_date": "2027-05-31"})
    assert response.status_code == 201
    return response.json()["id"]
