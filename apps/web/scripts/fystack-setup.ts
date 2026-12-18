/**
 * One-off Fystack sandbox setup for the desk's settlement wallet (docs/fystack.md).
 *
 *   pnpm --filter @arrha/web fystack:setup            # report what is set and what is missing
 *   pnpm --filter @arrha/web fystack:setup --create   # also create the settlement wallet
 *
 * Reads ~/.arrha/fystack.env (process env on top). Prints ids and public addresses only, never
 * the API key or secret. Sandbox (Stellar testnet) only.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { FystackClient } from "../src/lib/fystack/client.ts";
import { parseEnvFile } from "../src/lib/fystack/config.ts";

const file = join(homedir(), ".arrha", "fystack.env");
const env: Record<string, string | undefined> = {
  ...(existsSync(file) ? parseEnvFile(readFileSync(file, "utf8")) : {}),
  ...process.env,
};
const get = (k: string) => (env[k]?.trim() ? env[k].trim() : undefined);

const apiKey = get("ARRHA_FYSTACK_API_KEY");
const apiSecret = get("ARRHA_FYSTACK_API_SECRET");
if (!apiKey || !apiSecret) {
  console.error(`Set ARRHA_FYSTACK_API_KEY and ARRHA_FYSTACK_API_SECRET in ${file} first.`);
  process.exit(1);
}
const client = new FystackClient({ apiKey, apiSecret });

let walletId = get("ARRHA_FYSTACK_WALLET_ID");
if (!walletId && process.argv.includes("--create")) {
  const w = await client.createWallet("Arrha settlement (testnet)");
  walletId = w.walletId;
  console.log(`Created wallet: ARRHA_FYSTACK_WALLET_ID=${walletId} (status ${w.status})`);
} else if (!walletId) {
  console.log("No ARRHA_FYSTACK_WALLET_ID: run again with --create to make one.");
}

const assetId = get("ARRHA_FYSTACK_USDC_ASSET_ID");
if (!assetId) {
  const rows = await client.searchAssets("USDC");
  const stellar = rows.filter((r) =>
    /stellar|xlm/i.test(`${r.network?.name ?? ""} ${r.network?.code ?? ""}`),
  );
  console.log("USDC assets on Stellar networks (pick the testnet one):");
  for (const r of stellar.length ? stellar : rows) {
    console.log(
      `  ARRHA_FYSTACK_USDC_ASSET_ID=${r.id}  ${r.symbol ?? ""} ${r.network?.name ?? r.network?.code ?? r.network_id ?? ""} ${r.address ?? ""}`,
    );
  }
}

if (walletId && assetId) {
  const a = await client.depositAddress(walletId, assetId);
  console.log(`Deposit address: ${a.address}${a.memo ? ` (memo ${a.memo})` : ""}`);
}

const workspaceId = get("ARRHA_FYSTACK_WORKSPACE_ID");
if (workspaceId) {
  const key = await client.webhookPublicKey(workspaceId);
  console.log(`Webhook verification key (public): ${key}`);
} else {
  console.log("No ARRHA_FYSTACK_WORKSPACE_ID: copy it from the Fystack sandbox settings.");
}
