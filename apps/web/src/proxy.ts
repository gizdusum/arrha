/**
 * The beta access gate, on the server (Next 16 proxy, Node.js runtime). Off unless
 * `ARRHA_BETA_GATE=on`: the local demo, the offline demo and CI are not gated.
 *
 * With the gate on, a page without a pass redirects to `/beta?next=<path>` and an API answers
 * 401 JSON. A request link's `&p=` guest pass opens `/wallet` for that request and becomes a
 * guest cookie bound to that request. A `?handoff=` token (the /app QR for the visitor's own
 * phone) becomes a full pass for the same code, and the token is taken out of the address with
 * a redirect. Rules: lib/beta/gate.ts (`pathRule`). The route handlers check again.
 *
 * Every page that renders also gets the Content-Security-Policy here, with a fresh nonce
 * (lib/csp.ts), gate on or off: the request carries it to the renderer (Next puts the nonce on
 * its inline scripts) and the response carries it to the browser.
 */
import { NextResponse, type NextRequest } from "next/server";
import {
  HANDOFF_PARAM,
  PASS_TTL_S,
  labelOf,
  makePass,
  passOpens,
  pathRule,
  readGuestLinkPass,
  readHandoff,
  requestIdOf,
} from "@/lib/beta/gate.ts";
import { recordUsage, touchUsage } from "@/lib/beta/usage.ts";
import { contentSecurityPolicy, newNonce } from "@/lib/csp.ts";
import {
  LOCALE_COOKIE,
  LOCALE_HEADER,
  LOCALE_HINT_PARAM,
  LOCALE_PARAM,
  hintedLocale,
  localeCookie,
  parseLocale,
} from "@/lib/i18n/locale.ts";
import {
  currentGate,
  lockedResponse,
  notConfiguredResponse,
  nowS,
  passCookie,
  passOf,
} from "@/lib/beta/server.ts";

/**
 * The language, around everything else: `/tr` is the Turkish front door, `?lang=` on any page is
 * a choice and is kept in the cookie, also when the page answers with a redirect.
 */
export async function proxy(req: NextRequest): Promise<Response> {
  if (req.nextUrl.pathname === "/tr" || req.nextUrl.pathname === "/tr/") {
    const home = new URL(req.nextUrl.href);
    home.pathname = "/";
    home.searchParams.set(LOCALE_PARAM, "tr");
    return NextResponse.redirect(home, 307);
  }
  const res = await gated(req);
  const chosen = localeOf(req);
  if (chosen !== null && chosen !== parseLocale(req.cookies.get(LOCALE_COOKIE)?.value)) {
    res.headers.append("set-cookie", localeCookie(chosen, isHttps(req)));
  }
  return res;
}

/** What the link says, else what was chosen before, else what a hold request suggests. */
const localeOf = (req: NextRequest) =>
  parseLocale(req.nextUrl.searchParams.get(LOCALE_PARAM)) ??
  parseLocale(req.cookies.get(LOCALE_COOKIE)?.value) ??
  hintedLocale(req.nextUrl.searchParams.get(LOCALE_HINT_PARAM), req.headers.get("accept-language"));

const isHttps = (req: NextRequest): boolean =>
  req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";

async function gated(req: NextRequest): Promise<Response> {
  const next = () => withPolicy(req);
  const gate = currentGate();
  if (!gate.on) return next();
  const rule = pathRule(req.nextUrl.pathname);
  if (rule.kind === "public") return next();

  if (gate.config === null) {
    // Fail closed. The /beta page says the gate is not set up.
    return rule.kind === "api" ? notConfiguredResponse() : toGate(req);
  }

  const query = req.nextUrl.searchParams;
  const pass = await passOf(req, gate);

  // A device hand-off: always leaves the address bar. A good one gives this browser a full
  // pass for the same code (a fresh 30 days); a bad one (expired, tampered, revoked) is simply
  // dropped, and the page then needs a pass as usual.
  if (rule.kind === "page" && query.has(HANDOFF_PARAM)) {
    const clean = new URL(req.nextUrl.href);
    clean.searchParams.delete(HANDOFF_PARAM);
    const handoff = await readHandoff(query.get(HANDOFF_PARAM), gate.config, nowS());
    if (handoff !== null) {
      const res = NextResponse.redirect(clean, 303);
      const expS = nowS() + PASS_TTL_S;
      const token = await makePass(gate.config.secret, "full", handoff.kid, expS);
      res.headers.append("set-cookie", passCookie(token, expS));
      res.headers.set("cache-control", "no-store");
      const label = labelOf(gate.config, handoff.kid);
      recordUsage(label, "handoffs");
      touchUsage(label);
      return res;
    }
    return passOpens(pass, rule, clean.searchParams)
      ? NextResponse.redirect(clean, 303)
      : toGate(req);
  }
  if (passOpens(pass, rule, query)) {
    // Last seen, per code holder's label (throttled; lib/beta/usage.ts).
    if (pass !== null) touchUsage(labelOf(gate.config, pass.kid));
    return next();
  }

  // A guest opening a request link: the link's own pass, bound to that request. It becomes a
  // guest cookie for that request only (replacing a guest cookie for another one).
  if (rule.kind === "page" && rule.needs === "guest") {
    const requestId = requestIdOf(query);
    const link = await readGuestLinkPass(query.get("p"), requestId, gate.config, nowS());
    if (link && requestId !== null) {
      const res = next();
      const token = await makePass(gate.config.secret, "guest", link.kid, link.expS, requestId);
      res.headers.append("set-cookie", passCookie(token, link.expS));
      touchUsage(labelOf(gate.config, link.kid));
      return res;
    }
  }
  return rule.kind === "api" ? lockedResponse() : toGate(req);
}

/**
 * On to the route, with this response's Content-Security-Policy: on the request, where Next
 * reads the nonce while it renders (and `x-nonce` for the layout), and on the response.
 */
function withPolicy(req: NextRequest): NextResponse {
  const nonce = newNonce();
  const policy = contentSecurityPolicy(nonce, {
    dev: process.env.NODE_ENV === "development",
    https: isHttps(req),
  });
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", policy);
  headers.set(LOCALE_HEADER, localeOf(req) ?? "en");
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", policy);
  return res;
}

/** To the code page, coming back here after (without a guest pass that did not work). */
function toGate(req: NextRequest): Response {
  const back = new URL(req.nextUrl.href);
  back.searchParams.delete("p");
  back.searchParams.delete(HANDOFF_PARAM);
  const target = new URL("/beta", req.nextUrl.origin);
  target.searchParams.set("next", `${back.pathname}${back.search}`);
  return NextResponse.redirect(target, 307);
}

export const config = {
  // Everything but Next's own assets and files with an extension (icons, images, fonts).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)"],
};
