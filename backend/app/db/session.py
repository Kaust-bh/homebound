from __future__ import annotations

import os
from collections.abc import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker


def database_url() -> str:
    configured = os.getenv("DATABASE_URL")
    if not configured and os.getenv("HOMEBOUND_ENV", "development").lower() == "production":
        raise RuntimeError("DATABASE_URL must point to PostgreSQL in production.")
    return configured or "sqlite:///./homebound.db"


def make_engine(url: str | None = None):
    configured_url = url or database_url()
    if configured_url.startswith("postgres://"):
        configured_url = configured_url.replace("postgres://", "postgresql+psycopg://", 1)
    elif configured_url.startswith("postgresql://"):
        configured_url = configured_url.replace("postgresql://", "postgresql+psycopg://", 1)
    options = {"pool_pre_ping": True}
    if configured_url.startswith("sqlite"):
        options["connect_args"] = {"check_same_thread": False}
    else:
        connect_args: dict[str, object] = {
            "connect_timeout": int(os.getenv("DATABASE_CONNECT_TIMEOUT", "5")),
        }
        if (
            ":6543" in configured_url
            or "pooler.supabase.com" in configured_url
            or os.getenv("DATABASE_PREPARE_THRESHOLD_NONE", "").lower() in ("true", "1", "yes")
        ):
            connect_args["prepare_threshold"] = None
        options["connect_args"] = connect_args
        options.update({
            "pool_size": int(os.getenv("DATABASE_POOL_SIZE", "5")),
            "max_overflow": int(os.getenv("DATABASE_MAX_OVERFLOW", "10")),
            "pool_timeout": int(os.getenv("DATABASE_POOL_TIMEOUT", "30")),
        })
    configured_engine = create_engine(configured_url, **options)
    if configured_url.startswith("sqlite"):
        @event.listens_for(configured_engine, "connect")
        def enable_foreign_keys(connection, _record):
            cursor = connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    return configured_engine


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
