import { defineConfig, devices } from "@playwright/test";

/**
 * Opt-in run against Stellar TESTNET: real passkey wallet (virtual authenticator), the real
 * relay mounted at /api/relay and /api/faucet, the deployed Arrha policy and Circle testnet USDC.
 *
 *   pnpm --filter @arrha/web test:e2e:testnet
 *
 * The relay reads the sponsor key from ~/.arrha/testnet.env (or ARRHA_SPONSOR_SECRET in the
 * environment) on the server. Nothing secret is passed to the browser.
 *
 * All specs together need more test USDC than the faucet gives in a day (5 drips per address, and
 * a cap on the sponsor's XLM). Run them in two parts, naming the files; each part starts a new
 * server. The refusals are FAUCET_LIMIT_IP and FAUCET_XLM_BUDGET in the server's log.
 *
 * With E2E_BASE_URL set (for example http://localhost:3100 while `pnpm demo` runs), the run uses
 * that server as it is instead of starting its own: this checks the app a reader starts.
 */
// The spec skips itself without this; this config is the opt-in.
process.env.E2E_TESTNET = "1";

// Each run keeps its own failure traces: a rerun must not wipe the trace of a rare flake
// (Android QA round 2, 22 Dec: the one "Held $200" miss lost its trace to the rerun). Set once
// in the main process; the workers inherit it.
process.env.ARRHA_TESTNET_RUN ??= new Date().toISOString().replace(/[:.]/g, "-");

const PORT = Number(process.env.E2E_PORT ?? 3102);
const EXTERNAL = process.env.E2E_BASE_URL;
const POLICY =
  process.env.NEXT_PUBLIC_ARRHA_POLICY_ID ??
  "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V";
const USDC =
  process.env.NEXT_PUBLIC_USDC_SAC_ID ?? "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /testnet\.spec\.ts$/,
  // One wallet, one merchant, one ledger at a time.
  workers: 1,
  retries: 0,
  reporter: "list",
  timeout: 8 * 60_000,
  outputDir: `test-results/testnet-${process.env.ARRHA_TESTNET_RUN}`,
  use: {
    baseURL: EXTERNAL ?? `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  ...(EXTERNAL !== undefined
    ? {}
    : {
        webServer: {
          command: `pnpm exec next dev --port ${PORT}`,
          url: `http://localhost:${PORT}`,
          reuseExistingServer: false,
          // Relay refusal details are logged on the server only; show them in the run's output.
          stdout: "pipe",
          stderr: "pipe",
          timeout: 180_000,
          env: {
            E2E_TESTNET: "1",
            NEXT_PUBLIC_ARRHA_BACKEND: "smart-account",
            NEXT_PUBLIC_RELAYER_URL: "/api/relay",
            NEXT_PUBLIC_ARRHA_POLICY_ID: POLICY,
            NEXT_PUBLIC_USDC_SAC_ID: USDC,
            // Separate build output so a running mock dev server is not disturbed.
            NEXT_DIST_DIR: ".next-testnet",
          },
        },
      }),
});
