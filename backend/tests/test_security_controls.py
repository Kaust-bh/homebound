from __future__ import annotations

import os
from uuid import uuid4

import pytest
from starlette.requests import Request
from fastapi.testclient import TestClient

from app.rate_limit import Limit, ProcessRateLimiter


def request(path: str = "/api/semesters", host: str = "192.0.2.10", headers: list[tuple[bytes, bytes]] | None = None) -> Request:
    return Request({
        "type": "http",
        "method": "GET",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "headers": headers or [],
        "client": (host, 1234),
        "server": ("testserver", 80),
        "scheme": "http",
        "http_version": "1.1",
        "root_path": "",
    })


def test_per_process_rate_limiter_applies_route_buckets_and_retry_delay() -> None:
    limiter = ProcessRateLimiter()
    limiter._generic = Limit(1, 10)
    limiter._optimization = Limit(2, 60)
    assert limiter.check(request(), now=20) is None
    assert limiter.check(request(), now=21) == 9
    assert limiter.check(request("/api/semesters/id/optimize"), now=20) is None
    assert limiter.check(request("/api/semesters/id/optimize"), now=21) is None
    assert limiter.check(request("/api/semesters/id/optimize"), now=22) == 58
    assert limiter.check(request("/api/health"), now=22) is None


class SharedFakeRedis:
    def __init__(self) -> None:
        self.windows: dict[str, list[tuple[int, str]]] = {}

    def eval(self, _script: str, _numkeys: int, key: str, now: int, window: int, limit: int, member: str) -> int:
        active = [(score, value) for score, value in self.windows.get(key, []) if score > now - window]
        if len(active) >= limit:
            self.windows[key] = active
            return max(1, int((active[0][0] + window - now + 999) / 1000))
        active.append((now, member))
        self.windows[key] = active
        return 0

    def ping(self) -> bool:
        return True


def test_redis_rate_limit_is_shared_across_limiter_instances(monkeypatch) -> None:
    monkeypatch.setenv("HOMEBOUND_ENV", "production")
    monkeypatch.delenv("HOMEBOUND_CLIENT_IP_HEADER", raising=False)
    shared_store = SharedFakeRedis()
    first = ProcessRateLimiter(redis_client=shared_store)
    second = ProcessRateLimiter(redis_client=shared_store)
    first._generic = Limit(1, 10)
    second._generic = Limit(1, 10)
    assert first.check(request(), now=20) is None
    assert second.check(request(), now=21) == 9
    assert second.ready()


def test_production_requires_shared_rate_limit_backend(monkeypatch) -> None:
    monkeypatch.setenv("HOMEBOUND_ENV", "production")
    monkeypatch.delenv("REDIS_URL", raising=False)
    with pytest.raises(RuntimeError, match="REDIS_URL is required"):
        ProcessRateLimiter()


@pytest.mark.skipif(not os.getenv("TEST_REDIS_URL"), reason="Set TEST_REDIS_URL to a disposable Redis/Valkey instance")
def test_live_redis_rate_limit_is_shared_across_worker_instances() -> None:
    from redis import Redis

    store = Redis.from_url(os.environ["TEST_REDIS_URL"], decode_responses=True)
    first = ProcessRateLimiter(redis_client=store)
    second = ProcessRateLimiter(redis_client=store)
    first._generic = Limit(1, 10)
    second._generic = Limit(1, 10)
    unique_host = f"192.0.2.{int(uuid4().hex[:2], 16)}"
    assert first.check(request(host=unique_host)) is None
    assert second.check(request(host=unique_host)) is not None
    assert second.ready()


def test_health_headers_and_database_readiness(client: TestClient) -> None:
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.headers["X-Content-Type-Options"] == "nosniff"
    assert health.headers["X-Frame-Options"] == "DENY"
    assert client.get("/api/ready").json() == {"status": "ready", "database": "ok"}


def test_shared_rate_limit_backend_failure_fails_closed(client: TestClient, monkeypatch) -> None:
    from app.main import rate_limiter

    def unavailable(_request, now=None):
        raise ConnectionError("private endpoint credentials omitted")

    monkeypatch.setattr(rate_limiter, "check", unavailable)
    response = client.get("/api/semesters")
    assert response.status_code == 503
    assert "credentials" not in response.text


def test_production_configuration_requires_private_service_settings(monkeypatch) -> None:
    from app.main import validate_production_configuration

    monkeypatch.setenv("HOMEBOUND_ENV", "production")
    for key in ("DATABASE_URL", "REDIS_URL", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_STORAGE_BUCKET", "HOMEBOUND_FRONTEND_ORIGINS", "HOMEBOUND_CLIENT_IP_HEADER"):
        monkeypatch.delenv(key, raising=False)
    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        validate_production_configuration()


def test_configured_proxy_client_ip_header_is_validated_and_shared(monkeypatch) -> None:
    monkeypatch.setenv("HOMEBOUND_ENV", "production")
    monkeypatch.setenv("HOMEBOUND_CLIENT_IP_HEADER", "cf-connecting-ip")
    store = SharedFakeRedis()
    first = ProcessRateLimiter(redis_client=store)
    second = ProcessRateLimiter(redis_client=store)
    first._generic = Limit(1, 10)
    second._generic = Limit(1, 10)
    assert first.check(request(host="10.0.0.1", headers=[(b"cf-connecting-ip", b"198.51.100.24")])) is None
    assert second.check(request(host="10.0.0.2", headers=[(b"cf-connecting-ip", b"198.51.100.24")])) is not None
    with pytest.raises(RuntimeError, match="invalid"):
        second.check(request(headers=[(b"cf-connecting-ip", b"not-an-ip")]))
    with pytest.raises(RuntimeError, match="missing"):
        second.check(request())
