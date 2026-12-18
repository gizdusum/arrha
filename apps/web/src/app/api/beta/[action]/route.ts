/**
 * The beta gate's own API (never gated itself; src/proxy.ts):
 * - `GET  /api/beta/status`      → `{gate, unlocked}`
 * - `POST /api/beta/unlock`      `{code}` → sets the pass cookie (30 days). Rate limited per IP.
 * - `POST /api/beta/lock`        → clears it.
 * - `POST /api/beta/guest-pass`  `{requestId, expiresAt}` → `{pass}` for a request link's `&p=`;
 *   only for a full pass, so only an unlocked merchant desk can hand out guest links.
 *
 * No code is ever logged or echoed; every wrong code gets the same answer.
 */
import { allowedOrigins, readEnv, relayClientIp, relayRateLimitStore } from "@arrha/relay";
import { makeGuestLinkPass } from "@/lib/beta/gate.ts";
import { tryUnlock } from "@/lib/beta/unlock.ts";
import {
  clearPassCookie,
  currentGate,
  json,
  notConfiguredResponse,
  nowS,
  passCookie,
  passOf,
} from "@/lib/beta/server.ts";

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
  return json(200, { gate: true, unlocked: pass?.scope === "full" });
}

export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  const action = (await ctx.params).action;
  if (action !== "lock" && action !== "unlock" && action !== "guest-pass") return notFound();
  // Another site may not sign a visitor out, try codes or mint links (CSRF).
  if (!sameOrigin(req)) return json(403, { error: "This origin may not call the beta API." });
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
    return json(200, action === "unlock" ? { gate: false, unlocked: true } : { pass: null });
  }
  if (gate.config === null) return notConfiguredResponse();
  const body = await readBody(req);

  if (action === "guest-pass") {
    const pass = await passOf(req, gate);
    if (pass?.scope !== "full") return json(401, { error: "Unlock the beta first." });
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
      return json(400, { error: "That request has ended or its id is not valid." });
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
    return json(503, { error: "Beta access is unavailable right now. Try again in a minute." });
  }
  const r = await tryUnlock(code, { store, ip, config: gate.config, nowMs: Date.now() });
  if (r.ok) {
    return json(200, { gate: true, unlocked: true }, { "set-cookie": passCookie(r.token, r.expS) });
  }
  return r.status === 429
    ? json(
        429,
        { error: "Too many tries. Wait a few minutes, then try again." },
        { "retry-after": String(r.retryAfterS) },
      )
    : json(401, { error: "That code did not work. Check it and try again." });
}

function notFound(): Response {
  return json(404, { error: "Not found" });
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
