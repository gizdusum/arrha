/**
 * Framework-agnostic HTTP handlers (Web `Request` → `Response`). A Next.js
 * route handler can mount them directly:
 *
 *   export const POST = (req: Request) => handleRelay(req);
 *
 * Response shape follows smart-account-kit's RelayerClient:
 *   200 {success: true, data: {hash, status, ...}}
 *   4xx/5xx {success: false, error, code}
 */
import { decodeRelayBody, type DenyCode } from "./allowlist.ts";
import { loadConfig, loadSponsor, readEnv } from "./config.ts";
import { FaucetBodySchema, dripUsdc, type FaucetDeps } from "./faucet.ts";
import { RpcNetwork } from "./network.ts";
import { MemoryRateLimitStore } from "./rate-limit.ts";
import { sponsorCall, type SponsorDeps } from "./sponsor.ts";

export const MAX_BODY_BYTES = 256 * 1024;

const STATUS: Record<DenyCode, number> = {
  INVALID_PARAMS: 400,
  INVALID_XDR: 400,
  UNAUTHORIZED: 403,
  INVALID_AUTH: 403,
  FEE_LIMIT_EXCEEDED: 422,
  RATE_LIMITED: 429,
  SIMULATION_FAILED: 422,
  ONCHAIN_FAILED: 502,
  UNAVAILABLE: 503,
};

export interface HandlerOptions {
  /** Client IP. Default: first X-Forwarded-For hop, then X-Real-IP, else "unknown". Only trust these behind your own proxy. */
  getIp?: (req: Request) => string;
  /** If set, requests with an Origin header outside this list are refused. */
  allowedOrigins?: string[];
}

export function defaultGetIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || req.headers.get("x-real-ip")?.trim() || "unknown";
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const fail = (code: DenyCode, error: string) => json(STATUS[code], { success: false, error, code });

async function readJson(req: Request): Promise<unknown | Response> {
  if (req.method !== "POST") return fail("INVALID_PARAMS", "POST only");
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY_BYTES) return fail("INVALID_PARAMS", "body too large");
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return fail("INVALID_PARAMS", "body too large");
  try {
    return JSON.parse(text);
  } catch {
    return fail("INVALID_PARAMS", "invalid JSON");
  }
}

function originAllowed(req: Request, opts: HandlerOptions): boolean {
  const origin = req.headers.get("origin");
  return !opts.allowedOrigins || !origin || opts.allowedOrigins.includes(origin);
}

export function createRelayHandler(deps: SponsorDeps, opts: HandlerOptions = {}) {
  return async (req: Request): Promise<Response> => {
    if (!originAllowed(req, opts)) return fail("UNAUTHORIZED", "origin not allowed");
    const body = await readJson(req);
    if (body instanceof Response) return body;
    const decoded = decodeRelayBody(body);
    if ("ok" in decoded) return fail(decoded.code, decoded.reason);
    try {
      const r = await sponsorCall(decoded, { ip: (opts.getIp ?? defaultGetIp)(req) }, deps);
      if (!r.ok) return fail(r.code, r.reason);
      return json(200, {
        success: true,
        data: { hash: r.hash, status: r.status, action: r.action, account: r.account, feeStroops: r.feeStroops },
      });
    } catch {
      return fail("UNAVAILABLE", "relay error");
    }
  };
}

export function createFaucetHandler(deps: FaucetDeps, opts: HandlerOptions = {}) {
  return async (req: Request): Promise<Response> => {
    if (!originAllowed(req, opts)) return fail("UNAUTHORIZED", "origin not allowed");
    const body = await readJson(req);
    if (body instanceof Response) return body;
    const parsed = FaucetBodySchema.safeParse(body);
    if (!parsed.success) return fail("INVALID_PARAMS", "expected {address: C…}");
    try {
      const r = await dripUsdc(parsed.data.address, { ip: (opts.getIp ?? defaultGetIp)(req) }, deps);
      if (!r.ok) return fail(r.code, r.reason);
      return json(200, { success: true, data: r });
    } catch {
      return fail("UNAVAILABLE", "faucet error");
    }
  };
}

// ---------- default singletons from env / ~/.arrha/testnet.env (lazy, so imports have no side effects)

let defaults: { relay: (r: Request) => Promise<Response>; faucet: (r: Request) => Promise<Response> } | null = null;

function getDefaults() {
  if (!defaults) {
    const env = readEnv();
    const config = loadConfig(env);
    const sponsor = loadSponsor(env);
    const network = new RpcNetwork(config.rpcUrl, config.horizonUrl, config.networkPassphrase);
    const limits = new MemoryRateLimitStore();
    const origins = env.ARRHA_ALLOWED_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean);
    const opts: HandlerOptions = origins?.length ? { allowedOrigins: origins } : {};
    const deps = { config, sponsor, network, limits };
    defaults = { relay: createRelayHandler(deps, opts), faucet: createFaucetHandler(deps, opts) };
  }
  return defaults;
}

/** Fee sponsor endpoint for smart-account-kit's `relayerUrl`. Misconfiguration → 503 (fail closed). */
export async function handleRelay(req: Request): Promise<Response> {
  let h;
  try {
    h = getDefaults();
  } catch {
    return fail("UNAVAILABLE", "relay is not configured");
  }
  return h.relay(req);
}

/** Test-USDC faucet endpoint: POST {address: C…}. */
export async function handleFaucet(req: Request): Promise<Response> {
  let h;
  try {
    h = getDefaults();
  } catch {
    return fail("UNAVAILABLE", "faucet is not configured");
  }
  return h.faucet(req);
}
