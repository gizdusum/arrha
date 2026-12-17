/**
 * Framework-agnostic HTTP handlers (Web `Request` → `Response`). A Next.js route
 * handler can mount them directly:
 *
 * ```ts
 * // app/api/relay/route.ts
 * export const POST = (req: Request) => handleRelay(req);
 * ```
 *
 * Response shape follows smart-account-kit's `RelayerClient`:
 * - `200 {success: true, data: {...}}`
 * - `4xx/5xx {success: false, error: <user message>, code: <category>, reason: <stable code>}`
 */
import { decodeRelayBody } from "./allowlist.ts";
import { allowedOrigins, loadConfig, loadSponsor, readEnv } from "./config.ts";
import { deny, isDenied, type Denied, type DenyCode } from "./errors.ts";
import { FaucetBodySchema, dripUsdc, type FaucetDeps } from "./faucet.ts";
import { RpcNetwork } from "./network.ts";
import { MemoryRateLimitStore } from "./rate-limit.ts";
import { sponsorCall, type SponsorDeps } from "./sponsor.ts";

/** Largest accepted request body. */
export const MAX_BODY_BYTES = 256 * 1024;

const STATUS: Readonly<Record<DenyCode, number>> = {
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

/** Transport options. */
export interface HandlerOptions {
  /**
   * Client IP. Default: first `X-Forwarded-For` hop, then `X-Real-IP`, else `"unknown"`.
   * Only trust those headers behind your own proxy.
   */
  readonly getIp?: (req: Request) => string;
  /** If set, requests whose `Origin` header is outside this list are refused. */
  readonly allowedOrigins?: readonly string[];
}

/** A request handler. */
export type Handler = (req: Request) => Promise<Response>;

/**
 * Default client-IP lookup from proxy headers.
 *
 * @example
 * ```ts
 * defaultGetIp(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } })); // "1.2.3.4"
 * ```
 */
export function defaultGetIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff !== undefined && xff !== "") return xff;
  const real = req.headers.get("x-real-ip")?.trim();
  return real !== undefined && real !== "" ? real : "unknown";
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/**
 * The HTTP response for a refusal.
 *
 * @example
 * ```ts
 * const res = deniedResponse(deny("WALLET_WASM")); // 403 {success:false, code:"UNAUTHORIZED", reason:"WALLET_WASM", …}
 * ```
 */
export function deniedResponse(d: Denied): Response {
  return json(STATUS[d.code], { success: false, error: d.message, code: d.code, reason: d.reason });
}

/** Read a JSON body with method, size and syntax checks. */
async function readJson(req: Request): Promise<{ ok: true; body: unknown } | Denied> {
  if (req.method !== "POST") return deny("METHOD_NOT_ALLOWED");
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY_BYTES)
    return deny("BODY_TOO_LARGE");
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return deny("BODY_TOO_LARGE");
  try {
    const body: unknown = JSON.parse(text);
    return { ok: true, body };
  } catch {
    return deny("BODY_NOT_JSON");
  }
}

function originAllowed(req: Request, opts: HandlerOptions): boolean {
  const origin = req.headers.get("origin");
  return (
    opts.allowedOrigins === undefined || origin === null || opts.allowedOrigins.includes(origin)
  );
}

/** Shared envelope: origin check, body read, and a last-resort catch that answers 503. */
function guarded(
  opts: HandlerOptions,
  inner: (body: unknown, ip: string) => Promise<Response>,
): Handler {
  return async (req) => {
    try {
      if (!originAllowed(req, opts)) return deniedResponse(deny("ORIGIN_NOT_ALLOWED"));
      const read = await readJson(req);
      if (isDenied(read)) return deniedResponse(read);
      return await inner(read.body, (opts.getIp ?? defaultGetIp)(req));
    } catch {
      return deniedResponse(deny("INTERNAL"));
    }
  };
}

/**
 * Build a fee-sponsor handler from explicit dependencies (tests, custom wiring).
 *
 * @example
 * ```ts
 * const relay = createRelayHandler({ config, sponsor, network, limits: new MemoryRateLimitStore() });
 * const res = await relay(new Request(url, { method: "POST", body: JSON.stringify({ func, auth }) }));
 * ```
 */
export function createRelayHandler(deps: SponsorDeps, opts: HandlerOptions = {}): Handler {
  return guarded(opts, async (body, ip) => {
    const call = decodeRelayBody(body);
    if (isDenied(call)) return deniedResponse(call);
    const r = await sponsorCall(call, { ip }, deps);
    if (isDenied(r)) return deniedResponse(r);
    return json(200, {
      success: true,
      data: {
        hash: r.hash,
        status: r.status,
        action: r.action,
        account: r.account,
        feeStroops: r.feeStroops,
      },
    });
  });
}

/**
 * Build a faucet handler from explicit dependencies.
 *
 * @example
 * ```ts
 * const faucet = createFaucetHandler({ config, sponsor, network, limits });
 * await faucet(new Request(url, { method: "POST", body: JSON.stringify({ address: "C…" }) }));
 * ```
 */
export function createFaucetHandler(deps: FaucetDeps, opts: HandlerOptions = {}): Handler {
  return guarded(opts, async (body, ip) => {
    const parsed = FaucetBodySchema.safeParse(body);
    if (!parsed.success) return deniedResponse(deny("FAUCET_BODY_INVALID"));
    const r = await dripUsdc(parsed.data.address, { ip }, deps);
    if (isDenied(r)) return deniedResponse(r);
    return json(200, { success: true, data: r });
  });
}

// ---------- default singletons from env / ~/.arrha/testnet.env (lazy: importing has no side effects)

interface Defaults {
  readonly relay: Handler;
  readonly faucet: Handler;
}
let defaults: Defaults | null = null;

function getDefaults(): Defaults {
  if (defaults === null) {
    const env = readEnv();
    const config = loadConfig(env);
    const deps = {
      config,
      sponsor: loadSponsor(env),
      network: new RpcNetwork(config.rpcUrl, config.horizonUrl, config.networkPassphrase),
      limits: new MemoryRateLimitStore(),
    };
    const origins = allowedOrigins(env);
    const opts: HandlerOptions = origins === undefined ? {} : { allowedOrigins: origins };
    defaults = { relay: createRelayHandler(deps, opts), faucet: createFaucetHandler(deps, opts) };
  }
  return defaults;
}

function withDefaults(pick: (d: Defaults) => Handler): Handler {
  return async (req) => {
    let handler: Handler;
    try {
      handler = pick(getDefaults());
    } catch {
      // Misconfiguration (RelayConfigError) refuses everything: fail closed.
      return deniedResponse(deny("NOT_CONFIGURED"));
    }
    return handler(req);
  };
}

/**
 * Fee-sponsor endpoint for smart-account-kit's `relayerUrl`, configured from env /
 * `~/.arrha/testnet.env`. Misconfiguration answers 503 `NOT_CONFIGURED`.
 *
 * @example
 * ```ts
 * // app/api/relay/route.ts
 * export const POST = (req: Request) => handleRelay(req);
 * ```
 */
export const handleRelay: Handler = withDefaults((d) => d.relay);

/**
 * Test-USDC faucet endpoint: `POST {address: "C…"}`, configured like {@link handleRelay}.
 *
 * @example
 * ```ts
 * // app/api/faucet/route.ts
 * export const POST = (req: Request) => handleFaucet(req);
 * ```
 */
export const handleFaucet: Handler = withDefaults((d) => d.faucet);
