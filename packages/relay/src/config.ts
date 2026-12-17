import { Asset, Keypair, Networks, StrKey, hash } from "@stellar/stellar-sdk";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

/** Smart Account Kit 0.11.1 account wasm (OZ stellar-accounts 0.8.0). */
export const KIT_ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
/** Testnet WebAuthn (secp256r1) verifier used by the kit for passkey signers. */
export const TESTNET_WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
/** Circle's testnet USDC issuer. */
export const TESTNET_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
/** Kit's shared, sign-only default deployer: Keypair.fromRawEd25519Seed(hash("openzeppelin-smart-account-kit")). */
export const KIT_SHARED_DEPLOYER = Keypair.fromRawEd25519Seed(
  hash(Buffer.from("openzeppelin-smart-account-kit")),
).publicKey();

/** 0.1 XLM in stroops. */
export const DEFAULT_FEE_CEILING_STROOPS = 1_000_000;
/** Ledgers an auth entry may stay valid; the kit signs for latest + 720 (~1 h). */
export const DEFAULT_MAX_AUTH_LEDGERS = 1_000;
/** Longest hold the policy accepts: 31 days of ledgers. */
export const MAX_HOLD_LEDGERS = 31 * 17_280;

const contractId = z.string().refine((s) => StrKey.isValidContract(s), "must be a C… contract id");
const accountId = z.string().refine((s) => StrKey.isValidEd25519PublicKey(s), "must be a G… account id");
const hex32 = z.string().regex(/^[0-9a-f]{64}$/, "must be a 32-byte lowercase hex hash");

export const RelayConfigSchema = z.object({
  rpcUrl: z.string().url(),
  horizonUrl: z.string().url(),
  networkPassphrase: z.literal(Networks.TESTNET, { message: "Arrha relay runs on testnet only" }),
  /** Production ArrhaPolicy contract id (hold + guard roles). */
  policyId: contractId,
  /** USDC Stellar Asset Contract id. */
  usdcSacId: contractId,
  usdcIssuer: accountId,
  accountWasmHash: hex32,
  webauthnVerifier: contractId,
  /** Deployer address allowed in wallet creation (the kit's shared deployer). */
  deployer: accountId,
  feeCeilingStroops: z.number().int().positive().max(100_000_000),
  maxAuthLedgers: z.number().int().positive().max(17_280),
  maxHoldLedgers: z.number().int().positive().max(MAX_HOLD_LEDGERS),
  /** Rate limits for the fee sponsor. */
  relayLimits: z.object({
    perWalletPerHour: z.number().int().positive(),
    perIpPerHour: z.number().int().positive(),
  }),
  faucet: z.object({
    /** Amount per drip, in USDC units (7 decimals on chain). */
    amount: z.string().regex(/^\d+(\.\d{1,7})?$/),
    perIpPerDay: z.number().int().positive(),
    totalPerDay: z.number().int().positive(),
    /** Max XLM the sponsor may spend per refill path payment. */
    maxXlmPerRefill: z.string().regex(/^\d+(\.\d{1,7})?$/),
    /** How many drips one refill buys. */
    refillDrips: z.number().int().positive(),
  }),
});
export type RelayConfig = z.infer<typeof RelayConfigSchema>;

export function usdcSacFor(issuer: string, passphrase: string = Networks.TESTNET): string {
  return new Asset("USDC", issuer).contractId(passphrase);
}

type Env = Record<string, string | undefined>;

/** Parse KEY=VALUE lines (no interpolation, quotes stripped). */
export function parseEnvFile(text: string): Env {
  const out: Env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith("#")) continue;
    out[m[1]!] = m[2]!.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
  return out;
}

export const SECRETS_FILE = join(homedir(), ".arrha", "testnet.env");

/** Process env wins over ~/.arrha/testnet.env. */
export function readEnv(env: Env = process.env, file = SECRETS_FILE): Env {
  const fromFile = existsSync(file) ? parseEnvFile(readFileSync(file, "utf8")) : {};
  return { ...fromFile, ...env };
}

const num = (v: string | undefined, d: number) => (v === undefined || v === "" ? d : Number(v));

/**
 * Build the config from env. Throws (fail-closed) if the policy id or anything
 * else is missing or malformed.
 */
export function loadConfig(env: Env = readEnv()): RelayConfig {
  const issuer = env.ARRHA_USDC_ISSUER || TESTNET_USDC_ISSUER;
  return RelayConfigSchema.parse({
    rpcUrl: env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org",
    horizonUrl: env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org",
    networkPassphrase: env.STELLAR_NETWORK_PASSPHRASE || Networks.TESTNET,
    policyId: env.ARRHA_POLICY_ID ?? env.NEXT_PUBLIC_ARRHA_POLICY_ID,
    usdcSacId: env.USDC_SAC_ID || env.NEXT_PUBLIC_USDC_SAC_ID || usdcSacFor(issuer),
    usdcIssuer: issuer,
    accountWasmHash: env.ARRHA_ACCOUNT_WASM_HASH || KIT_ACCOUNT_WASM_HASH,
    webauthnVerifier: env.ARRHA_WEBAUTHN_VERIFIER || TESTNET_WEBAUTHN_VERIFIER,
    deployer: env.ARRHA_DEPLOYER || KIT_SHARED_DEPLOYER,
    feeCeilingStroops: num(env.ARRHA_FEE_CEILING_STROOPS, DEFAULT_FEE_CEILING_STROOPS),
    maxAuthLedgers: num(env.ARRHA_MAX_AUTH_LEDGERS, DEFAULT_MAX_AUTH_LEDGERS),
    maxHoldLedgers: num(env.ARRHA_MAX_HOLD_LEDGERS, MAX_HOLD_LEDGERS),
    relayLimits: {
      perWalletPerHour: num(env.ARRHA_RELAY_PER_WALLET_PER_HOUR, 30),
      perIpPerHour: num(env.ARRHA_RELAY_PER_IP_PER_HOUR, 60),
    },
    faucet: {
      amount: env.ARRHA_FAUCET_AMOUNT || "50",
      perIpPerDay: num(env.ARRHA_FAUCET_PER_IP_PER_DAY, 5),
      totalPerDay: num(env.ARRHA_FAUCET_TOTAL_PER_DAY, 100),
      maxXlmPerRefill: env.ARRHA_FAUCET_MAX_XLM_PER_REFILL || "500",
      refillDrips: num(env.ARRHA_FAUCET_REFILL_DRIPS, 4),
    },
  });
}

/** Sponsor keypair from ARRHA_SPONSOR_SECRET (env or ~/.arrha/testnet.env). Never logged. */
export function loadSponsor(env: Env = readEnv()): Keypair {
  const secret = env.ARRHA_SPONSOR_SECRET;
  if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) {
    throw new Error("ARRHA_SPONSOR_SECRET is missing or invalid (set it in env or ~/.arrha/testnet.env)");
  }
  return Keypair.fromSecret(secret);
}
