# Homebound Architecture

## Repository structure

The repository is a small monorepo with independently runnable applications:

```text
frontend/       Next.js App Router, TypeScript, Tailwind
backend/        FastAPI API and Python domain modules
docs/           Product and engineering docs
```

## Boundaries

- **Frontend** renders public pages, upload and verification workflows, and recommendations. It communicates with the API through versioned JSON contracts; it does not calculate academic penalties.
- **Backend API** validates requests, enforces ownership, and coordinates domain services.
- **Domain modules** contain scheduling/optimization, extraction, and attendance logic. The optimizer is pure Python and has no frontend, database, or AI dependency.
- **Persistence** uses SQLAlchemy with Alembic and PostgreSQL. Keep each important entity in structured columns and bind each recommendation to the timetable version used.
- **Document processing** validates file size/type before parsing and returns structured data plus ambiguity metadata. Storage remains private.

## Initial data model direction

Users own semesters. Semesters own timetable versions, academic events, overrides, attendance records and preferences. A timetable version owns session records. Recommendations refer to a semester, exact timetable version, request constraints and ranked result records. Avoid one opaque JSON document for core searchable fields.

## API direction

Expose `/api` REST endpoints for timetable/calendar upload, retrieval and edits; optimization; recommendation retrieval; and attendance. Use Pydantic schemas rather than returning ORM entities. Add authentication before exposing user data beyond local development.

## Phase 1 decisions

- Next.js App Router + TypeScript + Tailwind frontend and FastAPI backend, kept in separate `frontend/` and `backend/` directories.
- Start with a static, useful product landing page and a health endpoint; no fake recommendations or fabricated academic records.
- Keep database setup deferred until the domain schema is implemented, avoiding an unused database dependency in the foundation.
- Configure an API base URL through an environment variable. Local frontend remains runnable without the backend.

## Persistence, authentication and storage

SQLAlchemy models in `backend/app/db/models.py` map users, semesters, timetables, timetable versions, sessions, session week indexes, academic events, schedule overrides, uploaded documents and extraction records. Alembic migrations live in `backend/migrations`; apply with `alembic upgrade head`. PostgreSQL is the production target; SQLite is the local/test fallback. Foreign keys cascade from user to semester documents and schedule data. Partial unique indexes enforce one current timetable version per timetable.

Supabase Auth owns registration, passwords and sessions. The frontend uses the Supabase client and sends its access token to protected APIs. The backend validates tokens against Supabase Auth `/auth/v1/user`; resource queries are scoped to the authenticated subject. A client supplied user ID is never used as identity. Extraction drafts and source documents are retained separately from verified academic rows. Verification is the only path that creates a current timetable version or calendar data.

Uploaded files are stored through a private-storage interface. Supabase Storage uses a private bucket and server-side service role key; local development uses files outside the static frontend tree with 0700 directory and 0600 file permissions. Downloads are proxied through an ownership-checked API route rather than public URLs. Semester deletion cascades relational data and removes associated private objects.

## Local development

See the root README for local commands and the Phase 7 deployment runbook. Frontend and backend can be started independently. PostgreSQL, Supabase authentication/private uploads and Redis are production dependencies; local SQLite/filesystem storage remain development fallbacks.

## Scheduling domain and optimizer

`backend/app/domain/models.py` defines the Pydantic domain and HTTP input/output schemas. `backend/app/domain/optimizer.py` is a pure scheduling module; it imports no FastAPI, persistence, or AI code. Recurring sessions are expanded against semester dates using semester-relative seven-day week indexes. Alternating schedules use `week_offset` (`0` for even-indexed weeks, `1` for odd-indexed weeks); an optional `weeks` list selects explicit week indexes. Date-specific overrides are applied after recurring expansion. A holiday event suppresses all session occurrences on each holiday date.

Trip intervals include both departure and return dates, so a duration of `N` covers `N` calendar days. Candidate dates must fit wholly inside the semester and requested earliest/latest bounds. Excluded dates filter out any candidate that contains one. Holiday dates have no class occurrences and carry no penalty. Non-holiday events count once per event record when they overlap a window; date ranges are not charged once per day. Set an event's optional `session_id` when it represents a timetable occurrence, and that matching occurrence is counted only once. Exams in either sessions or events reject a window by default, while the caller may opt into weighted exam penalties.

Default score is `sum(weight(session_type) for each missed occurrence)`: lecture 1, tutorial 1, practical 3, quiz 5, assignment 5 and examination 10. Lower scores rank first. Ties are broken by practical count, total missed commitments, assessment count, departure date and return date. Ineligible exam-conflict windows are counted in `windows_rejected` but are not returned. Result count is at most five.

`POST /api/optimize` accepts a semester, trip preferences, optional overrides and optional weights. The Pydantic response includes each ranked interval, missed occurrences, category counts, weighted penalty, eligibility and explanation, plus evaluated/rejected window counts. It remains stateless for synthetic and internal use. Authenticated planning uses `POST /api/semesters/{id}/optimize`; it checks ownership and readiness, loads the verified current timetable version, associated calendar events and version-scoped overrides, then invokes the same pure optimizer. The request contains trip preferences only; academic records supplied by the client are not accepted.

Each planning request persists an `OptimizationRun`, normalized `TripPreferences`, ranked `Recommendation` rows and `MissedSessionDetail` rows in one transaction. A run references the user, semester, exact timetable version, and calendar extraction used. Its JSON input snapshot records sessions, events, overrides, weights and preferences so later calendar replacement does not rewrite old results. `GET /api/semesters/{id}/optimization-runs` lists history; `GET /api/optimization-runs/{id}` returns a reproducible result; `PATCH /api/recommendations/{id}` toggles saved state. All are user-scoped.

Readiness requires an owned semester, a verified timetable with sessions, a verified calendar with events, valid semester dates, and a trip date range within the semester long enough for the chosen duration. Failures return an actionable 409 detail. Date exclusions remove any overlapping window; examination blocking is on by default. PostgreSQL migration integration is opt-in via a disposable `TEST_POSTGRES_URL`; this environment did not have a live database configured. PostgreSQL offline SQL generation and SQLite migration upgrade/downgrade are exercised locally.

## Document extraction and verification

Extraction is separate from the optimizer under `backend/app/services/extraction/`: parser modules return drafts and warnings, `persistence.py` stores drafts and later maps verified values to normalized ORM rows, and `verification.py` validates against the existing domain models. It never invokes optimization.

Uploads are capped at 10 MB. XLSX processing also checks expanded size and worksheet cell counts; PDFs are limited to 300 pages. Text-based PDFs with extractable tables/text, workbooks and UTF-8 CSVs are supported. OCR/image-only PDFs are reported as unsupported. Timetable parsing recognizes common long-form headers and weekday-column grids, carries merged spreadsheet cells for review, and splits newline/semicolon-separated classes. Calendar dates need explicit years; ambiguous numeric dates (for example, `03/04/2027`) remain blank with a warning. Date ranges are retained. Subject/type/date/time values are never filled from assumptions.

The API flow is `POST /api/upload/{timetable|calendar}` → `GET /api/extraction/{id}` → `PATCH /api/extraction/{id}` → `POST /api/extraction/{id}/verify`. Upload requests include a semester id and require a validated bearer token. Verification requires at least one complete row and persists typed sessions/events in a transaction. Timetable changes create immutable numbered versions; an earlier version remains available while only one is current. Event ranges are retained. Extraction drafts are not returned as verified academic data. `/api/semesters` CRUD returns saved verified state; `/api/documents/{id}/download` serves privately after ownership validation.

The optimizer remains stateless and pure; the authenticated planning service constructs its input from verified database rows. The frontend provides trip constraints, ranked windows, missed-session details, a calendar view, comparison, saved recommendations and run history. Provider credentials and production deployment still require configured Supabase Auth, a private bucket, PostgreSQL backups, and deployment secret management.

## Beta readiness and operations

Schedule change UI uses the owner-scoped `schedule_management` service. Its override records support add, cancel, and replace against a session/date pair; replacement session rows are version-bound, excluded from the weekly recurrence list, and incorporated only via the override on optimization. Manual calendar entries preserve explicit ranges. Mutation paths increment `Semester.academic_data_revision`. Each `OptimizationRun` snapshots the input and its revision; summaries compare the captured revision with the current semester revision and expose `is_outdated`. The snapshot remains authoritative for reproducing previous output.

The API adds security headers (including HSTS in production), CORS origin allowlisting, configurable SQLAlchemy pool sizing, `/api/ready`, and route-specific sliding-window buckets. Development uses process-local buckets; production requires a Redis-compatible `REDIS_URL`, and rate-limit operations fail closed with 503 when shared state is unavailable. Redis keys use a SHA-256 hash of the configured trusted client IP header, which must be overwritten by the platform ingress; Render uses its Cloudflare-provided `CF-Connecting-IP`. Never trust a client-supplied `X-Forwarded-For` chain. Rate limiting should also be configured at the platform edge. `/api/ready` checks PostgreSQL and Redis. API startup requires `DATABASE_URL`, `REDIS_URL`, Supabase Auth/storage settings, `HOMEBOUND_FRONTEND_ORIGINS`, and `HOMEBOUND_CLIENT_IP_HEADER` in production. Backend Sentry is enabled only with `SENTRY_DSN`; frontend reporting is enabled with `NEXT_PUBLIC_SENTRY_DSN` through Next's browser instrumentation entry point. Backend Sentry disables default PII and request body capture. Keep DSNs and all service-role credentials in deployment secret stores; frontend Supabase anon configuration is public by design.

Container builds are provided separately for API and web. `render.yaml` defines Render API/PostgreSQL/Key Value infrastructure; `frontend/vercel.json` configures Vercel Next.js builds (set project root to `frontend`). Release automation runs Alembic once as a pre-deploy migration step. `/api/health` is liveness; `/api/ready` checks PostgreSQL and Redis. The repository workflow executes PostgreSQL 16 and Redis service integration tests in CI and has opt-in authenticated browser E2E against an isolated Supabase project. See README for deployment steps and every required environment variable. No hosting provider, custom domain, production/test Supabase tenant, Docker engine or live PostgreSQL instance was available in this environment, so no live service test or deployment is claimed. PostgreSQL migration/CRUD/concurrency tests are gated on `TEST_POSTGRES_URL`; the Redis integration test is gated on `TEST_REDIS_URL`; offline SQL generation does not prove runtime behavior.
