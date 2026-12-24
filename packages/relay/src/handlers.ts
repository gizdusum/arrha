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
import { isIP } from "node:net";
import { decodeRelayBody } from "./allowlist.ts";
import { allowedOrigins, loadConfig, loadSponsor, readEnv, type RelayEnv } from "./config.ts";
import { deny, isDenied, type Denied, type DenyCode } from "./errors.ts";
import { FaucetBodySchema, dripUsdc, type FaucetDeps } from "./faucet.ts";
import { sponsorHealth, type RelayHealth } from "./health.ts";
import { RpcNetwork } from "./network.ts";
import { MemoryRateLimitStore, type RateLimitStore } from "./rate-limit.ts";
import { MemoryWalletRegistry, type WalletRegistry } from "./registry.ts";
import { SqliteRateLimitStore, SqliteWalletRegistry, openRelayDb } from "./sqlite.ts";
import { sponsorCall, type RequestMeta, type SponsorDeps } from "./sponsor.ts";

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

/** A server-side log line for a refusal; never sent to the client. */
export interface DenialLog {
  readonly reason: Denied["reason"];
  readonly code: DenyCode;
  readonly detail?: string;
}

/** A confirmed deployment the registry could not record: the faucet will not serve it. */
export interface UnrecordedWalletLog {
  readonly event: "WALLET_NOT_RECORDED";
  readonly account: string;
}

/** Everything the handlers write to the server log. */
export type RelayLog = DenialLog | UnrecordedWalletLog;

/** Transport options. */
export interface HandlerOptions {
  /**
   * Client IP. Default: {@link clientIp} with the config's `trustedProxyHops`, so proxy
   * headers count only when the operator says how many of our own proxies sit in front.
   */
  readonly getIp?: (req: Request) => string;
  /** If set, requests whose `Origin` header is outside this list are refused. */
  readonly allowedOrigins?: readonly string[];
  /** Where refusal details go (simulation errors, unexpected exceptions). Default: `console.warn`. */
  readonly log?: (entry: RelayLog) => void;
}

/** What the app already knows about a caller. Never read from the request itself. */
export type CallerTrust = Pick<RequestMeta, "unmetered">;

/** A request handler. */
export type Handler = (req: Request, trust?: CallerTrust) => Promise<Response>;

/** IP bucket for every client when no trusted proxy is configured. */
export const SHARED_IP = "shared";

/**
 * Client IP for rate limiting. Clients can write any `X-Forwarded-For` they like, so
 * only the entries our own proxies appended count: with `trustedHops` proxies in front,
 * the client is the `trustedHops`-th entry from the right. With 0 (the default) the
 * header is ignored and all clients share {@link SHARED_IP}, so per-IP limits act as a
 * global limit rather than one that a header can dodge.
 *
 * @example
 * ```ts
 * const req = new Request("http://x", { headers: { "x-forwarded-for": "6.6.6.6, 1.2.3.4" } });
 * clientIp(req, 1); // "1.2.3.4" (appended by our proxy; "6.6.6.6" was sent by the client)
 * clientIp(req, 0); // "shared"
 * // IPv6 clients are bucketed by /64: see {@link ipBucket}.
 * ```
 */
export function clientIp(req: Request, trustedHops: number): string {
  if (trustedHops <= 0) return SHARED_IP;
  const hops = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  const ip = hops[hops.length - trustedHops];
  return ip === undefined ? "unknown" : ipBucket(ip);
}

/** The 8 groups of an IPv6 address (an embedded dotted IPv4 tail becomes 2), or null. */
function ipv6Groups(ip: string): number[] | null {
  let text = ip;
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted?.[1] !== undefined && dotted[2] !== undefined) {
    const b = dotted[2].split(".").map(Number);
    text = `${dotted[1]}${(((b[0] ?? 0) << 8) | (b[1] ?? 0)).toString(16)}:${(((b[2] ?? 0) << 8) | (b[3] ?? 0)).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const part = (h: string | undefined): string[] =>
    h === undefined || h === "" ? [] : h.split(":");
  const head = part(halves[0]);
  const tail = part(halves[1]);
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array<string>(fill).fill("0"), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

/**
 * The rate-limit bucket for a client address. IPv4 is its own bucket. An IPv6 client usually
 * holds a whole /64 and can rotate through it, so all addresses in one /64 share a bucket;
 * IPv4-mapped IPv6 (`::ffff:a.b.c.d`) counts as the IPv4 address. Anything else is kept as is.
 *
 * @example
 * ```ts
 * ipBucket("1.2.3.4"); // "1.2.3.4"
 * ipBucket("::ffff:1.2.3.4"); // "1.2.3.4"
 * ipBucket("2001:db8:1:2:aaaa::1"); // "2001:db8:1:2::/64"
 * ```
 */
export function ipBucket(ip: string): string {
  const bare = ip.replace(/%.*$/, "");
  if (isIP(bare) === 4) return bare;
  if (isIP(bare) !== 6) return ip;
  const g = ipv6Groups(bare.toLowerCase());
  if (g === null) return ip;
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    const [hi = 0, lo = 0] = g.slice(6);
    return `${String(hi >> 8)}.${String(hi & 0xff)}.${String(lo >> 8)}.${String(lo & 0xff)}`;
  }
  return `${g
    .slice(0, 4)
    .map((x) => x.toString(16))
    .join(":")}::/64`;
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
 * const res = deniedResponse(deny("WALLET_SIGNER")); // 403 {success:false, code:"UNAUTHORIZED", reason:"WALLET_SIGNER", …}
 * ```
 */
export function deniedResponse(d: Denied): Response {
  return json(STATUS[d.code], { success: false, error: d.message, code: d.code, reason: d.reason });
}

/** Read the body as text, stopping as soon as it passes `max` bytes (null then). */
async function readCapped(req: Request, max: number): Promise<string | null> {
  if (req.body === null) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** Read a JSON body with method, size and syntax checks. */
async function readJson(req: Request): Promise<{ ok: true; body: unknown } | Denied> {
  if (req.method !== "POST") return deny("METHOD_NOT_ALLOWED");
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY_BYTES)
    return deny("BODY_TOO_LARGE");
  const text = await readCapped(req, MAX_BODY_BYTES);
  if (text === null) return deny("BODY_TOO_LARGE");
  try {
    const body: unknown = JSON.parse(text);
    return { ok: true, body };
  } catch {
    return deny("BODY_NOT_JSON");
  }
}

/**
 * Refuse browser calls from an origin outside `allowedOrigins`. A request with no `Origin`
 * header passes on purpose (audit F8): browsers send `Origin` on every POST, same-origin ones
 * included, so this stops cross-site pages; a script can send any `Origin` it likes, so
 * requiring one would only break server-side callers and tests while stopping no one. Access
 * control is the beta gate in front of the route, the allowlist, the chain checks, the fee
 * ceiling and the rate limits.
 */
function originAllowed(req: Request, opts: HandlerOptions): boolean {
  const origin = req.headers.get("origin");
  return (
    opts.allowedOrigins === undefined || origin === null || opts.allowedOrigins.includes(origin)
  );
}

function defaultLog(entry: RelayLog): void {
  console.warn(JSON.stringify({ at: "arrha-relay", ...entry }));
}

/**
 * Shared envelope: origin check, body read, refusal logging, and a last-resort catch
 * that answers 503. Clients get only the fixed message, code and reason; details stay
 * in the server log.
 */
function guarded(
  opts: HandlerOptions,
  trustedHops: number,
  inner: (body: unknown, meta: RequestMeta) => Promise<Response | Denied>,
): Handler {
  const log = opts.log ?? defaultLog;
  const refuse = (d: Denied): Response => {
    if (d.detail !== undefined || d.code === "UNAVAILABLE") {
      log({
        reason: d.reason,
        code: d.code,
        ...(d.detail === undefined ? {} : { detail: d.detail }),
      });
    }
    return deniedResponse(d);
  };
  return async (req, trust = {}) => {
    try {
      if (!originAllowed(req, opts)) return refuse(deny("ORIGIN_NOT_ALLOWED"));
      const read = await readJson(req);
      if (isDenied(read)) return refuse(read);
      const ip = opts.getIp ? opts.getIp(req) : clientIp(req, trustedHops);
      const out = await inner(read.body, { ip, unmetered: trust.unmetered === true });
      return out instanceof Response ? out : refuse(out);
    } catch (e) {
      return refuse(deny("INTERNAL", e instanceof Error ? e.name : "non-error thrown"));
    }
  };
}

/**
 * Build a fee-sponsor handler from explicit dependencies (tests, custom wiring).
 *
 * @example
 * ```ts
 * const relay = createRelayHandler({ config, sponsor, network, limits, registry });
 * const res = await relay(new Request(url, { method: "POST", body: JSON.stringify({ func, auth }) }));
 * ```
 */
export function createRelayHandler(deps: SponsorDeps, opts: HandlerOptions = {}): Handler {
  return guarded(opts, deps.config.trustedProxyHops, async (body, meta) => {
    const call = decodeRelayBody(body);
    if (isDenied(call)) return call;
    const r = await sponsorCall(call, meta, deps);
    if (isDenied(r)) return r;
    if (r.status === "EXISTS") {
      const { action, account, status, registered } = r;
      return json(200, { success: true, data: { status, action, account, registered } });
    }
    if (r.status === "IN_FLIGHT") {
      const { action, account, status, hash } = r;
      return json(200, { success: true, data: { status, action, account, hash } });
    }
    if (r.status === "SUCCESS" && r.registered === false) {
      (opts.log ?? defaultLog)({ event: "WALLET_NOT_RECORDED", account: r.account });
    }
    return json(200, {
      success: true,
      data: {
        hash: r.hash,
        status: r.status,
        action: r.action,
        account: r.account,
        feeStroops: r.feeStroops,
        ...(r.registered === undefined ? {} : { registered: r.registered }),
      },
    });
  });
}

/**
 * Build a faucet handler from explicit dependencies.
 *
 * @example
 * ```ts
 * const faucet = createFaucetHandler({ config, sponsor, network, limits, registry });
 * await faucet(new Request(url, { method: "POST", body: JSON.stringify({ address: "C…" }) }));
 * ```
 */
export function createFaucetHandler(deps: FaucetDeps, opts: HandlerOptions = {}): Handler {
  return guarded(opts, deps.config.trustedProxyHops, async (body, meta) => {
    const parsed = FaucetBodySchema.safeParse(body);
    if (!parsed.success) return deny("FAUCET_BODY_INVALID");
    const r = await dripUsdc(parsed.data.address, meta, deps);
    if (isDenied(r)) return r;
    return json(200, { success: true, data: r });
  });
}

// ---------- default singletons from env / ~/.arrha/testnet.env (lazy: importing has no side effects)

interface Defaults {
  readonly health: () => Promise<RelayHealth>;
  readonly relay: Handler;
  readonly faucet: Handler;
}
let defaults: Defaults | null = null;

/**
 * Rate limits, budgets and the wallet record: in SQLite at `ARRHA_RELAY_DB` (kept across
 * restarts), else in memory. A set but unusable path throws (fail closed).
 */
function stateStores(env: RelayEnv): { limits: RateLimitStore; registry: WalletRegistry } {
  if (stores === null) {
    if (env.ARRHA_RELAY_DB === undefined) {
      stores = { limits: new MemoryRateLimitStore(), registry: new MemoryWalletRegistry() };
    } else {
      const db = openRelayDb(env.ARRHA_RELAY_DB);
      stores = { limits: new SqliteRateLimitStore(db), registry: new SqliteWalletRegistry(db) };
    }
  }
  return stores;
}
let stores: { limits: RateLimitStore; registry: WalletRegistry } | null = null;

/**
 * The relay's rate-limit store, for other limits of the same server (the web app's beta
 * gate). SQLite at `ARRHA_RELAY_DB` is shared by every route module and kept across restarts;
 * the in-memory default is per module instance. Throws when the database cannot be opened.
 *
 * @example
 * ```ts
 * await relayRateLimitStore().hit("beta:ip:1.2.3.4", 10, 10 * MINUTE_MS, Date.now());
 * ```
 */
export function relayRateLimitStore(): RateLimitStore {
  return stateStores(readEnv()).limits;
}

/**
 * {@link clientIp} with the operator's `ARRHA_TRUSTED_PROXY_HOPS` (env or the secrets file).
 *
 * @example
 * ```ts
 * relayClientIp(req); // "1.2.3.4" behind one trusted proxy
 * ```
 */
export function relayClientIp(req: Request): string {
  return clientIp(req, loadTrustedHops(readEnv()));
}

function loadTrustedHops(env: RelayEnv): number {
  return env.ARRHA_TRUSTED_PROXY_HOPS ?? 0;
}

function getDefaults(): Defaults {
  if (defaults === null) {
    const env = readEnv();
    const config = loadConfig(env);
    const sponsor = loadSponsor(env);
    const origins = allowedOrigins(env);
    const opts: HandlerOptions = origins === undefined ? {} : { allowedOrigins: origins };
    // Last: every check that can refuse the setup runs before the database is opened, so a
    // refused setup (retried on each request) never leaves a connection behind.
    const deps = {
      config,
      sponsor,
      network: new RpcNetwork(config.rpcUrl, config.horizonUrl, config.networkPassphrase),
      ...stateStores(env),
    };
    defaults = {
      relay: createRelayHandler(deps, opts),
      faucet: createFaucetHandler(deps, opts),
      health: () => sponsorHealth(deps),
    };
  }
  return defaults;
}

function withDefaults(pick: (d: Defaults) => Handler): Handler {
  return async (req, trust) => {
    let handler: Handler;
    try {
      handler = pick(getDefaults());
    } catch {
      // Misconfiguration (RelayConfigError) refuses everything: fail closed.
      return deniedResponse(deny("NOT_CONFIGURED"));
    }
    return handler(req, trust);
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

/** How long one health answer serves everybody, so that asking often costs no extra network calls. */
export const HEALTH_CACHE_MS = 5 * 60_000;
let health: { readonly at: number; readonly answer: Promise<RelayHealth> } | null = null;

/**
 * Health of this server's fee sponsor (see {@link sponsorHealth}): 200 `{ok: true}`, else 503 with
 * the reason. It holds no secret, and nginx does not pass it on: the server's status job asks it.
 *
 * @example
 * ```ts
 * export const GET = () => handleHealth();
 * ```
 */
export async function handleHealth(): Promise<Response> {
  const now = Date.now();
  if (health === null || now - health.at >= HEALTH_CACHE_MS) {
    let ask: () => Promise<RelayHealth>;
    try {
      ask = getDefaults().health;
    } catch {
      ask = () => Promise.resolve({ ok: false, reason: "NOT_CONFIGURED" });
    }
    health = { at: now, answer: ask() };
  }
  const answer = await health.answer;
  return json(answer.ok ? 200 : 503, answer);
}
