import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());
process.env.NEXT_PUBLIC_API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";

const e2eDatabaseUrl = process.env.DATABASE_URL ?? `sqlite:////private/tmp/homebound-e2e-${randomUUID()}.db`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
    permissions: ["clipboard-read", "clipboard-write"],
  },
  webServer: [
    {
      command: "if [ -x .venv/bin/python ]; then PYTHON=.venv/bin/python; else PYTHON=python; fi; $PYTHON -m alembic upgrade head && $PYTHON -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --env-file .env",
      cwd: "../backend",
      url: "http://127.0.0.1:8000/api/health",
      env: {
        DATABASE_URL: e2eDatabaseUrl,
        REDIS_URL: "",
        HOMEBOUND_FRONTEND_ORIGINS: "http://127.0.0.1:3000,http://localhost:3000",
        HOMEBOUND_ENV: "test",
      },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "npm run dev -- --hostname 127.0.0.1",
      cwd: ".",
      url: "http://127.0.0.1:3000",
      env: {
        NEXT_PUBLIC_API_BASE_URL: "http://127.0.0.1:8000",
      },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
