# Implementation Plan

## Phase 0 — Repository and product foundation

- [x] Inspect repository and record existing structure.
- [x] Define product requirements and architecture.
- [x] Establish independent frontend/backend applications and local commands.

## Phase 1 — Foundation

- [x] Create Next.js App Router frontend foundation and Homebound landing page.
- [x] Create FastAPI app with health check and API documentation.
- [ ] Establish reusable UI primitives and API contract conventions.
- [ ] Add database configuration and migration baseline when domain entities are introduced.
- [ ] Add dashboard shell and upload wizard shell.

## Phase 2 — Optimization engine

- [x] Define typed domain models for sessions, events, overrides, preferences and recommendations.
- [x] Generate recurring occurrences and apply holidays, overrides and semester boundaries.
- [x] Enumerate intervals, enforce exam constraints, score and rank deterministically.
- [x] Add optimizer tests using synthetic fixtures.
- [x] Expose optimizer through a validated API endpoint.
- [ ] Add attendance projection when verified attendance records are modeled.

## Phase 3 — Document processing and verification

- [x] Validate uploads and build CSV/XLSX/PDF extraction adapters.
- [x] Return warnings/source references and preserve ambiguous or missing values for correction.
- [x] Build editable timetable and academic calendar verification experiences.
- [x] Verify corrected data against the optimizer's Pydantic session/event models.
- [x] Add synthetic parser, upload, correction, and verification tests.
- [x] Replace the in-memory extraction store with authenticated persistence.
- [ ] Validate parser behavior against user-provided, verified real-world documents.

## Phase 4 — Persistence and integrated product

- [x] Add normalized SQLAlchemy models, Alembic migrations and ownership-aware APIs.
- [x] Persist extraction drafts, verified timetable versions, academic events and private document metadata.
- [x] Add Supabase Auth registration/login/session handling and owner-scoped semester screens.
- [x] Add local private file storage fallback and private Supabase Storage adapter.
- [x] Add semester CRUD, saved schedule details, document associations and deletion cascade.
- [x] Document database, auth, storage setup and API contracts.
- [x] Persist verified records and versioned recommendations.
- [x] Connect upload and verification flows to saved semesters.
- [x] Persist optimization runs, trip parameters, recommendations and missed-session details with input snapshots.
- [x] Connect saved verified semesters to authenticated optimization.
- [x] Build ranked results, calendar visualization, comparison, saved recommendations and run history.

## Phase 5 — Integrated planning

- [x] Add authentication, private file storage and operational configuration.
- [x] Add authenticated optimization, ownership, readiness, persistence and regression coverage.
- [x] Persist optimization input snapshots, recommendation history, comparisons and saved selections.

## Phase 6 — Beta readiness and deployment

- [x] Add schedule override management and manual academic events; include them in new optimization runs.
- [x] Track academic data revisions and label reproducible historical runs when their source data is old.
- [x] Add PostgreSQL integration coverage for migrations, constraints, transactions, concurrency, persistence and indexes.
- [x] Add PostgreSQL 16 CI service, backend/frontend container builds, health checks and opt-in browser E2E workflow.
- [x] Add security headers, CORS allowlisting, basic process-local rate limits and optional Sentry reporting.
- [ ] Run PostgreSQL integration suite against a configured dedicated PostgreSQL instance; CI must pass on repository push.
- [ ] Run Supabase auth/storage integration and full authenticated Playwright journey against a dedicated non-production project.
- [ ] Complete a keyboard/screen-reader/manual contrast review and remediate findings.
- [ ] Configure production PostgreSQL, Supabase private bucket/policies, backups, deployment secrets, HTTPS/custom domain and monitoring.
- [ ] Deploy to a beta environment and execute restore, incident and end-to-end smoke drills.
- [ ] Review user-provided synthetic/redacted documents for parser coverage; do not claim MIT-specific support before verification.

## Phase 7 — Production validation and beta launch

- [x] Replace production process-local rate limiting with shared Redis-compatible atomic sliding windows; fail closed and report readiness failures.
- [x] Require production PostgreSQL, Redis, Supabase Auth/private storage and exact CORS allowlist configuration at startup.
- [x] Provide Render Blueprint for API, managed PostgreSQL and private Key Value, plus Vercel Next.js project configuration.
- [x] Expand Playwright journey to test schedule cancellation, replacement, event changes, stale results and unchanged historical snapshots.
- [x] Add Redis integration test configuration and automated npm/pip advisory checks to CI.
- [ ] Run Docker Compose PostgreSQL migrations and all database integration tests against a live dedicated service.
- [ ] Run Supabase signup/login/logout, token expiry, ownership and private storage tests against a dedicated project.
- [ ] Execute the complete browser E2E and Axe accessibility journey with configured Supabase credentials and browser binaries.
- [ ] Complete manual keyboard/focus/contrast/screen-reader review and remediation.
- [ ] Provision Render/Vercel/Supabase production-like resources, complete backups and restore drill, and deploy beta after explicit launch configuration.
