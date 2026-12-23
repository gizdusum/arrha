/**
 * Arrha is testnet only (CLAUDE.md, docs/mainnet-readiness.md). These fail when a change makes
 * another Stellar network configurable, or writes one into the code, the deploy files or the
 * scripts. Going to mainnet has to be a decision that removes this file, not a setting.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { RelayConfigError, loadConfig, readEnv } from "@arrha/relay";
import { createRpcReader } from "@arrha/sdk";
import { Networks } from "@stellar/stellar-sdk";
import { ChainReader } from "./arrha/chain/reader.ts";
import type { ArrhaConfig } from "./arrha/config.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

/** Every other public network, and near misses of the testnet passphrase. */
const OTHER_PASSPHRASES = [
  Networks.PUBLIC,
  Networks.FUTURENET,
  Networks.STANDALONE,
  Networks.SANDBOX,
  Networks.TESTNET.toLowerCase(),
  `${Networks.TESTNET} `,
  "testnet",
];

let loads = 0;
/** The web app's config as a build with `env` would have it (the module reads env once). */
async function webConfig(env: Record<string, string>): Promise<ArrhaConfig> {
  const before = { ...process.env };
  for (const k of Object.keys(process.env))
    if (k.startsWith("NEXT_PUBLIC_")) Reflect.deleteProperty(process.env, k);
  Object.assign(process.env, env);
  try {
    loads += 1;
    const url = new URL(`./arrha/config.ts?load=${String(loads)}`, import.meta.url).href;
    return ((await import(url)) as { config: ArrhaConfig }).config;
  } finally {
    for (const k of Object.keys(env)) Reflect.deleteProperty(process.env, k);
    Object.assign(process.env, before);
  }
}

describe("testnet only: settings", () => {
  it("the defaults are testnet", async () => {
    const web = await webConfig({});
    assert.equal(web.network, "testnet");
    assert.equal(web.networkPassphrase, Networks.TESTNET);
    assert.equal(loadConfig(readEnv({}, "/nonexistent")).networkPassphrase, Networks.TESTNET);
  });

  it("the fee sponsor starts on no other network", () => {
    for (const p of OTHER_PASSPHRASES) {
      assert.throws(
        () => loadConfig(readEnv({ STELLAR_NETWORK_PASSPHRASE: p }, "/nonexistent")),
        RelayConfigError,
        `the relay accepted "${p}"`,
      );
    }
  });

  it("the SDK's reader refuses the public network", () => {
    const client = { rpcUrl: "https://rpc.invalid", networkPassphrase: Networks.PUBLIC };
    const refused = (e: unknown) => (e as { code?: unknown }).code === "NETWORK_NOT_ALLOWED";
    assert.throws(() => createRpcReader(client), refused);
  });

  it("the web app has no other network name", async () => {
    for (const n of ["mainnet", "public", "pubnet", "futurenet", "standalone", "Testnet", ""]) {
      await assert.rejects(webConfig({ NEXT_PUBLIC_STELLAR_NETWORK: n }), `accepted "${n}"`);
    }
  });

  it("the web app's chain reader, which every hold goes through, takes no other passphrase", async () => {
    const web = await webConfig({});
    for (const networkPassphrase of OTHER_PASSPHRASES) {
      const chain = {
        rpcUrl: web.rpcUrl,
        networkPassphrase,
        policyId: web.policyId ?? "",
        factoryId: web.factoryId,
        token: web.usdcToken ?? "",
        accountWasmHash: web.smartAccountWasmHash,
      };
      assert.throws(
        () => new ChainReader(chain),
        (e: unknown) => (e as { code?: unknown }).code === "NOT_TESTNET",
        `the reader accepted "${networkPassphrase}"`,
      );
    }
  });

  it("the web app's config refuses another passphrase itself", async () => {
    for (const p of [...OTHER_PASSPHRASES, ""]) {
      await assert.rejects(
        webConfig({ NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE: p }),
        /networkPassphrase/,
        `the web app accepted "${p}"`,
      );
    }
  });
});

describe("testnet only: files", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter((f) =>
      /\.(ts|tsx|js|mjs|cjs|sh|yml|yaml|json|env|example|service|timer|toml|rs)$/.test(f),
    )
    // Tests name other networks to prove they are refused.
    .filter((f) => !/(^|\/)(test|tests|e2e)\/|\.(test|spec)\.tsx?$/.test(f));
  const PUBLIC_NAME = /Networks\.(PUBLIC|FUTURENET|STANDALONE|SANDBOX)\b/;
  /** The SDK's own refusal has to name the network it refuses (tested above). */
  const REFUSAL = "packages/sdk/src/network.ts";
  const read = (f: string) => {
    try {
      return readFileSync(root + f, "utf8");
    } catch {
      return ""; // deleted in the working tree, not yet committed
    }
  };

  it("nothing in the code, scripts or deploy files names the public network", () => {
    assert.ok(files.length > 300, `only ${String(files.length)} files looked at`);
    const banned = [
      /Public Global Stellar Network/i,
      PUBLIC_NAME,
      /\/\/horizon\.stellar\.org/,
      /mainnet[\w.-]*\.(stellar\.org|sorobanrpc\.com|gateway\.fm)/i,
      /explorer\/public\b/,
      /--network[ =](mainnet|public|pubnet)\b/,
      /STELLAR_NETWORK\s*[=:]\s*"?(mainnet|public|pubnet)\b/i,
      // Circle's mainnet USDC issuer.
      /GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN/,
    ];
    const found = files.flatMap((f) => {
      const text = read(f);
      return banned
        .filter((b) => b.test(text) && !(f === REFUSAL && b === PUBLIC_NAME))
        .map((b) => `${f}: ${String(b)}`);
    });
    assert.deepEqual(found, []);
  });

  it("every passphrase written in a settings file is testnet's or blank", () => {
    let seen = 0;
    for (const f of files.filter((x) => /\.(env|example)$/.test(x))) {
      for (const [, value] of read(f).matchAll(
        /^\w*NETWORK_PASSPHRASE[ \t]*=[ \t]*"?([^"\n]*)"?/gm,
      )) {
        seen += 1;
        assert.ok(value === "" || value === Networks.TESTNET, `${f}: ${String(value)}`);
      }
    }
    assert.ok(seen >= 4, `only ${String(seen)} found`);
  });
});
