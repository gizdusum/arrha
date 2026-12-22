/**
 * The beta gate's own API (never gated itself; src/proxy.ts):
 * - `GET  /api/beta/status`      → `{gate, unlocked, guest}`; `guest`: this browser holds only a
 *   guest pass (a request link), so the app's nav hides what it cannot open.
 * - `POST /api/beta/unlock`      `{code}` → sets the pass cookie (30 days). Rate limited per IP.
 * - `POST /api/beta/lock`        → clears it.
 * - `POST /api/beta/guest-pass`  `{requestId, expiresAt}` → `{pass}` for a request link's `&p=`;
 *   only for a full pass, so only an unlocked merchant desk can hand out guest links.
 * - `POST /api/beta/handoff`    → `{handoff, expiresAt}`: a 15-minute token for the /app QR, so
 *   the visitor's own phone opens the wallet without the code (src/proxy.ts redeems it). Only
 *   for a full pass; rate limited per code.
 * - `POST /api/beta/event`       `{event: "desk"}` → counts a desk set up, for a full pass.
 * - `POST /api/beta/usage`       `Authorization: Bearer <ARRHA_BETA_ADMIN_SECRET>` → usage per
 *   label (lib/beta/usage.ts). Not found without that secret configured; rate limited.
 *
 * Unlocks, request links and desks count under the code holder's label (lib/beta/usage.ts).
 * No code is ever logged or echoed; every wrong code gets the same answer.
 */
import { allowedOrigins, readEnv, relayClientIp, relayRateLimitStore } from "@arrha/relay";
import { createHash, timingSafeEqual } from "node:crypto";
import { MINUTE_MS, hitAll, undoAll } from "@arrha/relay";
import {
  HANDOFF_TTL_S,
  isUnlimited,
  labelOf,
  makeGuestLinkPass,
  makeHandoff,
  type GateConfig,
} from "@/lib/beta/gate.ts";
import { tryUnlock } from "@/lib/beta/unlock.ts";
import { UsageStore, recordUsage, usagePath, usageReport } from "@/lib/beta/usage.ts";
import {
  clearPassCookie,
  currentGate,
  json,
  notConfiguredResponse,
  nowS,
  passCookie,
  passOf,
} from "@/lib/beta/server.ts";
import { msg } from "@/lib/i18n/translate.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 2048;

interface Ctx {
  params: Promise<{ action: string }>;
}

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  if ((await ctx.params).action !== "status") return notFound();
  const gate = currentGate();
  if (!gate.on) return json(200, { gate: false, unlocked: true });
  if (gate.config === null) return json(200, { gate: true, unlocked: false, configured: false });
  const pass = await passOf(req, gate);
  return json(200, {
    gate: true,
    unlocked: pass?.scope === "full",
    guest: pass?.scope === "guest",
  });
}

export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  const action = (await ctx.params).action;
  if (!["lock", "unlock", "guest-pass", "handoff", "event", "usage"].includes(action))
    return notFound();
  // Another site may not sign a visitor out, try codes or mint links (CSRF).
  if (!sameOrigin(req)) return json(403, { error: msg("This origin may not call the beta API.") });
  if (action === "lock") {
    return json(
      200,
      { gate: currentGate().on, unlocked: false },
      { "set-cookie": clearPassCookie() },
    );
  }

  const gate = currentGate();
  if (!gate.on) {
    // No gate on this build: nothing to unlock, and links need no pass.
    return json(
      200,
      action === "unlock"
        ? { gate: false, unlocked: true }
        : action === "handoff"
          ? { handoff: null }
          : { pass: null },
    );
  }
  if (gate.config === null) return notConfiguredResponse();
  if (action === "usage") return usage(req);
  const body = await readBody(req);

  if (action === "event") {
    const pass = await passOf(req, gate);
    if (pass?.scope !== "full") return json(401, { error: msg("Unlock the beta first.") });
    if (body?.event !== "desk") return json(400, { error: "Unknown event." });
    recordUsage(labelOf(gate.config, pass.kid), "desks");
    return json(200, { ok: true });
  }

  if (action === "handoff") return handoff(req, gate.config);

  if (action === "guest-pass") {
    const pass = await passOf(req, gate);
    if (pass?.scope !== "full") return json(401, { error: msg("Unlock the beta first.") });
    const requestId = typeof body?.requestId === "string" ? body.requestId : "";
    const ends = Date.parse(typeof body?.expiresAt === "string" ? body.expiresAt : "");
    if (!Number.isFinite(ends)) return json(400, { error: "expiresAt must be an ISO time." });
    const token = await makeGuestLinkPass(
      gate.config.secret,
      pass.kid,
      requestId,
      Math.floor(ends / 1000),
      nowS(),
    );
    if (token === null)
      return json(400, { error: msg("That request has ended or its id is not valid.") });
    // Counted once per request however often its link is made.
    recordUsage(labelOf(gate.config, pass.kid), "requests", requestId);
    return json(200, { pass: token });
  }

  // unlock
  const code = typeof body?.code === "string" ? body.code : "";
  let store;
  let ip;
  try {
    store = relayRateLimitStore();
    ip = relayClientIp(req);
  } catch {
    // The limit store cannot be opened: refuse rather than allow unlimited tries.
    return json(503, {
      error: msg("Beta access is unavailable right now. Try again in a minute."),
    });
  }
  const r = await tryUnlock(code, { store, ip, config: gate.config, nowMs: Date.now() });
  if (r.ok) {
    recordUsage(labelOf(gate.config, r.kid), "unlocks");
    return json(200, { gate: true, unlocked: true }, { "set-cookie": passCookie(r.token, r.expS) });
  }
  return r.status === 429
    ? json(
        429,
        { error: msg("Too many tries. Wait a few minutes, then try again.") },
        { "retry-after": String(r.retryAfterS) },
      )
    : json(401, { error: msg("That code did not work. Check it and try again.") });
}

/** Hand-offs per code in one window (the QR redraws itself every few minutes). */
const HANDOFF_TRIES = 30;
const HANDOFF_WINDOW_MS = 10 * MINUTE_MS;

/** A hand-off token for a full pass's own phone; counted when the phone opens it. */
async function handoff(req: Request, config: GateConfig): Promise<Response> {
  const pass = await passOf(req, { on: true, config });
  if (pass?.scope !== "full") return json(401, { error: msg("Unlock the beta first.") });
  let store;
  try {
    store = relayRateLimitStore();
  } catch {
    return json(503, { error: msg("Try again in a minute.") });
  }
  const counted = await hitAll(
    store,
    isUnlimited(config, pass)
      ? []
      : [
          {
            key: `beta:handoff:kid:${pass.kid}`,
            limit: HANDOFF_TRIES,
            windowMs: HANDOFF_WINDOW_MS,
          },
        ],
    Date.now(),
  );
  if (!counted.ok) {
    return json(
      429,
      { error: msg("Too many phone links. Wait a few minutes.") },
      { "retry-after": String(Math.ceil(counted.retryAfterMs / 1000)) },
    );
  }
  const now = nowS();
  return json(200, {
    handoff: await makeHandoff(config.secret, pass.kid, now),
    expiresAt: new Date((now + HANDOFF_TTL_S) * 1000).toISOString(),
  });
}

/** Wrong admin secrets per client address in one window. */
const ADMIN_TRIES = 5;
const ADMIN_WINDOW_MS = 10 * MINUTE_MS;

/**
 * The owner's usage read. Off (not found) unless `ARRHA_BETA_ADMIN_SECRET` is set (32+
 * characters); it is not a beta code and no beta pass opens it.
 */
async function usage(req: Request): Promise<Response> {
  const secret = process.env.ARRHA_BETA_ADMIN_SECRET ?? "";
  if (secret.length < 32) return notFound();
  let store;
  let ip;
  try {
    store = relayRateLimitStore();
    ip = relayClientIp(req);
  } catch {
    return json(503, { error: msg("Try again in a minute.") });
  }
  const counted = await hitAll(
    store,
    [{ key: `beta:admin:ip:${ip}`, limit: ADMIN_TRIES, windowMs: ADMIN_WINDOW_MS }],
    Date.now(),
  );
  if (!counted.ok) {
    return json(
      429,
      { error: msg("Too many tries. Wait a few minutes.") },
      { "retry-after": String(Math.ceil(counted.retryAfterMs / 1000)) },
    );
  }
  const auth = req.headers.get("authorization") ?? "";
  const given = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const digest = (s: string) => createHash("sha256").update(s).digest();
  if (!timingSafeEqual(digest(given), digest(secret))) {
    return json(401, { error: "Wrong admin secret." });
  }
  await undoAll(store, counted.receipts);
  const path = usagePath(process.env);
  if (path === null) return json(200, { recorded: false, labels: [] });
  try {
    return json(200, { recorded: true, labels: usageReport(new UsageStore(path).read()) });
  } catch {
    return json(503, { error: "The usage file cannot be read." });
  }
}

function notFound(): Response {
  return json(404, { error: msg("Not found") });
}

/**
 * A request from this site's own pages: `Sec-Fetch-Site` (browsers send it) is same-origin,
 * and `Origin`, when sent, is in `ARRHA_ALLOWED_ORIGINS` or, with no list, this host. A
 * request with neither header (curl, the smoke test) is not a browser making a cross-site call.
 */
function sameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.get("origin");
  if (origin === null) return true;
  try {
    const list = allowedOrigins(readEnv());
    if (list !== undefined) return list.includes(origin);
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY) return null;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY) return null;
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
