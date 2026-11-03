from __future__ import annotations

import csv
import io
import os
import subprocess
import sys

from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from conftest import create_test_semester
from app.storage import LocalPrivateStorage
from app.auth import AuthenticatedUser
from app.db.base import Base
from app.db.models import Semester
from app.db.session import make_engine
from app.api.schemas import SemesterCreate
from app.services.semester_service import create_semester


def csv_file(rows: list[list[str]]) -> bytes:
    output = io.StringIO()
    csv.writer(output).writerows(rows)
    return output.getvalue().encode()


def test_multiple_semesters_and_user_scoped_access(client: TestClient) -> None:
    first = create_test_semester(client)
    second = client.post("/api/semesters", json={"name": "Synthetic spring", "start_date": "2028-01-01", "end_date": "2028-05-31"}).json()
    assert len(client.get("/api/semesters").json()) == 2
    other_user = client.get("/api/semesters", headers={"X-Test-User": "other"})
    assert other_user.json() == []
    assert client.get(f"/api/semesters/{first}", headers={"X-Test-User": "other"}).status_code == 404
    assert client.patch(f"/api/semesters/{second['id']}", json={"name": "Renamed synthetic spring"}).status_code == 200


def test_verified_timetable_version_and_calendar_persist_for_semester(client: TestClient) -> None:
    semester_id = create_test_semester(client)
    headers = {"X-Test-User": "test-user"}
    first = client.post("/api/upload/timetable", files={"file": ("week.csv", csv_file([
        ["Subject", "Day", "Start", "End", "Type"], ["Synthetic physics", "Monday", "09:00", "10:00", "Lecture"]
    ]), "text/csv")}, data={"semester_id": semester_id}, headers=headers).json()
    assert client.get(f"/api/semesters/{semester_id}").json()["sessions"] == []
    assert client.post(f"/api/extraction/{first['id']}/verify").status_code == 200
    second = client.post("/api/upload/timetable", files={"file": ("week2.csv", csv_file([
        ["Subject", "Day", "Start", "End", "Type"], ["Synthetic chemistry", "Tuesday", "11:00", "12:00", "Lecture"]
    ]), "text/csv")}, data={"semester_id": semester_id}).json()
    assert client.post(f"/api/extraction/{second['id']}/verify").status_code == 200
    calendar = client.post("/api/upload/calendar", files={"file": ("calendar.csv", csv_file([
        ["Date", "Event", "Category"], ["2027-02-01", "Synthetic break", "Holiday"]
    ]), "text/csv")}, data={"semester_id": semester_id}).json()
    assert client.post(f"/api/extraction/{calendar['id']}/verify").status_code == 200
    saved = client.get(f"/api/semesters/{semester_id}").json()
    assert saved["timetable_version"] == 2
    assert [item["subject"] for item in saved["sessions"]] == ["Synthetic chemistry"]
    assert saved["events"][0]["title"] == "Synthetic break"
    assert len(saved["documents"]) == 3
    assert client.get(f"/api/semesters/{semester_id}").json()["sessions"][0]["subject"] == "Synthetic chemistry"


def test_semester_delete_cascades_and_private_storage_rejects_traversal(tmp_path, client: TestClient) -> None:
    storage = LocalPrivateStorage(tmp_path / "private")
    storage.put("user/semester/doc.pdf", b"private", "application/pdf")
    assert storage.get("user/semester/doc.pdf") == b"private"
    assert (tmp_path / "private/user/semester/doc.pdf").stat().st_mode & 0o777 == 0o600
    try:
        storage.get("../escape")
    except ValueError:
        pass
    else:
        raise AssertionError("path traversal must be rejected")
    semester_id = create_test_semester(client)
    uploaded = client.post("/api/upload/timetable", files={"file": ("week.csv", csv_file([
        ["Subject", "Day", "Start", "End", "Type"], ["Synthetic physics", "Monday", "09:00", "10:00", "Lecture"]
    ]), "text/csv")}, data={"semester_id": semester_id}).json()
    assert client.delete(f"/api/semesters/{semester_id}").status_code == 204
    assert client.get(f"/api/extraction/{uploaded['id']}").status_code == 404


def test_alembic_initial_migration_up_and_down(tmp_path) -> None:
    database = tmp_path / "migration.db"
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{database}"}
    config = str(__import__("pathlib").Path(__file__).parents[1] / "alembic.ini")
    subprocess.run([sys.executable, "-m", "alembic", "-c", config, "upgrade", "head"], env=env, check=True, capture_output=True)
    subprocess.run([sys.executable, "-m", "alembic", "-c", config, "downgrade", "base"], env=env, check=True, capture_output=True)
    subprocess.run([sys.executable, "-m", "alembic", "-c", config, "upgrade", "head"], env=env, check=True, capture_output=True)


def test_saved_semester_survives_engine_restart(tmp_path) -> None:
    url = f"sqlite:///{tmp_path / 'persistent.db'}"
    first_engine = make_engine(url)
    Base.metadata.create_all(first_engine)
    first_session = sessionmaker(bind=first_engine, expire_on_commit=False)()
    row = create_semester(first_session, AuthenticatedUser(id="restart-user", email="restart@example.test"), SemesterCreate(name="Persisted synthetic term", start_date="2027-01-01", end_date="2027-05-31"))
    semester_id = row.id
    first_session.close()
    first_engine.dispose()

    restarted_engine = make_engine(url)
    restarted_session = sessionmaker(bind=restarted_engine)()
    saved = restarted_session.get(Semester, semester_id)
    assert saved is not None
    assert saved.name == "Persisted synthetic term"
    restarted_session.close()
    restarted_engine.dispose()
