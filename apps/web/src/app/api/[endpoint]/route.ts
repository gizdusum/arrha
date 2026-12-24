/**
 * The testnet fee sponsor (`/api/relay`) and test-USDC faucet (`/api/faucet`) from
 * packages/relay. The sponsor secret is read on the server from ~/.arrha/testnet.env (or the
 * process env) and never reaches the browser.
 *
 * One route module serves both on purpose: the faucet serves only wallets the relay deployed,
 * and that record lives in the relay's state (in process, or in SQLite when ARRHA_RELAY_DB is
 * set), which two separately bundled route modules would not share in memory.
 */
import { handleFaucet, handleHealth, handleRelay, relayRateLimitStore } from "@arrha/relay";
import { spendGuestBudget, type GuestApi } from "@/lib/beta/guest-budget.ts";
import { isUnlimited, labelOf, type Pass } from "@/lib/beta/gate.ts";
import { apiAccess, currentGate, json } from "@/lib/beta/server.ts";
import { recordUsage, relayActionEvent } from "@/lib/beta/usage.ts";
import { msg } from "@/lib/i18n/translate.ts";

// node:fs for the secrets file; never cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `GET /api/health`: can the fee sponsor serve? In this module because it must ask the very relay
 * that serves visitors. Open (no pass, spends nothing, cached), but nginx passes only POST here.
 */
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ endpoint: string }> },
): Promise<Response> {
  if ((await ctx.params).endpoint === "health") return handleHealth();
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ endpoint: string }> },
): Promise<Response> {
  // The beta gate checks in src/proxy.ts too; this keeps a matcher change from opening the API.
  const endpoint = (await ctx.params).endpoint;
  // Only the relay and the faucet live here; anything else (the waitlist's path when no nginx
  // sends it to the waitlist service) is simply not found, gated or not.
  if (endpoint !== "relay" && endpoint !== "faucet") {
    return Response.json({ success: false, error: msg("Not found") }, { status: 404 });
  }
  const access = await apiAccess(req, "guest");
  if ("refused" in access) return access.refused;
  const gate = currentGate();
  const unmetered = gate.on && gate.config !== null && isUnlimited(gate.config, access.pass);
  // A guest pass (from a request link) spends that request's small budget.
  if (access.pass?.scope === "guest" && !unmetered) {
    const spent = await guestSpend(access.pass, endpoint);
    if (spent) return spent;
  }
  if (endpoint === "faucet") return handleFaucet(req, { unmetered });
  const res = await handleRelay(req, { unmetered });
  if (access.pass !== null && res.ok) await countRelayAction(access.pass, res);
  return res;
}

/**
 * Beta usage: a sponsored call that was sent (SUCCESS or PENDING, not a repeat of a wallet
 * already deployed) counts under the label of the pass's code (lib/beta/usage.ts).
 */
async function countRelayAction(pass: Pass, res: Response): Promise<void> {
  const gate = currentGate();
  if (!gate.on || gate.config === null) return;
  try {
    const body = (await res.clone().json()) as { data?: { action?: unknown; status?: unknown } };
    const event = relayActionEvent(body.data?.action);
    const status = body.data?.status;
    if (event !== null && (status === "SUCCESS" || status === "PENDING")) {
      recordUsage(labelOf(gate.config, pass.kid), event);
    }
  } catch {
    // Not counted; the answer itself is unchanged.
  }
}

/** Null when the guest's request still has budget; a refusal otherwise (fail closed). */
async function guestSpend(pass: Pass, api: GuestApi): Promise<Response | null> {
  let res;
  try {
    res = await spendGuestBudget(relayRateLimitStore(), pass, api, Date.now());
  } catch {
    return json(503, { success: false, error: msg("Try again in a moment."), code: "UNAVAILABLE" });
  }
  if (res.ok) return null;
  return json(
    429,
    {
      success: false,
      error: msg("This request link has been used too often. Ask the desk for a new link."),
      code: "RATE_LIMITED",
      reason: "BETA_GUEST_BUDGET",
    },
    { "retry-after": String(res.retryAfterS) },
  );
}
