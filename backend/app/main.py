import os
import asyncio
import logging
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi import Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.anonymous import router as anonymous_router
from app.api.calendar import router as calendar_router
from app.api.extraction import router as extraction_router
from app.api.optimization import router as optimization_router
from app.api.semesters import router as semester_router
from app.domain.models import OptimizationRequest, OptimizationResponse
from app.domain.optimizer import optimize
from app.db.session import SessionLocal
from app.rate_limit import rate_limiter


if os.getenv("SENTRY_DSN"):
    import sentry_sdk
    from sentry_sdk.integrations.fastapi import FastApiIntegration
    from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration

    sentry_sdk.init(
        dsn=os.environ["SENTRY_DSN"],
        environment=os.getenv("HOMEBOUND_ENV", "development"),
        send_default_pii=False,
        max_request_body_size="never",
        traces_sample_rate=float(os.getenv("SENTRY_TRACES_SAMPLE_RATE", "0.05")),
        integrations=[FastApiIntegration(), SqlalchemyIntegration()],
    )

def validate_production_configuration() -> None:
    if os.getenv("HOMEBOUND_ENV", "development").lower() != "production":
        return
    required = (
        "DATABASE_URL",
        "REDIS_URL",
        "SUPABASE_URL",
        "SUPABASE_ANON_KEY",
        "SUPABASE_SERVICE_ROLE_KEY",
        "SUPABASE_STORAGE_BUCKET",
        "HOMEBOUND_FRONTEND_ORIGINS",
        "HOMEBOUND_CLIENT_IP_HEADER",
    )
    missing = [name for name in required if not os.getenv(name)]
    if missing:
        raise RuntimeError("Missing required production configuration: " + ", ".join(missing))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_production_configuration()
    yield


app = FastAPI(
    title="Homebound API",
    description="Academic schedule and travel-window planning API.",
    version="0.1.0",
    lifespan=lifespan,
)
logger = logging.getLogger("homebound.api")

def get_allowed_frontend_origins() -> list[str]:
    default_origins = [
        "https://home-bound.app",
        "https://www.home-bound.app",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    configured = [
        item.strip()
        for item in os.getenv("HOMEBOUND_FRONTEND_ORIGINS", "").split(",")
        if item.strip()
    ]
    origins: list[str] = []
    for origin in [*configured, *default_origins]:
        if origin and origin not in origins:
            origins.append(origin)
    return origins


@app.middleware("http")
async def production_headers_and_rate_limits(request: Request, call_next):
    if request.method == "OPTIONS":
        return await call_next(request)
    try:
        retry_after = await asyncio.to_thread(rate_limiter.check, request)
    except Exception as exc:
        safe_err = re.sub(r'://[^@]+@', '://***:***@', str(exc))
        logger.error(
            "Shared rate limiting backend unavailable (%s: %s)",
            type(exc).__name__,
            safe_err,
        )
        if os.getenv("SENTRY_DSN"):
            import sentry_sdk

            sentry_sdk.capture_exception(exc)
        return JSONResponse(
            {"detail": "Request protection is temporarily unavailable. Please retry shortly."},
            status_code=503,
            headers={"Retry-After": "5", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY"},
        )
    if retry_after is not None:
        return JSONResponse({"detail": "Too many requests. Please wait and retry."}, status_code=429, headers={"Retry-After": str(retry_after)})
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if os.getenv("HOMEBOUND_ENV", "development").lower() == "production":
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


# Add CORSMiddleware after custom HTTP middlewares so it acts as the outermost layer,
# ensuring preflights (OPTIONS) and error responses (503/429/500) include CORS headers.
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_frontend_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(calendar_router)
app.include_router(anonymous_router)
app.include_router(extraction_router)
app.include_router(optimization_router)
app.include_router(semester_router)


@app.get("/api/health", tags=["system"])
def health() -> dict[str, str]:
    """Report that the API process is ready."""
    return {"status": "ok", "service": "homebound-api"}


@app.get("/api/ready", tags=["system"])
async def readiness() -> dict[str, str]:
    """Check database and rate-limiting connectivity for deployment readiness probes."""
    def _check_db() -> None:
        session = SessionLocal()
        try:
            session.execute(text("SELECT 1"))
        finally:
            session.close()

    db_timeout = float(os.getenv("READINESS_DB_TIMEOUT", "3.0"))
    try:
        await asyncio.wait_for(asyncio.to_thread(_check_db), timeout=db_timeout)
    except asyncio.TimeoutError as exc:
        logger.error("Database readiness check timed out after %ss", db_timeout)
        raise HTTPException(status_code=503, detail="Database readiness check timed out.") from exc
    except Exception as exc:
        safe_err = re.sub(r'://[^@]+@', '://***:***@', str(exc))
        logger.error("Database readiness check failed: %s", safe_err)
        if os.getenv("SENTRY_DSN"):
            import sentry_sdk

            sentry_sdk.capture_exception(exc)
        raise HTTPException(status_code=503, detail="Database is unavailable.") from exc

    redis_timeout = float(os.getenv("READINESS_REDIS_TIMEOUT", "3.0"))
    try:
        is_ready = await asyncio.wait_for(asyncio.to_thread(rate_limiter.ready), timeout=redis_timeout)
        if not is_ready:
            raise HTTPException(status_code=503, detail="Shared rate limiting backend is unavailable.")
    except asyncio.TimeoutError as exc:
        logger.error("Shared rate limiting readiness check timed out after %ss", redis_timeout)
        raise HTTPException(status_code=503, detail="Shared rate limiting backend is unavailable.") from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Shared rate limiting readiness check failed")
        if os.getenv("SENTRY_DSN"):
            import sentry_sdk

            sentry_sdk.capture_exception(exc)
        raise HTTPException(status_code=503, detail="Shared rate limiting backend is unavailable.") from exc
    return {"status": "ready", "database": "ok"}


@app.post("/api/optimize", response_model=OptimizationResponse, tags=["optimization"])
def optimize_schedule(request: OptimizationRequest) -> OptimizationResponse:
    """Rank academic-calendar travel windows for a supplied semester."""
    return optimize(request)
