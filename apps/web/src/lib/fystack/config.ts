/**
 * Server-side Fystack settings, from `~/.arrha/fystack.env` and the process env (process env
 * wins). Server only: the API key and secret never reach the browser.
 *
 * `ARRHA_FYSTACK_MODE`:
 * - `off` (default): `/api/fystack/*` answers 404 and nothing else changes.
 * - `mock`: no Fystack account and no network. A fixed placeholder address and a test-only
 *   webhook key, for CI and the e2e run. Refused when NODE_ENV is "production".
 * - `sandbox`: Fystack's testnet sandbox (https://enterprise-sandbox.fystack.io). Production
 *   Fystack is not supported: Arrha is testnet only.
 *
 * Errors name the missing or malformed variables, never their values.
 */
import { z } from "zod";

export const FYSTACK_MODES = ["off", "mock", "sandbox"] as const;

const uuid = z.uuid();

export type FystackConfig =
  | { mode: "off" }
  | {
      mode: "mock";
      walletId: string;
      usdcAssetId: string;
      webhookScheme: "ed25519";
      webhookPublicKey: string;
      trustedProxyHops: number;
    }
  | {
      mode: "sandbox";
      apiKey: string;
      apiSecret: string;
      workspaceId: string;
      walletId: string;
      usdcAssetId: string;
      /** Ed25519 (the documented scheme) or HMAC-SHA256 with the API secret (SDK 0.2.0). */
      webhookScheme: "ed25519" | "hmac";
      /** Pinned webhook verification key (hex). Null: read it from the Fystack API. */
      webhookPublicKey: string | null;
      trustedProxyHops: number;
    };

export class FystackConfigError extends Error {
  override name = "FystackConfigError";
}

/**
 * Public half of a test-only Ed25519 key, used to check webhooks in mock mode. Its private half
 * is in `e2e/helpers/fystack.ts`; it guards nothing but the offline demo.
 */
export const MOCK_WEBHOOK_PUBLIC_KEY =
  "41edf03b0f4d7e267232a3790d79c1590f356251333f4ded3908df2208d171e6";
/**
 * MOCK: placeholder Fystack wallet, asset and deposit address; nothing is sent there. Chosen to
 * look fake (zero ids, the all-zero Stellar key) so they are never taken for live values.
 */
export const MOCK_WALLET_ID = "00000000-0000-4000-8000-00000000f157";
export const MOCK_USDC_ASSET_ID = "00000000-0000-4000-8000-0000000005dc";
export const MOCK_DEPOSIT_ADDRESS = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

const hex32 = /^[0-9a-f]{64}$/i;

function hops(env: Record<string, string | undefined>): number {
  const raw = env.ARRHA_TRUSTED_PROXY_HOPS;
  if (raw === undefined || raw === "") return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 5) {
    throw new FystackConfigError("ARRHA_TRUSTED_PROXY_HOPS must be an integer from 0 to 5");
  }
  return n;
}

/** Reads the Fystack settings from `env` (blank values count as unset). */
export function readFystackConfig(env: Record<string, string | undefined>): FystackConfig {
  const get = (k: string): string | undefined => {
    const v = env[k]?.trim();
    return v === undefined || v === "" ? undefined : v;
  };
  const mode = get("ARRHA_FYSTACK_MODE") ?? "off";
  if (!(FYSTACK_MODES as readonly string[]).includes(mode)) {
    throw new FystackConfigError("ARRHA_FYSTACK_MODE must be off, mock or sandbox");
  }
  if (mode === "off") return { mode: "off" };
  if (mode === "mock") {
    if (env.NODE_ENV === "production") {
      throw new FystackConfigError("ARRHA_FYSTACK_MODE=mock is refused in production");
    }
    return {
      mode: "mock",
      walletId: MOCK_WALLET_ID,
      usdcAssetId: MOCK_USDC_ASSET_ID,
      webhookScheme: "ed25519",
      webhookPublicKey: MOCK_WEBHOOK_PUBLIC_KEY,
      trustedProxyHops: hops(env),
    };
  }

  const required = [
    "ARRHA_FYSTACK_API_KEY",
    "ARRHA_FYSTACK_API_SECRET",
    "ARRHA_FYSTACK_WORKSPACE_ID",
    "ARRHA_FYSTACK_WALLET_ID",
    "ARRHA_FYSTACK_USDC_ASSET_ID",
  ] as const;
  const missing = required.filter((k) => get(k) === undefined);
  if (missing.length > 0) {
    throw new FystackConfigError(`Fystack sandbox needs ${missing.join(", ")}`);
  }
  const bad: string[] = [];
  for (const k of [
    "ARRHA_FYSTACK_WORKSPACE_ID",
    "ARRHA_FYSTACK_WALLET_ID",
    "ARRHA_FYSTACK_USDC_ASSET_ID",
  ] as const) {
    if (!uuid.safeParse(get(k)).success) bad.push(k);
  }
  const scheme = get("ARRHA_FYSTACK_WEBHOOK_SCHEME") ?? "ed25519";
  if (scheme !== "ed25519" && scheme !== "hmac") bad.push("ARRHA_FYSTACK_WEBHOOK_SCHEME");
  const pinned = get("ARRHA_FYSTACK_WEBHOOK_PUBLIC_KEY") ?? null;
  if (pinned !== null && !hex32.test(pinned)) bad.push("ARRHA_FYSTACK_WEBHOOK_PUBLIC_KEY");
  if (bad.length > 0) throw new FystackConfigError(`Malformed: ${bad.join(", ")}`);

  // Checked above: present.
  const req = (k: (typeof required)[number]): string => get(k) ?? "";
  return {
    mode: "sandbox",
    apiKey: req("ARRHA_FYSTACK_API_KEY"),
    apiSecret: req("ARRHA_FYSTACK_API_SECRET"),
    workspaceId: req("ARRHA_FYSTACK_WORKSPACE_ID"),
    walletId: req("ARRHA_FYSTACK_WALLET_ID"),
    usdcAssetId: req("ARRHA_FYSTACK_USDC_ASSET_ID"),
    webhookScheme: scheme as "ed25519" | "hmac",
    webhookPublicKey: pinned?.toLowerCase() ?? null,
    trustedProxyHops: hops(env),
  };
}

/**
 * The settings to use: the file (`null` when it exists but cannot be read) under the process
 * env. Off or unset means off whatever state the file is in; an unreadable file only matters
 * when the mode asks for Fystack.
 */
export function fystackSettings(
  file: Record<string, string> | null,
  env: Record<string, string | undefined>,
): { kind: "off" } | { kind: "error"; message: string } | { kind: "on"; config: FystackConfig } {
  const merged = { ...(file ?? {}), ...env };
  const mode = merged.ARRHA_FYSTACK_MODE?.trim() ?? "";
  if (mode === "" || mode === "off") return { kind: "off" };
  if (file === null) return { kind: "error", message: "~/.arrha/fystack.env could not be read" };
  try {
    const config = readFystackConfig(merged);
    return config.mode === "off" ? { kind: "off" } : { kind: "on", config };
  } catch (e) {
    return {
      kind: "error",
      message: e instanceof FystackConfigError ? e.message : "Fystack settings are invalid",
    };
  }
}

/** `KEY=value` lines; `#` comments; surrounding quotes dropped. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (line.trimStart().startsWith("#")) continue;
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m?.[1] || m[2] === undefined) continue;
    out[m[1]] = m[2].replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  }
  return out;
}
