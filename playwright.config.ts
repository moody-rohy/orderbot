import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * Smoke tests run against `next dev` with a fresh local demo store (no external accounts).
 * Browsers: `npx playwright install chromium` once, or set PW_CHANNEL=chrome to use installed Chrome.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Node instead of `rm -f` so this also works in Windows cmd.
    command: `node -e "require('fs').rmSync('.data/e2e-db.json',{force:true})" && next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/demo`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { LOCAL_DB_PATH: ".data/e2e-db.json", ADMIN_PASSWORD: "e2e-admin-password" },
  },
});
