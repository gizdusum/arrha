import { createHash } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

export const PORT = Number(process.env.E2E_PORT ?? 3101);
/** A second server with Fystack settlement on, in mock mode (docs/fystack.md). */
export const FYSTACK_PORT = Number(process.env.E2E_FYSTACK_PORT ?? 3102);
/** A second server with the beta gate on, for e2e/beta-gate.spec.ts only. */
export const BETA_PORT = Number(process.env.E2E_BETA_PORT ?? 3103);

/**
 * Reuse a server already on these ports only when asked (E2E_REUSE=1). Other checkouts of this
 * repo use the same ports, and their servers run with other settings, so a silent reuse tested
 * the wrong app. Busy ports now fail the run at start instead.
 */
const REUSE = process.env.E2E_REUSE === "1" && !process.env.CI;

/** Test-only values: this code and secret open nothing but the local e2e server. */
export const BETA_TEST_CODE = "ARRHA-E2ETST";
const BETA_TEST_SECRET = "e2e-only-beta-secret-not-used-anywhere-else";

export default defineConfig({
  testDir: "./e2e",
  // Compiles every route on every server once, before the first test (see the file).
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${String(PORT)}`,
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
      testIgnore: [/testnet\.spec\.ts$/, /fystack\.spec\.ts$/, /beta-gate\.spec\.ts$/],
    },
    {
      name: "fystack-mock",
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${String(FYSTACK_PORT)}` },
      testMatch: /fystack\.spec\.ts$/,
    },
    {
      name: "chromium-beta-gate",
      testMatch: /beta-gate\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${String(BETA_PORT)}` },
    },
  ],
  webServer: [
    {
      // Fystack off: the app as everyone runs it.
      command: `pnpm exec next dev --port ${String(PORT)}`,
      url: `http://localhost:${String(PORT)}`,
      reuseExistingServer: REUSE,
      timeout: 120_000,
      env: { NEXT_PUBLIC_ARRHA_BACKEND: "mock", ARRHA_FYSTACK_MODE: "off" },
    },
    {
      command: `pnpm exec next dev --port ${String(FYSTACK_PORT)}`,
      url: `http://localhost:${String(FYSTACK_PORT)}`,
      reuseExistingServer: REUSE,
      timeout: 120_000,
      env: {
        NEXT_PUBLIC_ARRHA_BACKEND: "mock",
        NEXT_PUBLIC_ARRHA_FYSTACK: "on",
        ARRHA_FYSTACK_MODE: "mock",
        NEXT_DIST_DIR: ".next-fystack",
        ARRHA_TRUSTED_PROXY_HOPS: "1",
      },
    },
    {
      // Its own build folder, so it can run next to the ungated server.
      command: `pnpm exec next dev --port ${String(BETA_PORT)}`,
      url: `http://localhost:${String(BETA_PORT)}`,
      reuseExistingServer: REUSE,
      timeout: 120_000,
      env: {
        NEXT_PUBLIC_ARRHA_BACKEND: "mock",
        ARRHA_FYSTACK_MODE: "off",
        NEXT_DIST_DIR: ".next-beta",
        ARRHA_BETA_GATE: "on",
        ARRHA_BETA_CODES: createHash("sha256").update(BETA_TEST_CODE).digest("hex"),
        ARRHA_BETA_SECRET: BETA_TEST_SECRET,
        // One hop, as behind nginx: each test sends its own address (e2e/helpers/client.ts).
        ARRHA_TRUSTED_PROXY_HOPS: "1",
        ARRHA_ALLOWED_ORIGINS: `http://localhost:${String(BETA_PORT)}`,
      },
    },
  ],
});
