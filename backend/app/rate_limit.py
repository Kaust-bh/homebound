from __future__ import annotations

import hashlib
import ipaddress
import logging
import os
import re
import threading
import time
import uuid
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Protocol

from fastapi import Request

logger = logging.getLogger("homebound.rate_limit")


@dataclass(frozen=True)
class Limit:
    requests: int
    seconds: int


class RedisClient(Protocol):
    def eval(self, script: str, numkeys: int, *keys_and_args: str | int) -> int: ...
    def ping(self) -> bool: ...


_SLIDING_WINDOW_SCRIPT = """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local max_requests = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count >= max_requests then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  return math.max(1, math.ceil((tonumber(oldest[2]) + window - now) / 1000))
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return 0
"""


class ProcessRateLimiter:
    """Local development limiter; production must use the shared Redis backend."""

    def __init__(self, redis_client: RedisClient | None = None) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._generic = Limit(int(os.getenv("HOMEBOUND_RATE_LIMIT", "180")), 60)
        self._upload = Limit(int(os.getenv("HOMEBOUND_UPLOAD_RATE_LIMIT", "8")), 600)
        self._optimization = Limit(int(os.getenv("HOMEBOUND_OPTIMIZE_RATE_LIMIT", "20")), 60)
        self._redis = redis_client
        redis_url = os.getenv("REDIS_URL", "").strip().strip("'\"")
        if self._redis is None and redis_url:
            from redis import Redis

            if redis_url.startswith("redis://") and "upstash.io" in redis_url:
                redis_url = "rediss://" + redis_url[len("redis://"):]
            elif os.getenv("REDIS_SSL", "").strip().lower() in ("true", "1") and redis_url.startswith("redis://"):
                redis_url = "rediss://" + redis_url[len("redis://"):]

            connect_timeout = int(os.getenv("REDIS_CONNECT_TIMEOUT", "5"))
            socket_timeout = int(os.getenv("REDIS_SOCKET_TIMEOUT", "5"))
            max_connections = int(os.getenv("REDIS_MAX_CONNECTIONS", "20"))
            health_check = int(os.getenv("REDIS_HEALTH_CHECK_INTERVAL", "30"))

            redis_kwargs: dict[str, object] = {
                "decode_responses": True,
                "socket_connect_timeout": connect_timeout,
                "socket_timeout": socket_timeout,
                "socket_keepalive": True,
                "health_check_interval": health_check,
                "retry_on_timeout": True,
                "max_connections": max_connections,
            }
            ssl_cert_reqs = os.getenv("REDIS_SSL_CERT_REQS")
            if ssl_cert_reqs:
                redis_kwargs["ssl_cert_reqs"] = ssl_cert_reqs.strip().lower()

            self._redis = Redis.from_url(redis_url, **redis_kwargs)
        self._production = os.getenv("HOMEBOUND_ENV", "development").lower() == "production"
        if self._production and self._redis is None:
            raise RuntimeError("REDIS_URL is required in production for shared rate limiting.")

    def _check_process(self, peer: str, group: str, limit: Limit, now: float | None = None) -> int | None:
        current = time.monotonic() if now is None else now
        key = (peer, group)
        with self._lock:
            hits = self._hits[key]
            cutoff = current - limit.seconds
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= limit.requests:
                return max(1, int(limit.seconds - (current - hits[0])))
            hits.append(current)
            if len(self._hits) > 10_000:
                self._hits = defaultdict(
                    deque,
                    {item: values for item, values in self._hits.items() if values and values[-1] > current - 600},
                )
        return None

    def check(self, request: Request, now: float | None = None) -> int | None:
        path = request.url.path
        if path in {"/api/health", "/api/ready", "/docs", "/openapi.json", "/redoc"}:
            return None
        peer = request.client.host if request.client else "unknown"
        if path.startswith("/api/upload/") or path.startswith("/api/timetable/extract"):
            group, limit = "upload", self._upload
        elif path.endswith("/optimize") or "/optimize" in path or path == "/api/plan-constrained-trip":
            group, limit = "optimization", self._optimization
        else:
            group, limit = "api", self._generic

        client_ip_header = os.getenv("HOMEBOUND_CLIENT_IP_HEADER", "").strip().lower()
        if client_ip_header:
            header_ip = request.headers.get(client_ip_header)
            if header_ip is None:
                if self._production:
                    raise RuntimeError("Trusted client IP header is missing.")
            else:
                raw_ip = header_ip.strip()
                if not raw_ip:
                    raise RuntimeError("Trusted client IP header is invalid.")
                # Render and standard proxies forward a comma-separated chain (<client_ip>, <proxy_ip>).
                # Extract and validate the leading client IP.
                client_candidate = raw_ip.split(",")[0].strip()
                if not client_candidate:
                    raise RuntimeError("Trusted client IP header is invalid.")
                try:
                    peer = str(ipaddress.ip_address(client_candidate))
                except ValueError as exc:
                    raise RuntimeError("Trusted client IP header is invalid.") from exc

        if self._redis is not None:
            peer_key = hashlib.sha256(peer.encode("utf-8")).hexdigest()
            key = f"homebound:rate:{group}:{peer_key}"
            current_ms = int((time.time() if now is None else now) * 1000)
            try:
                retry_after = self._redis.eval(
                    _SLIDING_WINDOW_SCRIPT,
                    1,
                    key,
                    current_ms,
                    limit.seconds * 1000,
                    limit.requests,
                    f"{current_ms}-{uuid.uuid4().hex}",
                )
                return int(retry_after) or None
            except Exception as exc:
                safe_err = re.sub(r'://[^@]+@', '://***:***@', str(exc))
                logger.warning(
                    "Shared rate limiting operation failed (%s: %s); falling back to bounded in-process rate limiting",
                    type(exc).__name__,
                    safe_err,
                )
                return self._check_process(peer, group, limit, now)

        return self._check_process(peer, group, limit, now)

    def ready(self) -> bool:
        if self._redis is None:
            return True
        try:
            return bool(self._redis.ping())
        except Exception:
            return False


rate_limiter = ProcessRateLimiter()
