/**
 * The beta access gate (deployed builds only): who may open the merchant desk, the guest
 * wallet and the API routes they call. Pure Web Crypto and no Next.js imports, so the proxy,
 * the route handlers and the node test runner all use the same code.
 *
 * Access control for a testnet beta, not a security boundary for funds: every money movement
 * is still signed by the payer's passkey and checked on chain (docs/LIMITATIONS.md).
 *
 * - Codes look like `ARRHA-K7M2QX`: the prefix, then 6 characters from an alphabet without
 *   look-alikes (no 0, O, 1, I, L). They are never stored: the server holds SHA-256 hashes of
 *   the canonical form (`normalizeCode`) in `ARRHA_BETA_CODES`.
 * - A pass is `v1.<scope>.<kid>.<exp>.<sig>`: scope `f` (full: desk, wallet, APIs) or `g`
 *   (guest: wallet and the APIs it calls), `kid` the first 16 hex characters of the code's
 *   hash, `exp` seconds since epoch, `sig` HMAC-SHA256 with `ARRHA_BETA_SECRET`. Removing a
 *   code's hash revokes every pass made from it, guest passes included.
 * - A guest link pass (`&p=` on a request link) is `g1.<kid>.<exp>.<sig>`, signed over the
 *   request id too, so it opens only that request's link.
 */

export const PASS_COOKIE = "arrha_beta";
/** A full pass lasts 30 days. */
export const PASS_TTL_S = 30 * 24 * 3600;
/** A guest link pass lasts until its request ends, and at most 48 hours. */
export const GUEST_TTL_MAX_S = 48 * 3600;

export type Scope = "full" | "guest";

export interface GateConfig {
  /** SHA-256 hex (lower-case hex digits) of each valid code in its canonical form. */
  readonly hashes: readonly string[];
  readonly secret: string;
}

/** What the environment says about the gate. */
export type GateState =
  | { readonly on: false }
  | { readonly on: true; readonly config: GateConfig }
  /** On, but the codes or the secret are missing or malformed: everything gated is refused. */
  | { readonly on: true; readonly config: null; readonly problem: string };

const HEX64 = /^[0-9a-f]{64}$/;

/**
 * Reads `ARRHA_BETA_GATE`, `ARRHA_BETA_CODES` and `ARRHA_BETA_SECRET`. Off unless the gate is
 * exactly `on`; on with a bad setup fails closed.
 */
export function gateFromEnv(env: Readonly<Record<string, string | undefined>>): GateState {
  if ((env.ARRHA_BETA_GATE ?? "").trim().toLowerCase() !== "on") return { on: false };
  const hashes = (env.ARRHA_BETA_CODES ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => h !== "");
  const secret = env.ARRHA_BETA_SECRET ?? "";
  if (hashes.length === 0) return { on: true, config: null, problem: "ARRHA_BETA_CODES is empty" };
  if (!hashes.every((h) => HEX64.test(h))) {
    return {
      on: true,
      config: null,
      problem: "ARRHA_BETA_CODES holds a value that is not SHA-256 hex",
    };
  }
  if (secret.length < 32) {
    return { on: true, config: null, problem: "ARRHA_BETA_SECRET is shorter than 32 characters" };
  }
  return { on: true, config: { hashes, secret } };
}

const enc = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const CODE_PREFIX = "ARRHA-";
/** Upper case letters and digits without 0/O, 1/I/L: 31 characters, nothing to misread. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
/** The field placeholder: the format, not a code. */
export const CODE_FORMAT = "ARRHA-XXXXXX";

const CANONICAL = new RegExp(`^ARRHA-?([${CODE_ALPHABET}]{${String(CODE_LENGTH)}})$`);

/**
 * The code as hashed: spaces anywhere removed, upper case, and the prefix's hyphen put back,
 * so " arrha k7m2qx" and "ARRHAK7M2QX" are "ARRHA-K7M2QX". Anything else keeps its letters
 * as typed (upper case, no spaces) and simply matches no code.
 */
export function normalizeCode(code: string): string {
  const compact = code.replace(/\s+/g, "").toUpperCase();
  const m = CANONICAL.exec(compact);
  return m ? `${CODE_PREFIX}${m[1] ?? ""}` : compact;
}

/** A new random code, uniform over the alphabet (rejection sampling). */
export function newCode(
  random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let out = "";
  while (out.length < CODE_LENGTH) {
    for (const b of random(16)) {
      if (b < limit && out.length < CODE_LENGTH)
        out += CODE_ALPHABET.charAt(b % CODE_ALPHABET.length);
    }
  }
  return `${CODE_PREFIX}${out}`;
}

export async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

/** Equal-length strings compared without an early exit. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * The key id of the matching code, or null. Every hash is compared in full, whatever matches,
 * so the time taken does not say which (or whether one) matched early.
 */
export async function matchCode(code: string, hashes: readonly string[]): Promise<string | null> {
  const normal = normalizeCode(code);
  if (normal === "" || normal.length > 200) return null;
  const h = await sha256Hex(normal);
  let found: string | null = null;
  for (const want of hashes) {
    if (sameText(h, want)) found = want;
  }
  return found === null ? null : keyId(found);
}

/** The short id of a code hash carried in passes. */
export function keyId(hash: string): string {
  return hash.slice(0, 16);
}

function b64url(bytes: ArrayBuffer): string {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function sign(secret: string, message: string): Promise<string> {
  return b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(message)));
}

/** `crypto.subtle.verify` compares the MAC in constant time. */
async function verify(secret: string, message: string, sig: string): Promise<boolean> {
  const bytes = fromB64url(sig);
  if (bytes?.length !== 32) return false;
  return crypto.subtle.verify("HMAC", await hmacKey(secret), bytes, enc.encode(message));
}

const SCOPE_CHAR: Record<Scope, string> = { full: "f", guest: "g" };
const KID = /^[0-9a-f]{16}$/;
const EXP = /^[1-9]\d{0,11}$/;

const passMessage = (scope: string, kid: string, exp: string) =>
  `arrha-beta.v1|pass|${scope}|${kid}|${exp}`;

/** A signed pass for the cookie. */
export async function makePass(
  secret: string,
  scope: Scope,
  kid: string,
  expS: number,
): Promise<string> {
  const exp = String(Math.floor(expS));
  const s = SCOPE_CHAR[scope];
  return `v1.${s}.${kid}.${exp}.${await sign(secret, passMessage(s, kid, exp))}`;
}

export interface Pass {
  readonly scope: Scope;
  readonly kid: string;
  readonly expS: number;
}

/**
 * The pass, if its signature is right, it has not expired and its code is still listed
 * (revoked otherwise). Null for anything else, without saying why.
 */
export async function readPass(
  token: string | undefined,
  config: GateConfig,
  nowS: number,
): Promise<Pass | null> {
  if (token === undefined || token.length > 200) return null;
  const parts = token.split(".");
  if (parts.length !== 5) return null;
  const [v, s, kid, exp, sig] = parts as [string, string, string, string, string];
  if (v !== "v1" || (s !== "f" && s !== "g") || !KID.test(kid) || !EXP.test(exp)) return null;
  if (!(await verify(config.secret, passMessage(s, kid, exp), sig))) return null;
  if (Number(exp) <= nowS) return null;
  if (!config.hashes.some((h) => keyId(h) === kid)) return null;
  return { scope: s === "f" ? "full" : "guest", kid, expS: Number(exp) };
}

const guestMessage = (kid: string, exp: string, requestId: string) =>
  `arrha-beta.v1|guest-link|${kid}|${exp}|${requestId}`;

/** Request ids in links: the testnet's 10 characters, the mock's hex id. */
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The pass for one request link: bound to `requestId`, ending with the request and at most
 * 48 hours from now. Null when the request has already ended or the id is malformed.
 */
export async function makeGuestLinkPass(
  secret: string,
  kid: string,
  requestId: string,
  requestEndsS: number,
  nowS: number,
): Promise<string | null> {
  if (!REQUEST_ID.test(requestId)) return null;
  const expS = Math.floor(Math.min(requestEndsS, nowS + GUEST_TTL_MAX_S));
  if (expS <= nowS) return null;
  const exp = String(expS);
  return `g1.${kid}.${exp}.${await sign(secret, guestMessage(kid, exp, requestId))}`;
}

/** The guest link pass, if it is valid for this request id now. */
export async function readGuestLinkPass(
  token: string | null,
  requestId: string | null,
  config: GateConfig,
  nowS: number,
): Promise<Pass | null> {
  if (token === null || requestId === null || token.length > 200) return null;
  if (!REQUEST_ID.test(requestId)) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [v, kid, exp, sig] = parts as [string, string, string, string];
  if (v !== "g1" || !KID.test(kid) || !EXP.test(exp)) return null;
  if (!(await verify(config.secret, guestMessage(kid, exp, requestId), sig))) return null;
  if (Number(exp) <= nowS || Number(exp) > nowS + GUEST_TTL_MAX_S) return null;
  if (!config.hashes.some((h) => keyId(h) === kid)) return null;
  return { scope: "guest", kid, expS: Number(exp) };
}

/**
 * The request id a wallet link carries: `?hold=` (offline demo) or the id inside `?req=`
 * (testnet; base64url JSON, see lib/arrha/chain/requests.ts).
 */
export function requestIdOf(query: URLSearchParams): string | null {
  const hold = query.get("hold");
  if (hold !== null) return REQUEST_ID.test(hold) ? hold : null;
  const req = query.get("req");
  if (req === null || req.length > 2048) return null;
  const bytes = fromB64url(req);
  if (!bytes) return null;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const id =
      typeof parsed === "object" && parsed !== null ? (parsed as { id?: unknown }).id : null;
    return typeof id === "string" && REQUEST_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * A `next` parameter made safe: a path on this site, or "/" when it is missing or points
 * elsewhere (`//evil.example`, `https://…`, backslashes, control characters).
 */
export function safeNext(next: string | null | undefined): string {
  if (!next || next.length > 4096 || !next.startsWith("/")) return "/";
  if (next.startsWith("//") || next.includes("\\") || /\p{Cc}/u.test(next)) return "/";
  try {
    const base = "http://gate.invalid";
    const u = new URL(next, base);
    if (u.origin !== base) return "/";
    // Never back to the gate itself.
    if (u.pathname === "/beta" || u.pathname.startsWith("/api/")) return "/";
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return "/";
  }
}

/** What a path needs: nothing, or a pass of some scope; pages and APIs are refused differently. */
export type PathRule =
  { readonly kind: "public" } | { readonly kind: "page" | "api"; readonly needs: Scope };

const PUBLIC_API = [/^\/api\/beta(\/|$)/, /^\/api\/fystack\/webhook\/?$/, /^\/api\/health\/?$/];
const GUEST_API = [/^\/api\/relay\/?$/, /^\/api\/faucet\/?$/];
const GUEST_PAGES = [/^\/wallet(\/|$)/];
const FULL_PAGES = [/^\/merchant(\/|$)/, /^\/design-system(\/|$)/];

/**
 * Which paths are gated. Public: the landing, `/beta`, `/404`, health, the Fystack webhook,
 * static files. Every other API route needs a pass: a new route is gated until listed here.
 */
export function pathRule(pathname: string): PathRule {
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    if (PUBLIC_API.some((r) => r.test(pathname))) return { kind: "public" };
    if (GUEST_API.some((r) => r.test(pathname))) return { kind: "api", needs: "guest" };
    return { kind: "api", needs: "full" };
  }
  if (GUEST_PAGES.some((r) => r.test(pathname))) return { kind: "page", needs: "guest" };
  if (FULL_PAGES.some((r) => r.test(pathname))) return { kind: "page", needs: "full" };
  return { kind: "public" };
}

/** A full pass opens everything; a guest pass opens what a guest needs. */
export function allows(pass: Pass | null, needs: Scope): boolean {
  return pass !== null && (pass.scope === "full" || needs === "guest");
}
