import { defineConfig, devices } from "@playwright/test";

// Runs against the static export (pnpm build first) with the real backend behind /api,
// the same shape as production.
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 2,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3100",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "uv run --directory ../backend uvicorn app.main:app --port 8100",
      url: "http://localhost:8100/api/v1/health",
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: "node e2e/serve.mjs",
      url: "http://localhost:3100",
      reuseExistingServer: true,
    },
  ],
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
