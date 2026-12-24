import { Asset, Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { RelayConfigError } from "./errors.ts";

/** Smart Account Kit 0.11.1 account wasm (OZ stellar-accounts 0.8.0). */
export const KIT_ACCOUNT_WASM_HASH =
  "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
/** Testnet WebAuthn (secp256r1) verifier the kit uses for passkey signers. */
export const TESTNET_WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
/** Circle's testnet USDC issuer. */
export const TESTNET_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
/**
 * Testnet `arrha-factory` for USDC (24 Dec 2026, pinning the policy below): deploys kit wallets with the Arrha guard
 * on rule 0 and records them (`is_arrha_account`). Its config pins the kit wasm, the Arrha
 * policy and the USDC SAC.
 */
export const TESTNET_FACTORY_ID = "CAZIOK6IKD7X6CAIHIDUGI5DLCW44ZKKRNIRI2Q3UVRCC7O4M54UPJID";
/**
 * Testnet `arrha-policy` (holds and guard), the one the testnet factory installs (24 Dec 2026,
 * the audit 4 F1 fix). All earlier policies and factories are superseded (docs/testnet.md).
 */
export const TESTNET_POLICY_ID = "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V";
/**
 * `arrha-factory` wasm (17 Dec 2026). The relay trusts the factory's `is_arrha_account` only if
 * the factory contract runs this code: a look-alike factory could vouch for anything.
 */
export const FACTORY_WASM_HASH = "1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8";

/**
 * 0.6 XLM in stroops: the per-transaction fee cap for ordinary calls (capture, spend,
 * release, rule removal, the faucet's transfer), the same as the live server's env. On 22 Dec
 * 2026 a capture offered 2,000,412 stroops and a passkey send 2,811,260, over the 2,500,000
 * cap of the day, which refused every send; a release 9,195.
 */
export const DEFAULT_FEE_CEILING_STROOPS = 6_000_000;
/**
 * 2 XLM: `factory.deploy` (kit wallet + guard + the factory's record) simulates at a steady
 * 6,085,116 stroops on 22 Dec 2026 with the 21 Dec contracts (six runs within 1 stroop; 4.17M on
 * 18 Dec). Once a day the factory tops its instance and code back up to the network's maximum
 * TTL, and the deployment that finds them a day below it also pays a day of rent on the
 * factory's code: 12,056,055 on 22 Dec. 2 XLM covers that with ~65 % margin, so a deployment is
 * not refused on the day's catch-up; `pnpm --filter @arrha/relay ttl:extend` keeps it rare.
 * The live server sets the same value by env.
 */
export const DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS = 20_000_000;
/**
 * 1.5 XLM: hold approval (`add_context_rule` installing the Arrha policy) offered up to
 * 4,270,365 stroops on 17 Dec 2026, 4,662,762 on 18 Dec and 6,449,341 on 22 Dec with the
 * 21 Dec contracts. Testnet resource fees swing (wallet deployment doubled on its TTL
 * catch-up), so the cap leaves room for that. The live server sets the same value by env.
 */
export const DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS = 15_000_000;

/**
 * The highest ceiling an operator may set by env: 5,000 XLM for one call. The defaults above are
 * what protects the sponsor in normal times. On 22 Dec 2026 testnet's contract state passed its
 * 7 GB target and rent rose about 200 times (a wallet at 137 XLM, a charge at 23) and kept
 * climbing; above 429 XLM the relay sends the call in a fee bump (assemble.ts).
 */
export const MAX_FEE_CEILING_STROOPS = 50_000_000_000;
const feeCap = z.number().int().positive().max(MAX_FEE_CEILING_STROOPS);
/** The kit signs auth entries for latest + 720 ledgers (~1 h); allow a little slack, no more. */
export const DEFAULT_MAX_AUTH_LEDGERS = 1_000;
/**
 * Auth entries must stay valid at least this many ledgers (~25 s) past the latest one,
 * so a sponsored call cannot pass simulation and then expire before it lands (fee lost).
 */
export const MIN_AUTH_MARGIN_LEDGERS = 5;
/** Ledgers per day at ~5 s per ledger. */
export const LEDGERS_PER_DAY = 17_280;
/** Longest hold the Arrha policy accepts (31 days), mirrored so the relay refuses earlier. */
export const MAX_HOLD_LEDGERS = 31 * LEDGERS_PER_DAY;

const contractId = z.string().refine((s) => StrKey.isValidContract(s), "must be a C… contract id");
const accountId = z
  .string()
  .refine((s) => StrKey.isValidEd25519PublicKey(s), "must be a G… account id");
const hex32 = z.string().regex(/^[0-9a-f]{64}$/, "must be a 32-byte lowercase hex hash");
const STROOPS = 10_000_000n;
/** A validated 7-decimal string → smallest units. */
function stroops(d: string): bigint {
  const [whole = "0", frac = ""] = d.split(".");
  return BigInt(whole) * STROOPS + BigInt(frac.padEnd(7, "0"));
}
const decimal7 = z.string().regex(/^\d+(\.\d{1,7})?$/, "must be a decimal with at most 7 places");

/** Validated relay and faucet configuration. */
export const RelayConfigSchema = z
  .object({
    rpcUrl: z.url(),
    horizonUrl: z.url(),
    networkPassphrase: z.literal(Networks.TESTNET, { error: "Arrha relay runs on testnet only" }),
    /** Production ArrhaPolicy contract id (hold + guard roles). */
    policyId: contractId,
    /** USDC Stellar Asset Contract id. */
    usdcSacId: contractId,
    usdcIssuer: accountId,
    accountWasmHash: hex32,
    webauthnVerifier: contractId,
    /** The `arrha-factory` that deploys wallets and vouches for them. */
    factoryId: contractId,
    /** The wasm the factory must run. */
    factoryWasmHash: hex32,
    /** Most fee (stroops) the sponsor offers for one transaction, per sponsored action. */
    feeCeilings: z.strictObject({
      createWallet: feeCap,
      addHold: feeCap,
      capture: feeCap,
      execute: feeCap,
      release: feeCap,
      removeRule: feeCap,
      /** The faucet's own SAC transfer. */
      faucetTransfer: feeCap,
    }),
    /**
     * Whether the sponsor pays for calls signed by a contract other than the wallet, such as a
     * `C…` merchant. Off by default: such a signer's `__check_auth` is code we do not know, and
     * it could spend the sponsor's XLM up to the fee ceiling on every call.
     */
    contractSigners: z.boolean().default(false),
    maxAuthLedgers: z.number().int().positive().max(LEDGERS_PER_DAY),
    maxHoldLedgers: z.number().int().positive().max(MAX_HOLD_LEDGERS),
    /**
     * How many reverse proxies we run in front of the relay. 0 (default): proxy headers
     * are ignored and every client shares one IP bucket. N: the client IP is the Nth
     * `X-Forwarded-For` entry from the right (the one our outermost proxy appended).
     */
    trustedProxyHops: z.number().int().min(0).max(10),
    relayLimits: z.object({
      perWalletPerHour: z.number().int().positive(),
      perIpPerHour: z.number().int().positive(),
      /** Sponsored calls per hour, all clients together. */
      globalPerHour: z.number().int().positive(),
      /** Wallet deployments per hour, all clients together (a fresh salt makes a fresh wallet key). */
      walletCreationsPerHour: z.number().int().positive(),
      /**
       * Rejected requests (not an Arrha wallet, failed simulation, …) per client per minute
       * before that client's requests are refused without lookups. Kept apart from the
       * quotas above, so junk never spends what real users are allowed.
       */
      failuresPerMinute: z.number().int().positive(),
      /** Most stroops of fees the sponsor may pay per day (relay and faucet together). */
      feeBudgetStroopsPerDay: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    }),
    faucet: z.object({
      /** Amount per drip, in USDC (7 decimals on chain). */
      amount: decimal7,
      perIpPerDay: z.number().int().positive(),
      totalPerDay: z.number().int().positive(),
      /** Highest DEX price the faucet pays, in XLM per USDC; a dearer quote is refused. */
      maxXlmPerUsdc: decimal7,
      /** Most XLM the faucet may spend on refills per day. */
      xlmBudgetPerDay: decimal7,
      /** How many drips one refill buys. */
      refillDrips: z.number().int().positive(),
      /**
       * A wallet that already had its drip may be topped back up to `amount` while it holds
       * less than this (USDC), so a judge can run the demo again (Android QA, 22 Dec).
       */
      topUpBelow: decimal7.default("200"),
      /** At most one top-up per wallet in this many hours. */
      topUpEveryHours: z.number().int().positive().default(6),
    }),
  })
  .refine(
    (c) =>
      stroops(c.faucet.xlmBudgetPerDay) >=
      (stroops(c.faucet.amount) * stroops(c.faucet.maxXlmPerUsdc)) / STROOPS,
    {
      error: "faucet.xlmBudgetPerDay must cover at least one drip at faucet.maxXlmPerUsdc",
      path: ["faucet", "xlmBudgetPerDay"],
    },
  )
  .refine(
    (c) => c.relayLimits.feeBudgetStroopsPerDay >= Math.max(...Object.values(c.feeCeilings)),
    {
      error: "relayLimits.feeBudgetStroopsPerDay must cover at least one call at every fee ceiling",
      path: ["relayLimits", "feeBudgetStroopsPerDay"],
    },
  );
export type RelayConfig = z.infer<typeof RelayConfigSchema>;

const optionalInt = z
  .string()
  .regex(/^\d+$/, "must be a whole number")
  .transform(Number)
  .optional();
const optionalStr = z.string().min(1).optional();

/** Environment variables the relay reads. Blank values count as unset. */
export const RelayEnvSchema = z.object({
  STELLAR_RPC_URL: optionalStr,
  STELLAR_HORIZON_URL: optionalStr,
  STELLAR_NETWORK_PASSPHRASE: optionalStr,
  ARRHA_POLICY_ID: optionalStr,
  NEXT_PUBLIC_ARRHA_POLICY_ID: optionalStr,
  USDC_SAC_ID: optionalStr,
  NEXT_PUBLIC_USDC_SAC_ID: optionalStr,
  ARRHA_USDC_ISSUER: optionalStr,
  ARRHA_ACCOUNT_WASM_HASH: optionalStr,
  ARRHA_WEBAUTHN_VERIFIER: optionalStr,
  ARRHA_FACTORY_ID: optionalStr,
  ARRHA_FACTORY_WASM_HASH: optionalStr,
  ARRHA_FEE_CEILING_STROOPS: optionalInt,
  ARRHA_FEE_CEILING_CREATE_WALLET_STROOPS: optionalInt,
  ARRHA_FEE_CEILING_ADD_HOLD_STROOPS: optionalInt,
  /** `on` lets the sponsor pay for calls signed by contract (`C…`) merchants; default `off`. */
  ARRHA_RELAY_CONTRACT_SIGNERS: z.enum(["on", "off"]).optional(),
  ARRHA_MAX_AUTH_LEDGERS: optionalInt,
  ARRHA_MAX_HOLD_LEDGERS: optionalInt,
  ARRHA_RELAY_PER_WALLET_PER_HOUR: optionalInt,
  ARRHA_RELAY_PER_IP_PER_HOUR: optionalInt,
  ARRHA_RELAY_GLOBAL_PER_HOUR: optionalInt,
  ARRHA_RELAY_WALLETS_PER_HOUR: optionalInt,
  ARRHA_RELAY_FAILURES_PER_MINUTE: optionalInt,
  ARRHA_SPONSOR_FEE_BUDGET_STROOPS_PER_DAY: optionalInt,
  ARRHA_TRUSTED_PROXY_HOPS: optionalInt,
  ARRHA_FAUCET_AMOUNT: optionalStr,
  ARRHA_FAUCET_PER_IP_PER_DAY: optionalInt,
  ARRHA_FAUCET_TOTAL_PER_DAY: optionalInt,
  ARRHA_FAUCET_MAX_XLM_PER_USDC: optionalStr,
  ARRHA_FAUCET_XLM_BUDGET_PER_DAY: optionalStr,
  ARRHA_FAUCET_REFILL_DRIPS: optionalInt,
  ARRHA_FAUCET_TOPUP_BELOW: optionalStr,
  ARRHA_FAUCET_TOPUP_EVERY_HOURS: optionalInt,
  ARRHA_ALLOWED_ORIGINS: optionalStr,
  /** SQLite file for rate limits, budgets and the wallet record; unset keeps them in memory. */
  ARRHA_RELAY_DB: optionalStr,
  ARRHA_SPONSOR_SECRET: optionalStr,
});
export type RelayEnv = z.infer<typeof RelayEnvSchema>;

/** Raw environment: names to (possibly blank) strings. */
export type EnvRecord = Readonly<Record<string, string | undefined>>;

/**
 * The USDC Stellar Asset Contract id for an issuer.
 *
 * @example
 * ```ts
 * usdcSacFor(TESTNET_USDC_ISSUER); // "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"
 * ```
 */
export function usdcSacFor(issuer: string, passphrase: string = Networks.TESTNET): string {
  return new Asset("USDC", issuer).contractId(passphrase);
}

/**
 * Parse `KEY=VALUE` lines. No interpolation; surrounding quotes are stripped; comments skipped.
 *
 * @example
 * ```ts
 * parseEnvFile('# note\nA=1\nB="two"'); // { A: "1", B: "two" }
 * ```
 */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (line.trimStart().startsWith("#")) continue;
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    const key = m?.[1];
    const value = m?.[2];
    if (key === undefined || value === undefined) continue;
    out[key] = value.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
  return out;
}

/** Where the owner keeps testnet secrets: outside the repo, chmod 600. */
export const SECRETS_FILE = join(homedir(), ".arrha", "testnet.env");

/**
 * Read and validate the environment: `~/.arrha/testnet.env` first, process env on top.
 * Blank values count as unset. Throws {@link RelayConfigError} on malformed values.
 *
 * @example
 * ```ts
 * const env = readEnv(); // { ARRHA_POLICY_ID: "C…", ARRHA_SPONSOR_SECRET: "S…", … }
 * ```
 */
export function readEnv(env: EnvRecord = process.env, file = SECRETS_FILE): RelayEnv {
  // The secrets file is outside the app: keep Next's file tracing from copying the project.
  const fromFile = existsSync(/* turbopackIgnore: true */ file)
    ? parseEnvFile(readFileSync(/* turbopackIgnore: true */ file, "utf8"))
    : {};
  const merged: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...fromFile, ...env })) {
    if (v !== undefined && v !== "") merged[k] = v;
  }
  const parsed = RelayEnvSchema.safeParse(merged);
  if (!parsed.success) throw new RelayConfigError(formatIssues(parsed.error));
  return parsed.data;
}

function formatIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
}

/**
 * Per-action fee ceilings: wallet deployment and hold approval have their own (measured)
 * caps; `ARRHA_FEE_CEILING_STROOPS` sets the cap for every other call.
 *
 * @example
 * ```ts
 * feeCeilings({}).addHold; // 15_000_000
 * feeCeilings({ ARRHA_FEE_CEILING_STROOPS: 1_000_000 }).capture; // 1_000_000
 * ```
 */
export function feeCeilings(env: RelayEnv): RelayConfig["feeCeilings"] {
  const ordinary = env.ARRHA_FEE_CEILING_STROOPS ?? DEFAULT_FEE_CEILING_STROOPS;
  return {
    createWallet:
      env.ARRHA_FEE_CEILING_CREATE_WALLET_STROOPS ?? DEFAULT_CREATE_WALLET_FEE_CEILING_STROOPS,
    addHold: env.ARRHA_FEE_CEILING_ADD_HOLD_STROOPS ?? DEFAULT_ADD_HOLD_FEE_CEILING_STROOPS,
    capture: ordinary,
    execute: ordinary,
    release: ordinary,
    removeRule: ordinary,
    faucetTransfer: ordinary,
  };
}

/**
 * Build the relay configuration from a validated environment. Unset ids default to the
 * deployed testnet contracts. Fail-closed: a non-testnet passphrase or any malformed value
 * throws {@link RelayConfigError}.
 *
 * @example
 * ```ts
 * const config = loadConfig(readEnv());
 * config.feeCeilings.addHold; // 15_000_000 unless ARRHA_FEE_CEILING_ADD_HOLD_STROOPS is set
 * ```
 */
export function loadConfig(env: RelayEnv = readEnv()): RelayConfig {
  const issuer = env.ARRHA_USDC_ISSUER ?? TESTNET_USDC_ISSUER;
  const parsed = RelayConfigSchema.safeParse({
    rpcUrl: env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
    horizonUrl: env.STELLAR_HORIZON_URL ?? "https://horizon-testnet.stellar.org",
    networkPassphrase: env.STELLAR_NETWORK_PASSPHRASE ?? Networks.TESTNET,
    policyId: env.ARRHA_POLICY_ID ?? env.NEXT_PUBLIC_ARRHA_POLICY_ID ?? TESTNET_POLICY_ID,
    usdcSacId: env.USDC_SAC_ID ?? env.NEXT_PUBLIC_USDC_SAC_ID ?? usdcSacFor(issuer),
    usdcIssuer: issuer,
    accountWasmHash: env.ARRHA_ACCOUNT_WASM_HASH ?? KIT_ACCOUNT_WASM_HASH,
    webauthnVerifier: env.ARRHA_WEBAUTHN_VERIFIER ?? TESTNET_WEBAUTHN_VERIFIER,
    factoryId: env.ARRHA_FACTORY_ID ?? TESTNET_FACTORY_ID,
    factoryWasmHash: env.ARRHA_FACTORY_WASM_HASH ?? FACTORY_WASM_HASH,
    feeCeilings: feeCeilings(env),
    contractSigners: env.ARRHA_RELAY_CONTRACT_SIGNERS === "on",
    maxAuthLedgers: env.ARRHA_MAX_AUTH_LEDGERS ?? DEFAULT_MAX_AUTH_LEDGERS,
    maxHoldLedgers: env.ARRHA_MAX_HOLD_LEDGERS ?? MAX_HOLD_LEDGERS,
    trustedProxyHops: env.ARRHA_TRUSTED_PROXY_HOPS ?? 0,
    relayLimits: {
      perWalletPerHour: env.ARRHA_RELAY_PER_WALLET_PER_HOUR ?? 30,
      perIpPerHour: env.ARRHA_RELAY_PER_IP_PER_HOUR ?? 60,
      globalPerHour: env.ARRHA_RELAY_GLOBAL_PER_HOUR ?? 120,
      walletCreationsPerHour: env.ARRHA_RELAY_WALLETS_PER_HOUR ?? 20,
      failuresPerMinute: env.ARRHA_RELAY_FAILURES_PER_MINUTE ?? 30,
      // 50 XLM. At the ceilings (worst case) that is 33 hold approvals, 25 wallet
      // deployments or 83 ordinary calls a day; at 22 Dec's fees (about 0.56 XLM charged per
      // approval and 0.53 per deployment) about 90 approvals or 95 deployments.
      feeBudgetStroopsPerDay: env.ARRHA_SPONSOR_FEE_BUDGET_STROOPS_PER_DAY ?? 500_000_000,
    },
    faucet: {
      // 250 covers the demo deposit of 200 (docs/demo-video.md: 200 held, 140 charged, 60 back).
      amount: env.ARRHA_FAUCET_AMOUNT ?? "250",
      perIpPerDay: env.ARRHA_FAUCET_PER_IP_PER_DAY ?? 5,
      totalPerDay: env.ARRHA_FAUCET_TOTAL_PER_DAY ?? 100,
      // Testnet book quoted ~0.44 XLM per USDC on 17 Dec 2026; 2 leaves room, not a blank cheque.
      maxXlmPerUsdc: env.ARRHA_FAUCET_MAX_XLM_PER_USDC ?? "2",
      // Must buy one drip at the cap: 250 USDC at 2 XLM is 500 XLM, so 1000 allows two.
      xlmBudgetPerDay: env.ARRHA_FAUCET_XLM_BUDGET_PER_DAY ?? "1000",
      refillDrips: env.ARRHA_FAUCET_REFILL_DRIPS ?? 4,
      // A top-up brings a wallet under 200 back to 250 (enough for the demo's $200 hold).
      topUpBelow: env.ARRHA_FAUCET_TOPUP_BELOW ?? "200",
      topUpEveryHours: env.ARRHA_FAUCET_TOPUP_EVERY_HOURS ?? 6,
    },
  });
  if (!parsed.success) throw new RelayConfigError(formatIssues(parsed.error));
  return parsed.data;
}

/**
 * The sponsor keypair from `ARRHA_SPONSOR_SECRET`. The secret is never logged or echoed,
 * not even in the error.
 *
 * @example
 * ```ts
 * const sponsor = loadSponsor(readEnv());
 * sponsor.publicKey(); // "G…"
 * ```
 */
export function loadSponsor(env: RelayEnv = readEnv()): Keypair {
  const secret = env.ARRHA_SPONSOR_SECRET;
  if (secret === undefined || !StrKey.isValidEd25519SecretSeed(secret)) {
    throw new RelayConfigError(
      "ARRHA_SPONSOR_SECRET is missing or invalid (set it in env or ~/.arrha/testnet.env)",
    );
  }
  return Keypair.fromSecret(secret);
}

/**
 * Allowed browser origins from `ARRHA_ALLOWED_ORIGINS` (comma-separated), or undefined for any.
 *
 * @example
 * ```ts
 * allowedOrigins({ ARRHA_ALLOWED_ORIGINS: "https://arrha.app, http://localhost:3100" });
 * // ["https://arrha.app", "http://localhost:3100"]
 * ```
 */
export function allowedOrigins(env: RelayEnv): string[] | undefined {
  const list = env.ARRHA_ALLOWED_ORIGINS?.split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return list && list.length > 0 ? list : undefined;
}
