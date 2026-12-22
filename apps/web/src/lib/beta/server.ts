/**
 * Server-side glue for the beta gate (lib/beta/gate.ts): the environment, the cookie and the
 * refusals. Used by src/proxy.ts and the route handlers; never imported by client code.
 */
import {
  PASS_COOKIE,
  allows,
  gateFromEnv,
  readPass,
  type GateState,
  type Pass,
  type Scope,
} from "./gate.ts";
import { msg } from "../i18n/translate.ts";

/** The gate as the process environment sets it (deployed builds: /etc/arrha/app.env). */
export function currentGate(): GateState {
  const gate = gateFromEnv(process.env);
  if (gate.on) logOnce(gate);
  return gate;
}

const logged = new Set<string>();

/** The gate's warning and setup problem, once per process (no codes or secrets in them). */
function logOnce(gate: Extract<GateState, { on: true }>): void {
  for (const line of [
    gate.warning,
    gate.config === null ? `beta gate refuses every gated path: ${gate.problem}` : undefined,
  ]) {
    if (line !== undefined && !logged.has(line)) {
      logged.add(line);
      console.warn(`[arrha] ${line}`);
    }
  }
}

export const nowS = () => Math.floor(Date.now() / 1000);

/** The pass cookie's value from a `Cookie` header. */
export function cookieValue(header: string | null, name = PASS_COOKIE): string | undefined {
  if (header === null) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** The request's valid pass, or null (gate off: null too; callers check `gate.on`). */
export async function passOf(req: Request, gate: GateState): Promise<Pass | null> {
  if (!gate.on || gate.config === null) return null;
  return readPass(cookieValue(req.headers.get("cookie")), gate.config, nowS());
}

/** Set-Cookie for a pass: httpOnly, Secure, SameSite=Lax, for the whole site, until it ends. */
export function passCookie(token: string, expS: number): string {
  const maxAge = Math.max(0, expS - nowS());
  return `${PASS_COOKIE}=${token}; Path=/; Max-Age=${String(maxAge)}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearPassCookie(): string {
  return `${PASS_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

/** The relay's error shape, so smart-account-kit's client shows a plain message. */
export function lockedResponse(): Response {
  return json(401, {
    success: false,
    error: msg("Beta access required. Open the app and enter your beta code."),
    code: "UNAUTHORIZED",
    reason: "BETA_LOCKED",
  });
}

export function notConfiguredResponse(): Response {
  return json(503, {
    success: false,
    error: msg("Beta access is not set up on this server."),
    code: "UNAVAILABLE",
    reason: "BETA_NOT_CONFIGURED",
  });
}

/**
 * The same check as the proxy, inside a route handler (defence in depth: a matcher change
 * must not open an API). Null when the request may go on.
 */
export async function apiGate(req: Request, needs: Scope): Promise<Response | null> {
  const access = await apiAccess(req, needs);
  return "refused" in access ? access.refused : null;
}

/** As `apiGate`, also giving the pass that let the request in (null with the gate off). */
export async function apiAccess(
  req: Request,
  needs: Scope,
): Promise<{ readonly refused: Response } | { readonly pass: Pass | null }> {
  const gate = currentGate();
  if (!gate.on) return { pass: null };
  if (gate.config === null) return { refused: notConfiguredResponse() };
  const pass = await passOf(req, gate);
  return allows(pass, needs) ? { pass } : { refused: lockedResponse() };
}
