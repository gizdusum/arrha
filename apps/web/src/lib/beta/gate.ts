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
 *   the canonical form (`normalizeCode`) in `ARRHA_BETA_CODES`, each with a label naming who
 *   holds it (`byb:<hash>`, `friend-1:<hash>`). Usage is counted per label (usage.ts).
 * - A full pass is `v1.f.<kid>.<exp>.<sig>` (desk, wallet, APIs; only from a code): `kid` the
 *   first 16 hex characters of the code's hash, `exp` seconds since epoch, `sig` HMAC-SHA256
 *   with `ARRHA_BETA_SECRET`. A guest pass is `v1.g.<kid>.<exp>.<request id>.<sig>`: bound to
 *   one request, it opens the wallet for that request (or with no request in the URL) and the
 *   relay and faucet within a small budget per request (guest-budget.ts). Removing a code's
 *   hash revokes every pass made from it, guest passes included.
 * - A guest link pass (`&p=` on a request link) is `g1.<kid>.<exp>.<sig>`, signed over the
 *   request id too, so it opens only that request's link.
 */

import { decodeRequest } from "../arrha/chain/requests.ts";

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
  /** The holder's label for each code, by key id (`keyId`). Unlabelled codes have none. */
  readonly labels?: Readonly<Record<string, string>>;
  /** Labels whose codes have no usage limits (the hackathon juries). */
  readonly unlimited?: ReadonlySet<string>;
}

/** A code holder's label: lower case letters, digits and hyphens, 1 to 32 characters. */
export const LABEL = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * The label usage is counted under for a pass's key id: the code's label, or `code-<kid>` for
 * a code listed without one.
 */
export function labelOf(config: GateConfig, kid: string): string {
  return config.labels?.[kid] ?? `code-${kid.slice(0, 8)}`;
}

/**
 * Whether a pass comes from a code without usage limits. Its request links and phone hand-offs
 * carry the same key id, so the whole visit counts. The relay's own checks and daily budgets
 * still apply.
 */
export function isUnlimited(config: GateConfig, pass: Pick<Pass, "kid"> | null): boolean {
  const label = pass === null ? undefined : config.labels?.[pass.kid];
  return label !== undefined && config.unlimited?.has(label) === true;
}

/** What the environment says about the gate. `warning`: a value read as on, but not `on`. */
export type GateState =
  | { readonly on: false }
  | { readonly on: true; readonly config: GateConfig; readonly warning?: string }
  /** On, but the setup is missing or malformed: everything gated is refused. */
  | {
      readonly on: true;
      readonly config: null;
      readonly problem: string;
      readonly warning?: string;
    };

const HEX64 = /^[0-9a-f]{64}$/;
const HOPS = /^\d{1,2}$/;

/**
 * Reads `ARRHA_BETA_GATE`, `ARRHA_BETA_CODES`, `ARRHA_BETA_SECRET` and
 * `ARRHA_TRUSTED_PROXY_HOPS`. Off only when the gate is unset, empty or `off`: any other value
 * (`1`, `true`, a typo) is on, with a warning, so a deployed beta never opens by accident. On
 * with a bad setup fails closed.
 */
export function gateFromEnv(env: Readonly<Record<string, string | undefined>>): GateState {
  const value = (env.ARRHA_BETA_GATE ?? "").trim().toLowerCase();
  if (value === "" || value === "off") return { on: false };
  const warning =
    value === "on"
      ? undefined
      : `ARRHA_BETA_GATE=${value.slice(0, 20)} is not "on" or "off"; the gate is on`;
  const closed = (problem: string): GateState =>
    warning === undefined
      ? { on: true, config: null, problem }
      : { on: true, config: null, problem, warning };
  const entries = (env.ARRHA_BETA_CODES ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e !== "");
  const secret = env.ARRHA_BETA_SECRET ?? "";
  if (entries.length === 0) return closed("ARRHA_BETA_CODES is empty");
  const hashes: string[] = [];
  const labels: Record<string, string> = {};
  const seenLabels = new Set<string>();
  for (const entry of entries) {
    // `label:hash` or a bare hash (a code listed before labels existed).
    const at = entry.lastIndexOf(":");
    const label = at === -1 ? null : entry.slice(0, at).trim().toLowerCase();
    const hash = (at === -1 ? entry : entry.slice(at + 1)).trim().toLowerCase();
    if (!HEX64.test(hash)) return closed("ARRHA_BETA_CODES holds a value that is not SHA-256 hex");
    if (label !== null && !LABEL.test(label)) {
      return closed("ARRHA_BETA_CODES holds a label that is not a-z, 0-9 and hyphens (1-32)");
    }
    const kid = keyId(hash);
    if (hashes.some((h) => keyId(h) === kid)) {
      return closed("ARRHA_BETA_CODES lists the same code twice");
    }
    if (label !== null) {
      if (seenLabels.has(label)) return closed("ARRHA_BETA_CODES uses the same label twice");
      seenLabels.add(label);
      labels[kid] = label;
    }
    hashes.push(hash);
  }
  if (secret.length < 32) return closed("ARRHA_BETA_SECRET is shorter than 32 characters");
  // The wrong-code limit is per client address: without the proxy count every visitor behind
  // nginx would share one address, and one bucket.
  if (!HOPS.test((env.ARRHA_TRUSTED_PROXY_HOPS ?? "").trim())) {
    return closed(
      "ARRHA_TRUSTED_PROXY_HOPS must be set with the gate on (1 behind nginx, 0 with no proxy)",
    );
  }
  // Only labels that name a listed code count, so a typo leaves the usual limits on.
  const unlimited = new Set(
    (env.ARRHA_BETA_UNLIMITED_LABELS ?? "")
      .split(",")
      .map((l) => l.trim().toLowerCase())
      .filter((l) => seenLabels.has(l)),
  );
  const config: GateConfig = { hashes, secret, labels, unlimited };
  return warning === undefined ? { on: true, config } : { on: true, config, warning };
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

const KID = /^[0-9a-f]{16}$/;
const EXP = /^[1-9]\d{0,11}$/;

const passMessage = (scope: string, kid: string, exp: string, requestId?: string) =>
  requestId === undefined
    ? `arrha-beta.v1|pass|${scope}|${kid}|${exp}`
    : `arrha-beta.v1|pass|${scope}|${kid}|${exp}|${requestId}`;

/**
 * A signed pass for the cookie. A guest pass names the one request it was opened for; a full
 * pass names none (and comes only from a code: lib/beta/unlock.ts).
 */
export async function makePass(
  secret: string,
  scope: Scope,
  kid: string,
  expS: number,
  requestId?: string,
): Promise<string> {
  const exp = String(Math.floor(expS));
  if (scope === "full") {
    return `v1.f.${kid}.${exp}.${await sign(secret, passMessage("f", kid, exp))}`;
  }
  if (requestId === undefined || !REQUEST_ID.test(requestId)) {
    throw new Error("A guest pass needs the id of its request");
  }
  return `v1.g.${kid}.${exp}.${requestId}.${await sign(secret, passMessage("g", kid, exp, requestId))}`;
}

export interface Pass {
  readonly scope: Scope;
  readonly kid: string;
  readonly expS: number;
  /** A guest pass's request; null for a full pass. */
  readonly requestId: string | null;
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
  if (token === undefined || token.length > 300) return null;
  const parts = token.split(".");
  let scope: Scope;
  let message: string;
  let requestId: string | null = null;
  const [v, s, kid = "", exp = ""] = parts;
  if (v !== "v1" || !KID.test(kid) || !EXP.test(exp)) return null;
  if (s === "f" && parts.length === 5) {
    scope = "full";
    message = passMessage("f", kid, exp);
  } else if (s === "g" && parts.length === 6) {
    const rid = parts[4] ?? "";
    if (!REQUEST_ID.test(rid)) return null;
    scope = "guest";
    requestId = rid;
    message = passMessage("g", kid, exp, rid);
  } else {
    return null;
  }
  if (!(await verify(config.secret, message, parts[parts.length - 1] ?? ""))) return null;
  if (Number(exp) <= nowS) return null;
  if (!config.hashes.some((h) => keyId(h) === kid)) return null;
  return { scope, kid, expS: Number(exp), requestId };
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
  return { scope: "guest", kid, expS: Number(exp), requestId };
}

/**
 * The request id a wallet link carries, read the way the wallet's backends read it: `?hold=`
 * (offline demo, mock-backend.ts) and `?req=` (testnet, `decodeRequest` in
 * lib/arrha/chain/requests.ts, the same decoder smart-account-backend.ts uses). Null when the
 * link is ambiguous, so a pass for one request cannot open another: a parameter given twice,
 * one that does not decode, or `hold` and `req` naming different requests.
 */
export function requestIdOf(query: URLSearchParams): string | null {
  const holds = query.getAll("hold");
  const reqs = query.getAll("req");
  if (holds.length > 1 || reqs.length > 1) return null;
  const hold = holds[0];
  const req = reqs[0];
  const fromHold = hold === undefined ? undefined : REQUEST_ID.test(hold) ? hold : null;
  const fromReq = req === undefined ? undefined : (decodeRequest(req)?.id ?? null);
  if (fromHold === null || fromReq === null) return null;
  if (fromHold !== undefined && fromReq !== undefined) {
    return fromHold === fromReq ? fromHold : null;
  }
  return fromHold ?? fromReq ?? null;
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

const PUBLIC_API = [
  /^\/api\/beta(\/|$)/,
  /^\/api\/fystack\/webhook\/?$/,
  /^\/api\/health\/?$/,
  // The landing's waitlist form (served by the waitlist service behind nginx).
  /^\/api\/waitlist\/?$/,
  // Public, read-only testnet reads for the marketing pages (no relay or faucet budget).
  /^\/api\/chain\/(ledger|contracts)\/?$/,
];
const GUEST_API = [/^\/api\/relay\/?$/, /^\/api\/faucet\/?$/];
const GUEST_PAGES = [/^\/wallet(\/|$)/];
// The beta home (/app), the front desk and the component sheet.
const FULL_PAGES = [/^\/app(\/|$)/, /^\/merchant(\/|$)/, /^\/design-system(\/|$)/];

/**
 * Which paths are gated. Public: the landing, `/beta`, `/404`, health, the Fystack webhook,
 * the waitlist, the public chain reads, the marketing pages, static files. Every other API route needs a pass: a new route is gated until listed here.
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

/**
 * Whether a pass opens this path with this query. A guest pass opens the wallet only for its
 * own request, or with no request in the URL (the guest's own wallet); a link to another
 * request needs that link's `&p=`.
 */
export function passOpens(pass: Pass | null, rule: PathRule, query: URLSearchParams): boolean {
  if (rule.kind === "public") return true;
  if (pass === null || !allows(pass, rule.needs)) return false;
  if (pass.scope === "full" || rule.kind === "api") return true;
  if (!query.has("hold") && !query.has("req")) return true;
  return requestIdOf(query) === pass.requestId;
}

/** A device hand-off (the /app QR) lasts 15 minutes. */
export const HANDOFF_TTL_S = 15 * 60;
/** The query parameter a hand-off travels in. */
export const HANDOFF_PARAM = "handoff";

const handoffMessage = (kid: string, exp: string) => `arrha-beta.v1|handoff|${kid}|${exp}`;

/**
 * A hand-off token `h1.<kid>.<exp>.<sig>`: an unlocked visitor's QR for their own phone. It
 * names only the code's key id (never the code) and lasts `HANDOFF_TTL_S`; opening it gives the
 * phone a full pass under the same key id, so usage stays with the same label.
 */
export async function makeHandoff(secret: string, kid: string, nowS: number): Promise<string> {
  const exp = String(Math.floor(nowS + HANDOFF_TTL_S));
  return `h1.${kid}.${exp}.${await sign(secret, handoffMessage(kid, exp))}`;
}

/**
 * The hand-off, if its signature is right, it has not expired (nor ends further out than a
 * hand-off can) and its code is still listed. Null for anything else.
 */
export async function readHandoff(
  token: string | null,
  config: GateConfig,
  nowS: number,
): Promise<{ readonly kid: string; readonly expS: number } | null> {
  if (token === null || token.length > 200) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [v, kid, exp, sig] = parts as [string, string, string, string];
  if (v !== "h1" || !KID.test(kid) || !EXP.test(exp)) return null;
  if (!(await verify(config.secret, handoffMessage(kid, exp), sig))) return null;
  if (Number(exp) <= nowS || Number(exp) > nowS + HANDOFF_TTL_S) return null;
  if (!config.hashes.some((h) => keyId(h) === kid)) return null;
  return { kid, expS: Number(exp) };
}
