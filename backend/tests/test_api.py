from fastapi.testclient import TestClient

from app.main import app


def test_optimize_api_returns_validated_ranked_recommendations() -> None:
    client = TestClient(app)
    response = client.post("/api/optimize", json={
        "semester": {
            "id": "api-test",
            "name": "Synthetic API semester",
            "start_date": "2025-01-06",
            "end_date": "2025-01-12",
            "sessions": [],
            "events": [],
        },
        "preferences": {
            "duration_days": 2,
            "earliest_departure": "2025-01-06",
            "latest_return": "2025-01-12",
            "excluded_dates": [],
        },
        "overrides": [],
    })
    assert response.status_code == 200
    body = response.json()
    assert len(body["recommendations"]) == 5
    assert body["windows_evaluated"] == 6
    assert body["recommendations"][0]["departure_date"] == "2025-01-06"
    assert body["recommendations"][0]["return_date"] == "2025-01-07"


def test_optimize_api_rejects_invalid_duration() -> None:
    response = TestClient(app).post("/api/optimize", json={
        "semester": {"id": "x", "name": "x", "start_date": "2025-01-01", "end_date": "2025-02-01"},
        "preferences": {"duration_days": 1, "earliest_departure": "2025-01-01", "latest_return": "2025-02-01"},
    })
    assert response.status_code == 422
