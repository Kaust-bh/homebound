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
    limiter._upload = Limit(1, 30)
    assert limiter.check(request(), now=20) is None
    assert limiter.check(request(), now=21) == 9
    assert limiter.check(request("/api/semesters/id/optimize"), now=20) is None
    assert limiter.check(request("/api/semesters/id/optimize"), now=21) is None
    assert limiter.check(request("/api/semesters/id/optimize"), now=22) == 58
    # Verify anonymous optimization shares the optimization bucket on another peer
    assert limiter.check(request("/api/optimize/anonymous", host="192.0.2.11"), now=20) is None
    assert limiter.check(request("/api/optimize/anonymous", host="192.0.2.11"), now=21) is None
    assert limiter.check(request("/api/optimize/anonymous", host="192.0.2.11"), now=22) == 58
    # Verify anonymous timetable extract uses the upload bucket
    assert limiter.check(request("/api/timetable/extract", host="192.0.2.12"), now=20) is None
    assert limiter.check(request("/api/timetable/extract", host="192.0.2.12"), now=21) == 29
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


def test_redis_ready_catches_ping_exceptions_and_returns_false() -> None:
    class FailingPingRedis:
        def ping(self) -> bool:
            raise ConnectionError("Connection refused by synthetic mock")

    limiter = ProcessRateLimiter(redis_client=FailingPingRedis())
    assert limiter.ready() is False


def test_redis_url_normalization_tls_and_connection_options(monkeypatch) -> None:
    captured_urls: list[str] = []
    captured_kwargs: list[dict] = []

    class FakeRedisFactory:
        @classmethod
        def from_url(cls, url: str, **kwargs):
            captured_urls.append(url)
            captured_kwargs.append(kwargs)
            return SharedFakeRedis()

    monkeypatch.setattr("redis.Redis.from_url", FakeRedisFactory.from_url)

    # Whitespace and quotes stripping + Upstash TLS auto-upgrade
    monkeypatch.setenv("REDIS_URL", "  'redis://default:synthetic-token@global-upstash.upstash.io:6379' \n")
    ProcessRateLimiter()
    assert captured_urls[-1] == "rediss://default:synthetic-token@global-upstash.upstash.io:6379"
    assert captured_kwargs[-1]["socket_connect_timeout"] >= 5
    assert captured_kwargs[-1]["socket_timeout"] >= 5
    assert captured_kwargs[-1]["socket_keepalive"] is True
    assert captured_kwargs[-1]["health_check_interval"] == 30
    assert captured_kwargs[-1]["retry_on_timeout"] is True

    # Explicit REDIS_SSL env var upgrade
    monkeypatch.setenv("REDIS_URL", "redis://localhost:6379")
    monkeypatch.setenv("REDIS_SSL", "true")
    ProcessRateLimiter()
    assert captured_urls[-1] == "rediss://localhost:6379"


def test_redis_transient_failure_falls_back_to_bounded_in_process_limiter() -> None:
    class FlakyRedis:
        def eval(self, *args, **kwargs):
            raise ConnectionError("Upstash socket timeout or network drop")

        def ping(self) -> bool:
            return True

    limiter = ProcessRateLimiter(redis_client=FlakyRedis())
    limiter._generic = Limit(2, 60)

    # First request: Redis eval fails, falls back to in-process limiter and succeeds
    assert limiter.check(request(host="192.0.2.77")) is None

    # Second request: within limit, succeeds
    assert limiter.check(request(host="192.0.2.77")) is None

    # Third request: exceeds in-process limit, actively rate limited (returns retry_after)
    retry_after = limiter.check(request(host="192.0.2.77"))
    assert retry_after is not None
    assert retry_after > 0


def test_redis_recovery_after_transient_failure() -> None:
    call_count = 0

    class RecoveringRedis:
        def eval(self, script, numkeys, key, current_ms, window, max_requests, member):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                raise ConnectionError("Transient network blip")
            return 0  # Allowed by Redis script

        def ping(self) -> bool:
            return True

    limiter = ProcessRateLimiter(redis_client=RecoveringRedis())
    limiter._generic = Limit(5, 60)

    # Call 1: Redis throws error, falls back to in-process limiter without failing request
    res1 = limiter.check(request(host="192.0.2.88"))
    assert res1 is None
    assert call_count == 1

    # Call 2: Redis has recovered, calls Redis eval and succeeds via shared Redis
    res2 = limiter.check(request(host="192.0.2.88"))
    assert res2 is None
    assert call_count == 2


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


@pytest.mark.parametrize("origin", [
    "https://home-bound.app",
    "https://www.home-bound.app",
])
def test_cors_preflight_and_get_for_production_origins(client: TestClient, origin: str) -> None:
    # 1. Preflight OPTIONS request
    preflight = client.options(
        "/api/academic-calendar/current",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Content-Type, Authorization",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers["access-control-allow-origin"] == origin
    assert preflight.headers["access-control-allow-credentials"] == "true"
    assert "GET" in preflight.headers["access-control-allow-methods"]

    # 2. Standard GET request
    response = client.get("/api/health", headers={"Origin": origin})
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"


@pytest.mark.parametrize("origin", [
    "https://home-bound.app",
    "https://www.home-bound.app",
])
def test_cors_headers_preserved_on_error_responses(client: TestClient, monkeypatch, origin: str) -> None:
    from app.main import rate_limiter

    def failing_check(_request, now=None):
        raise ConnectionError("Simulated Redis failure")

    monkeypatch.setattr(rate_limiter, "check", failing_check)

    response = client.get("/api/semesters", headers={"Origin": origin})
    assert response.status_code == 503
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"


def test_cors_rejects_untrusted_origins(client: TestClient) -> None:
    untrusted = "https://untrusted-site.example.com"
    response = client.get("/api/health", headers={"Origin": untrusted})
    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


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


def test_x_forwarded_for_client_ip_validation(monkeypatch) -> None:
    monkeypatch.setenv("HOMEBOUND_ENV", "production")
    monkeypatch.setenv("HOMEBOUND_CLIENT_IP_HEADER", "x-forwarded-for")
    store = SharedFakeRedis()
    limiter = ProcessRateLimiter(redis_client=store)
    limiter._generic = Limit(2, 10)

    # Valid IPv4
    assert limiter.check(request(headers=[(b"x-forwarded-for", b"203.0.113.195")])) is None

    # Valid IPv6
    assert limiter.check(request(headers=[(b"x-forwarded-for", b"2001:db8::1")])) is None

    # Valid IPv6 canonicalization sharing rate limit
    limiter_ipv6 = ProcessRateLimiter(redis_client=store)
    limiter_ipv6._generic = Limit(1, 10)
    assert limiter_ipv6.check(request(headers=[(b"x-forwarded-for", b"2001:0db8:0000:0000:0000:0000:0000:0042")])) is None
    assert limiter_ipv6.check(request(headers=[(b"x-forwarded-for", b"2001:db8::42")])) is not None

    # Missing header in production fails closed
    with pytest.raises(RuntimeError, match="missing"):
        limiter.check(request())

    # Malformed IP values rejected
    for malformed in [b"not-an-ip", b"203.0.113.999", b"198.51.100.24:8080", b"", b"   ", b",", b", 203.0.113.1"]:
        with pytest.raises(RuntimeError, match="invalid"):
            limiter.check(request(headers=[(b"x-forwarded-for", malformed)]))

    # Comma-separated proxy chains safely extract and validate the leading client IP
    limiter_chain = ProcessRateLimiter(redis_client=store)
    limiter_chain._generic = Limit(1, 10)
    assert limiter_chain.check(request(headers=[(b"x-forwarded-for", b"198.51.100.55, 70.41.3.18")])) is None
    assert limiter_chain.check(request(headers=[(b"x-forwarded-for", b"198.51.100.55, 172.71.0.1")])) is not None

    # Local development behavior unchanged (missing header falls back to request.client.host)
    monkeypatch.setenv("HOMEBOUND_ENV", "development")
    dev_limiter = ProcessRateLimiter(redis_client=store)
    dev_limiter._generic = Limit(1, 10)
    assert dev_limiter.check(request(host="127.0.0.1")) is None
    assert dev_limiter.check(request(host="127.0.0.1")) is not None


def test_readiness_db_connection_failure(client: TestClient, monkeypatch) -> None:
    import app.main
    from sqlalchemy.exc import OperationalError

    class FailingSession:
        def execute(self, *args, **kwargs):
            raise OperationalError("SELECT 1", {}, Exception("Connection refused"))
        def close(self):
            pass

    monkeypatch.setattr(app.main, "SessionLocal", lambda: FailingSession())

    # /api/ready must return 503 when database check fails
    ready_resp = client.get("/api/ready")
    assert ready_resp.status_code == 503
    assert ready_resp.json() == {"detail": "Database is unavailable."}

    # /api/health must remain lightweight and independent of DB connectivity
    health_resp = client.get("/api/health")
    assert health_resp.status_code == 200
    assert health_resp.json() == {"status": "ok", "service": "homebound-api"}


def test_readiness_db_timeout(client: TestClient, monkeypatch) -> None:
    import time
    import app.main

    class HangingSession:
        def execute(self, *args, **kwargs):
            time.sleep(0.15)
        def close(self):
            pass

    monkeypatch.setattr(app.main, "SessionLocal", lambda: HangingSession())
    monkeypatch.setenv("READINESS_DB_TIMEOUT", "0.05")

    ready_resp = client.get("/api/ready")
    assert ready_resp.status_code == 503
    assert ready_resp.json() == {"detail": "Database readiness check timed out."}


def test_readiness_redis_unavailable(client: TestClient, monkeypatch) -> None:
    from app.main import rate_limiter

    monkeypatch.setattr(rate_limiter, "ready", lambda: False)
    ready_resp = client.get("/api/ready")
    assert ready_resp.status_code == 503
    assert ready_resp.json() == {"detail": "Shared rate limiting backend is unavailable."}


def test_readiness_redis_timeout(client: TestClient, monkeypatch) -> None:
    import time
    from app.main import rate_limiter

    def hanging_ready():
        time.sleep(0.15)
        return True

    monkeypatch.setattr(rate_limiter, "ready", hanging_ready)
    monkeypatch.setenv("READINESS_REDIS_TIMEOUT", "0.05")

    ready_resp = client.get("/api/ready")
    assert ready_resp.status_code == 503
    assert ready_resp.json() == {"detail": "Shared rate limiting backend is unavailable."}


def test_database_engine_configuration_options() -> None:
    from app.db.session import make_engine

    # 1. SQLite: retains check_same_thread=False, no postgres options
    sqlite_eng = make_engine("sqlite:///:memory:")
    assert sqlite_eng.dialect.name == "sqlite"
    assert sqlite_eng.pool._pre_ping is True

    # 2. Standard Postgres: adds connect_timeout=5, preserves pool options
    pg_eng = make_engine("postgresql+psycopg://user:pass@localhost:5432/db")
    assert pg_eng.dialect.name == "postgresql"
    assert pg_eng.pool._pre_ping is True

    # 3. Supabase Pooler (port 6543): adds connect_timeout=5 AND prepare_threshold=None
    pooler_eng_port = make_engine("postgresql+psycopg://user:pass@db.example.test:6543/postgres")
    assert pooler_eng_port.dialect.name == "postgresql"

    # 4. Supabase Pooler hostname: adds prepare_threshold=None
    pooler_eng_host = make_engine("postgresql+psycopg://user:pass@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres")
    assert pooler_eng_host.dialect.name == "postgresql"
