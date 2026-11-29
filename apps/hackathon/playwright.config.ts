import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${port}`;

/**
 * One short browser smoke of the critical path, run against a production build (`npm run build` first)
 * and a migrated, seeded database with DEMO_MODE=true. The wider permission and concurrency matrix is
 * covered faster by the PostgreSQL integration tests.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next start --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/api/health?live=1`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
