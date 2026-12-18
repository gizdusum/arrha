/**
 * The beta access gate, on the server (Next 16 proxy, Node.js runtime). Off unless
 * `ARRHA_BETA_GATE=on`: the local demo, the offline demo and CI are not gated.
 *
 * With the gate on, a page without a pass redirects to `/beta?next=<path>` and an API answers
 * 401 JSON. A request link's `&p=` guest pass opens `/wallet` for that request and becomes a
 * guest cookie. Rules: lib/beta/gate.ts (`pathRule`). The route handlers check again.
 */
import { NextResponse, type NextRequest } from "next/server";
import { allows, makePass, pathRule, readGuestLinkPass, requestIdOf } from "@/lib/beta/gate.ts";
import {
  currentGate,
  lockedResponse,
  notConfiguredResponse,
  nowS,
  passCookie,
  passOf,
} from "@/lib/beta/server.ts";

export async function proxy(req: NextRequest): Promise<Response> {
  const gate = currentGate();
  if (!gate.on) return NextResponse.next();
  const rule = pathRule(req.nextUrl.pathname);
  if (rule.kind === "public") return NextResponse.next();

  if (gate.config === null) {
    // Fail closed. The /beta page says the gate is not set up.
    return rule.kind === "api" ? notConfiguredResponse() : toGate(req);
  }

  const pass = await passOf(req, gate);
  if (allows(pass, rule.needs)) return NextResponse.next();

  // A guest opening a request link: the link's own pass, bound to that request.
  if (rule.kind === "page" && rule.needs === "guest") {
    const query = req.nextUrl.searchParams;
    const link = await readGuestLinkPass(query.get("p"), requestIdOf(query), gate.config, nowS());
    if (link) {
      const res = NextResponse.next();
      const token = await makePass(gate.config.secret, "guest", link.kid, link.expS);
      res.headers.append("set-cookie", passCookie(token, link.expS));
      return res;
    }
  }
  return rule.kind === "api" ? lockedResponse() : toGate(req);
}

/** To the code page, coming back here after (without a guest pass that did not work). */
function toGate(req: NextRequest): Response {
  const back = new URL(req.nextUrl.href);
  back.searchParams.delete("p");
  const target = new URL("/beta", req.nextUrl.origin);
  target.searchParams.set("next", `${back.pathname}${back.search}`);
  return NextResponse.redirect(target, 307);
}

export const config = {
  // Everything but Next's own assets and files with an extension (icons, images, fonts).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)"],
};
