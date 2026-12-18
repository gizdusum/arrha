/**
 * Fystack sandbox setup check for the desk's settlement wallet (docs/fystack.md). Read only by
 * default, so a key with the Viewer role is enough:
 *
 *   pnpm --filter @arrha/web fystack:setup            # wallets, USDC asset ids, deposit address
 *   pnpm --filter @arrha/web fystack:setup --create   # also create a wallet (needs write access)
 *
 * Reads ~/.arrha/fystack.env (process env on top). Prints ids and public addresses only, never
 * the API key or secret. Sandbox (Stellar testnet) only.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { FystackApiError, FystackClient } from "../src/lib/fystack/client.ts";
import { parseEnvFile } from "../src/lib/fystack/config.ts";

const file = join(homedir(), ".arrha", "fystack.env");
const env: Record<string, string | undefined> = {
  ...(existsSync(file) ? parseEnvFile(readFileSync(file, "utf8")) : {}),
  ...process.env,
};
const get = (k: string) => {
  const v = env[k]?.trim();
  return v === undefined || v === "" ? undefined : v;
};
const why = (e: unknown) =>
  e instanceof FystackApiError
    ? `${e.message}${e.status === 401 || e.status === 403 ? " (check the key, its role and the workspace)" : ""}`
    : e instanceof Error
      ? e.message
      : String(e);

const apiKey = get("ARRHA_FYSTACK_API_KEY");
const apiSecret = get("ARRHA_FYSTACK_API_SECRET");
const workspaceId = get("ARRHA_FYSTACK_WORKSPACE_ID");
if (!apiKey || !apiSecret || !workspaceId) {
  console.error(
    `Set ARRHA_FYSTACK_API_KEY, ARRHA_FYSTACK_API_SECRET and ARRHA_FYSTACK_WORKSPACE_ID in ${file} first.`,
  );
  process.exit(1);
}
const client = new FystackClient({ apiKey, apiSecret });
let walletId = get("ARRHA_FYSTACK_WALLET_ID");
let assetId = get("ARRHA_FYSTACK_USDC_ASSET_ID");

// 1. USDC assets on Stellar networks.
if (!assetId) {
  try {
    const rows = await client.searchAssets("USDC");
    const stellar = rows.filter((r) =>
      /stellar|xlm/i.test(`${r.network?.name ?? ""} ${r.network?.code ?? ""}`),
    );
    console.log(
      stellar.length
        ? "USDC on Stellar networks (use the testnet one as ARRHA_FYSTACK_USDC_ASSET_ID):"
        : "No USDC asset on a Stellar network found; all USDC assets:",
    );
    for (const r of stellar.length ? stellar : rows) {
      console.log(
        `  ${r.id}  ${r.symbol ?? ""}  ${r.network?.name ?? r.network?.code ?? r.network_id ?? ""}  ${r.address ?? ""}`,
      );
    }
    const testnet = stellar.filter((r) =>
      /test/i.test(`${r.network?.name ?? ""} ${r.network?.code ?? ""}`),
    );
    if (testnet.length === 1) assetId = testnet[0]?.id;
  } catch (e) {
    console.log(`Could not list assets: ${why(e)}`);
  }
}

// 2. Wallets, and which of them have a Stellar deposit address for that asset.
if (process.argv.includes("--create") && !walletId) {
  try {
    const w = await client.createWallet("Arrha settlement (testnet)");
    walletId = w.walletId;
    console.log(`Created wallet ${walletId} (status ${w.status})`);
  } catch (e) {
    console.log(`Could not create a wallet (a Viewer key cannot): ${why(e)}`);
  }
}
try {
  const wallets = await client.listWallets(workspaceId);
  console.log(`Wallets in the workspace (${String(wallets.length)}):`);
  for (const w of wallets) {
    let stellar = "";
    if (assetId) {
      try {
        const a = await client.depositAddress(w.id, assetId);
        stellar = /^G[A-Z2-7]{55}$/.test(a.address)
          ? `  Stellar ${a.address}${a.memo ? ` memo ${a.memo}` : ""}`
          : `  (address ${a.address} is not a Stellar account)`;
      } catch (e) {
        stellar = `  (no Stellar deposit address: ${why(e)})`;
      }
    }
    console.log(`  ${w.id}  ${w.name}  ${w.type}${stellar}`);
  }
  if (!walletId) console.log("Set ARRHA_FYSTACK_WALLET_ID to the Stellar wallet's id above.");
} catch (e) {
  console.log(`Could not list wallets: ${why(e)}`);
}

// 3. What the desk calls at run time: both are reads.
if (walletId && assetId) {
  try {
    const a = await client.depositAddress(walletId, assetId);
    console.log(`Run time OK: deposit address ${a.address}${a.memo ? ` (memo ${a.memo})` : ""}`);
  } catch (e) {
    console.log(`Run time FAILS: deposit address: ${why(e)}`);
  }
}
try {
  const key = await client.webhookPublicKey(workspaceId);
  console.log(`Run time OK: webhook verification key (public) ${key}`);
} catch (e) {
  console.log(
    `Run time FAILS: webhook verification key: ${why(e)}. Pin it with ARRHA_FYSTACK_WEBHOOK_PUBLIC_KEY from the dashboard instead.`,
  );
}
