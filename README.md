# Homebound

**Go home. Miss less.** Homebound helps students compare travel windows against their verified academic schedule.

The repository is split into independently runnable apps:

- `frontend/` — Next.js App Router, TypeScript and Tailwind CSS.
- `backend/` — FastAPI service.
- `docs/` — product requirements, architecture and implementation plan.

## Run locally

### Backend

```sh
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -e '.[dev]'
uvicorn app.main:app --reload
```

API docs: <http://127.0.0.1:8000/docs>; health: <http://127.0.0.1:8000/api/health>.

### Frontend

```sh
cd frontend
npm install
npm run dev
```

Set `NEXT_PUBLIC_API_BASE_URL` when the frontend needs a non-default API address. The landing page itself works without the API.

Configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `frontend/.env.local`, and configure the backend values below. Supabase Auth handles account registration and login; the API validates every bearer access token with Supabase before accessing user data.

### Database and private storage

PostgreSQL is the production database. Configure `DATABASE_URL` using a PostgreSQL connection string, then run migrations with `cd backend && .venv/bin/alembic upgrade head`. Local development falls back to `backend/homebound.db` (SQLite) when `DATABASE_URL` is omitted. Uploaded documents use a private Supabase Storage bucket when `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET` are set. For local development, uploads are stored under `backend/.private_uploads` with restricted file permissions.

Backend environment values: `DATABASE_URL`, `HOMEBOUND_ENV`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, and optionally `HOMEBOUND_PRIVATE_UPLOAD_DIR`. Never expose the service role key to the frontend. Frontend environment values are `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## Scheduling API

`POST /api/optimize` takes a semester, schedule sessions and events, trip preferences, optional date overrides and optional session-type weights. A session uses exactly one of `day` (weekly recurrence) or `date` (specific occurrence); use `week_offset: 0` or `1` for alternating weeks, or `weeks` for selected semester-relative week indexes. Override actions are `cancel`, `replace` and `add`. Trip duration is 2–21 inclusive calendar days; both departure and return dates are part of the trip. The requested interval must fit inside semester dates.

Example request (synthetic data only):

```json
{
  "semester": {
    "id": "demo",
    "name": "Example semester",
    "start_date": "2025-01-06",
    "end_date": "2025-01-19",
    "sessions": [
      {"id": "s1", "subject": "Example course", "session_type": "lecture", "day": "monday", "start_time": "09:00", "end_time": "10:00"}
    ],
    "events": []
  },
  "preferences": {
    "duration_days": 2,
    "earliest_departure": "2025-01-06",
    "latest_return": "2025-01-19",
    "excluded_dates": [],
    "block_on_exams": true
  }
}
```

Read the OpenAPI schema at <http://127.0.0.1:8000/docs>. Details of the score, tie-breaking, inclusive dates, holiday behavior and current limitations are in [the architecture doc](docs/ARCHITECTURE.md).

## Upload and verification

Register or sign in, create a semester, then upload a timetable or calendar from its details page. The review screen lets you edit fields, add or remove entries, save corrections and explicitly confirm them. Draft extraction records remain unverified until confirmation; confirmed timetable data is stored as a numbered version and calendar entries are saved with date ranges.

Uploads are limited to 10 MB. Text-based PDF tables/text, XLSX and UTF-8 CSV are supported. Scanned PDFs need OCR and currently produce an explicit warning. Calendar numeric dates that could mean either day/month or month/day remain unresolved until corrected. See [the architecture guide](docs/ARCHITECTURE.md) for extraction behavior, endpoints and limitations.

## Persistence and API

The API supports `POST/GET/PATCH/DELETE /api/semesters`, `POST /api/upload/timetable`, `POST /api/upload/calendar`, `GET/PATCH /api/extraction/{id}`, `POST /api/extraction/{id}/verify`, and private document retrieval at `GET /api/documents/{id}/download`. Authenticated planning uses `POST /api/semesters/{id}/optimize`; history is available at `GET /api/semesters/{id}/optimization-runs` and `GET /api/optimization-runs/{id}`. Save a result with `PATCH /api/recommendations/{id}` and `{"is_saved": true}`. Semester and planning endpoints require a Supabase bearer token and enforce ownership. Extraction uploads require a `semester_id` form field. `/api/optimize` remains a stateless endpoint for synthetic and internal use.

Apply schema upgrades with `cd backend && .venv/bin/alembic upgrade head`. PostgreSQL migrations can be exercised against a disposable configured database by setting `TEST_POSTGRES_URL`; the integration test creates and drops an isolated schema. Live Supabase tests are opt-in using `TEST_SUPABASE_VALID_TOKEN`, `TEST_SUPABASE_EXPIRED_TOKEN`, and a dedicated private bucket. Without those environment variables, those provider integration tests are skipped.

## Phase 6: beta operations and schedule changes

Semester pages include schedule override management. Students can add a one-time session, cancel a scheduled occurrence, replace its time/room/type (including labs), and add date-range academic events. `GET/PUT /api/semesters/{id}/schedule-overrides` manages overrides and `POST /api/semesters/{id}/academic-events` adds manually reviewed events. These changes are owner-scoped and are loaded by later optimization runs. Every verified academic change advances a semester data revision; old optimization runs retain their immutable input snapshot and are labeled as using earlier data.

### PostgreSQL validation

CI runs backend tests with PostgreSQL 16. For local isolated testing, start the disposable database with `docker compose -f docker-compose.postgres-test.yml up -d`, then run:

```sh
cd backend
TEST_POSTGRES_URL='postgresql+psycopg://homebound_test:homebound_test@127.0.0.1:55432/homebound_test' \
TEST_REDIS_URL='redis://127.0.0.1:56379/0' .venv/bin/pytest -q
```

The optional PostgreSQL tests create random schemas and drop them afterward. They exercise upgrade → downgrade → upgrade, CRUD, foreign keys, transaction rollback, owner scoping, concurrent optimization writes, reconnect persistence and index selection. The Redis test verifies a shared rate-limit decision across two limiter instances. Do not point test URLs at production services. `TEST_SUPABASE_*` integration settings and browser credentials must belong to a dedicated non-production Supabase project with a private test bucket and disposable accounts.

### Deployment

`backend/Dockerfile` and `frontend/Dockerfile` build separate non-root containers. Production uses managed PostgreSQL, Redis-compatible private Key Value, and a Supabase project with Auth and a **private** Storage bucket. Configure backend and frontend environment values in provider secret/environment settings. Apply Alembic once as a release migration job before traffic. `/api/health` probes process liveness; `/api/ready` checks PostgreSQL and Redis. Configure database backups, restore drills, TLS, alerting and ingress limits. CI runs backend, PostgreSQL/Redis integration, npm/pip advisory checks, frontend unit, type and build checks; opt-in Playwright requires dedicated Supabase credentials. Provider native Git deployments run after configuration and are not enabled from this repository.

Development uses a process-local limiter. Production requires Redis-compatible shared state; requests fail closed if the limiter is unavailable. Also configure edge limits for public traffic. Sentry is opt-in and backend request bodies/default PII are disabled; review retention and access settings before enabling it. Custom CSP sources may be needed for another Sentry ingestion domain.

## Phase 7: production validation and beta deployment

Production mode now requires PostgreSQL, shared Redis-compatible rate limiting, Supabase Auth and private Storage configuration, and an explicit frontend origin allowlist. Redis/Valkey request limits use an atomic shared sliding window. `/api/ready` checks PostgreSQL and the shared limiter; API startup fails when required production configuration is absent. Render configuration is provided in [`render.yaml`](render.yaml); it provisions an API service, private Key Value, and PostgreSQL in Singapore, with Alembic run once during pre-deploy. `frontend/vercel.json` configures the Next.js project; in Vercel set **Root Directory** to `frontend` and leave framework detection/build output at Next.js defaults. Vercel monorepo deployment requires choosing the app root in project settings ([Vercel guide](https://vercel.com/docs/monorepos)); Render's Blueprint creates and wires the managed services ([Blueprint reference](https://render.com/docs/blueprint-spec)).

The Render plan values in the Blueprint provision paid resources. Review current provider pricing and adjust the plan IDs before creating or syncing the Blueprint.

### Required deployment configuration

Set these values in Render, Vercel, Supabase and GitHub, never in committed `.env` files:

| Service | Required values | Notes |
|---|---|---|
| Render API | `DATABASE_URL`, `REDIS_URL`, `HOMEBOUND_ENV=production`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `HOMEBOUND_FRONTEND_ORIGINS`, `HOMEBOUND_CLIENT_IP_HEADER=cf-connecting-ip` | The Blueprint wires PostgreSQL, Key Value and Render's trusted client IP header. Supply Supabase values after provisioning. `HOMEBOUND_FRONTEND_ORIGINS` is a comma-separated exact Vercel origin list. Never share the service-role key with the frontend. For other hosts, configure only a header the trusted ingress overwrites with the client IP. |
| Render API optional | `SENTRY_DSN`, `SENTRY_TRACES_SAMPLE_RATE`, `DATABASE_POOL_SIZE`, `DATABASE_MAX_OVERFLOW`, `DATABASE_POOL_TIMEOUT`, `REDIS_MAX_CONNECTIONS`, `HOMEBOUND_RATE_LIMIT`, `HOMEBOUND_UPLOAD_RATE_LIMIT`, `HOMEBOUND_OPTIMIZE_RATE_LIMIT` | Pool and rate defaults are in `backend/.env.example`. Keep pool totals below the database connection limit. |
| Vercel frontend | `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Set for Production, Preview and Development as appropriate; values are embedded at build time. |
| Vercel optional | `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_HOMEBOUND_ENV=production` | A browser DSN is public by design. Never put a Sentry auth token or Supabase service-role key in a `NEXT_PUBLIC_*` variable. |
| Supabase | Auth project URL and anon key; service-role key; private Storage bucket name | Set Auth Site URL and allowed redirect URLs to the Vercel domain. Create the bucket with public access disabled. Keep the service role key in Render only. Use a dedicated project for E2E. |
| GitHub backend provider checks | Optional secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TEST_SUPABASE_VALID_TOKEN`, `TEST_SUPABASE_EXPIRED_TOKEN`; variable `SUPABASE_TEST_BUCKET` | These enable the opt-in live auth/storage pytest cases. Use a dedicated non-production tenant and private test bucket; rotate a live token before it expires. |
| GitHub Actions E2E | Repository variable `HOMEBOUND_E2E_ENABLED=true`; secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PLAYWRIGHT_TEST_EMAIL`, `PLAYWRIGHT_TEST_PASSWORD`; variable `SUPABASE_TEST_BUCKET` | Use a dedicated Supabase test tenant with email confirmation disabled for test signups, and only synthetic academic fixtures. The workflow provisions disposable PostgreSQL and Redis. |

### Deployment steps

1. Create a dedicated Supabase project. Configure Auth URLs and a non-public Storage bucket. Do not use real student documents during integration checks.
2. Connect this repository to Render and create the Blueprint from `render.yaml`. Provide the Supabase values and a temporary API CORS origin; set the final Vercel origin after creating the Vercel project. Render's Blueprint uses the API pre-deploy command for database migration.
3. Connect the repository to Vercel as a separate project with Root Directory `frontend`. Set the API URL to the Render service URL and the Supabase public URL/anon key; deploy a preview first.
4. Add the final Vercel origin to Render's `HOMEBOUND_FRONTEND_ORIGINS`, and the Vercel production/preview redirect URLs to Supabase Auth. Verify the Render `/api/ready` health check is green.
5. Enable GitHub E2E only after adding the dedicated test project credentials and private test bucket. Review the successful CI run before promoting the Vercel deployment. Configure domain aliases and TLS in Vercel/Render dashboards; both providers manage HTTPS certificates.
6. Configure database backup retention and complete a restore drill in the managed database console. Add provider alerts and Sentry DSNs; validate a synthetic error before beta traffic. Configure a platform/edge shared rate limit in addition to Redis if public traffic needs a second boundary.
7. Use only opt-in beta testers and their own schedules after smoke tests, ownership tests, keyboard review and a data-retention/privacy review pass.

The Render Blueprint and Vercel file are deployment configuration, not evidence that a beta is deployed. No deployment credentials, Supabase test tenant, PostgreSQL server, Docker engine or public deployment target were present in this environment. The PostgreSQL Compose command could not start because Docker is not installed; live PostgreSQL/Supabase tests and browser E2E were not run. Earlier browser execution also confirmed this restricted environment blocks binding the API to localhost. `npm audit` cannot reach the npm advisory endpoint here, and `pip-audit` requires an available advisory service; CI now runs both checks in a network-enabled runner. The automated Playwright journey was extended to cover cancellation, replacement, extra events, outdated markers and immutable snapshots, but has not been executed against a browser+Supabase environment.

To run the browser journey locally, install the backend dev requirements and Chromium, configure the dedicated Supabase test URL/anon key and Playwright email/password from the table above, then run `cd frontend && npx playwright install chromium && npm run test:e2e`. The runner creates a unique temporary SQLite database if `DATABASE_URL` is not supplied; in CI it uses its disposable PostgreSQL service. Playwright starts the backend and Next.js automatically.

The UI now has a visible keyboard focus outline and darker subdued text/placeholder colors. axe-core scans are part of the Playwright journey on dashboard and recommendations. Those scans could not be executed here; manually verify keyboard order, contrast in all status/background combinations, zoom/reflow and screen-reader announcements before beta. In particular, no claim is made that an automated scan or human screen-reader review passed in this environment.

## Current limitations

Local SQLite and private filesystem storage are development fallbacks; production requires PostgreSQL, shared Redis-compatible rate limiting, Supabase Auth, and a private Supabase Storage bucket configured outside this repository. OCR is not supported, and parser layout support is deterministic rather than universal. No real institution calendar or timetable data is included. See [the architecture doc](docs/ARCHITECTURE.md) and [implementation plan](docs/IMPLEMENTATION_PLAN.md).
