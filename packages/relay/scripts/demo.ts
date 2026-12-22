// Start the Arrha app from a clean clone (`pnpm demo`, after `pnpm install`).
//
// Default: Stellar testnet. The app uses the deployed arrha-policy and arrha-factory and Circle
// testnet USDC; every public value is a code default (apps/web/src/lib/arrha/config.ts,
// packages/relay/src/config.ts). Before starting it:
//   1. checks that the testnet RPC answers, and stops with a pointer to the offline demo if not;
//   2. makes sure a testnet fee sponsor key exists: on first run `sponsor:init` creates one, funds
//      it with friendbot and writes it to ~/.arrha/testnet.env (mode 600, outside the repo);
//      later runs reuse it, and fund it again if a testnet reset removed the account.
//   3. raises the relay's fee limits for this demo's own process (demo-env.ts), so testnet's rent
//      spike of 22 Dec 2026 does not refuse the first wallet.
// The secret is never printed or used here: this script only checks that it is set.
//
// --offline (`pnpm demo:offline`): the mock backend, with no network, no key and nothing on chain.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnvFile } from "../src/config.ts";
import { demoFeeEnv } from "./demo-env.ts";

const offline = process.argv.includes("--offline");
const RPC = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const HORIZON = process.env.STELLAR_HORIZON_URL ?? "https://horizon-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const SECRETS_FILE = join(homedir(), ".arrha", "testnet.env");
/** Below this the sponsor may not cover one full demo at the fees of 22 Dec 2026. */
const LOW_SPONSOR_XLM = 1_000;
const shell = process.platform === "win32";

function fail(message: string): never {
  console.error(`\n[arrha demo] ${message}`);
  console.error(
    "[arrha demo] To try Arrha without internet or testnet, run the offline demo: pnpm demo:offline\n",
  );
  process.exit(1);
}

async function get(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
}

async function checkTestnet(): Promise<void> {
  let status: string | undefined;
  try {
    const res = await get(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
    });
    const body = (await res.json()) as { result?: { status?: string } };
    status = body.result?.status;
  } catch (e) {
    fail(`Stellar testnet RPC ${RPC} is unreachable (${(e as Error).message}).`);
  }
  if (status !== "healthy") fail(`Stellar testnet RPC ${RPC} is not healthy (status ${status}).`);
  console.log(`[arrha demo] Stellar testnet RPC ${RPC}: healthy`);
}

/** Lines `NAME=value` of ~/.arrha/testnet.env; only the public key's value is ever used. */
function secretsFile(): string {
  return existsSync(SECRETS_FILE) ? readFileSync(SECRETS_FILE, "utf8") : "";
}

async function ensureSponsor(): Promise<void> {
  const hasSecret = () =>
    !!process.env.ARRHA_SPONSOR_SECRET || /^ARRHA_SPONSOR_SECRET=S/m.test(secretsFile());
  if (!hasSecret()) {
    console.log("[arrha demo] No testnet fee sponsor yet: creating one with friendbot.");
    const r = spawnSync("pnpm", ["--filter", "@arrha/relay", "sponsor:init"], {
      stdio: "inherit",
      shell,
    });
    if (r.status !== 0 || !hasSecret()) {
      fail("Could not create the testnet fee sponsor (friendbot unreachable or refused).");
    }
    return;
  }
  // A key from the environment has no public key here to check; the relay reports problems.
  const pub = /^ARRHA_SPONSOR_PUBLIC=(G[A-Z2-7]{55})$/m.exec(secretsFile())?.[1];
  if (process.env.ARRHA_SPONSOR_SECRET || pub === undefined) {
    console.log("[arrha demo] Using the existing testnet fee sponsor.");
    return;
  }
  let res: Response;
  try {
    res = await get(`${HORIZON}/accounts/${pub}`);
  } catch (e) {
    fail(`Stellar testnet Horizon ${HORIZON} is unreachable (${(e as Error).message}).`);
  }
  if (res.status === 404) {
    // Testnet is reset from time to time; the key stays valid, the account must be funded again.
    console.log(
      `[arrha demo] Sponsor ${pub} is not on testnet (reset?): funding it with friendbot.`,
    );
    let fund: Response;
    try {
      fund = await get(`${FRIENDBOT}?addr=${pub}`);
    } catch (e) {
      fail(`Friendbot is unreachable (${(e as Error).message}).`);
    }
    if (!fund.ok) fail(`Friendbot refused to fund the sponsor (HTTP ${fund.status}).`);
  } else if (!res.ok) {
    fail(`Stellar testnet Horizon answered HTTP ${res.status} for the sponsor account.`);
  } else {
    const { balances } = (await res.json()) as {
      balances: { asset_type: string; balance: string }[];
    };
    const xlm = Number(balances.find((b) => b.asset_type === "native")?.balance ?? "0");
    if (xlm < LOW_SPONSOR_XLM) {
      console.warn(
        `[arrha demo] The sponsor holds ${String(Math.floor(xlm))} test XLM and one full demo can cost about 450. ` +
          `If a step is refused, remove the ARRHA_SPONSOR_ lines from ${SECRETS_FILE} and start again: a new sponsor is created.`,
      );
    }
  }
  console.log(`[arrha demo] Using testnet fee sponsor ${pub} from ${SECRETS_FILE}.`);
}

if (offline) {
  console.log("[arrha demo] Offline demo: mock backend, nothing on chain.");
} else {
  await checkTestnet();
  await ensureSponsor();
  console.log("[arrha demo] Starting the app on Stellar testnet.");
}
console.log(
  "[arrha demo] Open http://localhost:3100 (use localhost: passkeys need a host name).\n",
);

const env = {
  ...process.env,
  ...(offline
    ? { NEXT_PUBLIC_ARRHA_BACKEND: "mock" }
    : demoFeeEnv({ ...parseEnvFile(secretsFile()), ...process.env })),
};
const child = spawn("pnpm", ["--filter", "@arrha/web", "dev"], { stdio: "inherit", env, shell });
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => child.kill(sig));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
