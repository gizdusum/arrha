import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3101);
/** A second server with Fystack settlement on, in mock mode (docs/fystack.md). */
const FYSTACK_PORT = Number(process.env.E2E_FYSTACK_PORT ?? 3102);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // Dates print in the reader's zone; pin it so no spec depends on the machine's.
    timezoneId: "Europe/Istanbul",
  },
  // WebAuthn virtual authenticators are a CDP feature: Chromium only.
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      // The testnet run has its own config (playwright.testnet.config.ts).
      testIgnore: [/testnet\.spec\.ts$/, /fystack\.spec\.ts$/],
    },
    {
      name: "fystack-mock",
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${FYSTACK_PORT}` },
      testMatch: /fystack\.spec\.ts$/,
    },
  ],
  webServer: [
    {
      // Fystack off: the app as everyone runs it.
      command: `pnpm exec next dev --port ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { NEXT_PUBLIC_ARRHA_BACKEND: "mock", ARRHA_FYSTACK_MODE: "off" },
    },
    {
      command: `pnpm exec next dev --port ${FYSTACK_PORT}`,
      url: `http://localhost:${FYSTACK_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        NEXT_PUBLIC_ARRHA_BACKEND: "mock",
        NEXT_PUBLIC_ARRHA_FYSTACK: "on",
        ARRHA_FYSTACK_MODE: "mock",
        NEXT_DIST_DIR: ".next-fystack",
      },
    },
  ],
});
