/**
 * The testnet fee sponsor (`/api/relay`) and test-USDC faucet (`/api/faucet`) from
 * packages/relay. The sponsor secret is read on the server from ~/.arrha/testnet.env (or the
 * process env) and never reaches the browser.
 *
 * One route module serves both on purpose: the faucet serves only wallets the relay deployed,
 * and that record lives in the relay's state (in process, or in SQLite when ARRHA_RELAY_DB is
 * set), which two separately bundled route modules would not share in memory.
 */
import { handleFaucet, handleRelay, relayRateLimitStore } from "@arrha/relay";
import { spendGuestBudget, type GuestApi } from "@/lib/beta/guest-budget.ts";
import type { Pass } from "@/lib/beta/gate.ts";
import { apiAccess, json } from "@/lib/beta/server.ts";

// node:fs for the secrets file; never cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  ctx: { params: Promise<{ endpoint: string }> },
): Promise<Response> {
  // The beta gate checks in src/proxy.ts too; this keeps a matcher change from opening the API.
  const endpoint = (await ctx.params).endpoint;
  // Only the relay and the faucet live here; anything else (the waitlist's path when no nginx
  // sends it to the waitlist service) is simply not found, gated or not.
  if (endpoint !== "relay" && endpoint !== "faucet") {
    return Response.json({ success: false, error: "Not found" }, { status: 404 });
  }
  const access = await apiAccess(req, "guest");
  if ("refused" in access) return access.refused;
  // A guest pass (from a request link) spends that request's small budget.
  if (access.pass?.scope === "guest") {
    const spent = await guestSpend(access.pass, endpoint);
    if (spent) return spent;
  }
  return endpoint === "relay" ? handleRelay(req) : handleFaucet(req);
}

/** Null when the guest's request still has budget; a refusal otherwise (fail closed). */
async function guestSpend(pass: Pass, api: GuestApi): Promise<Response | null> {
  let res;
  try {
    res = await spendGuestBudget(relayRateLimitStore(), pass, api, Date.now());
  } catch {
    return json(503, { success: false, error: "Try again in a moment.", code: "UNAVAILABLE" });
  }
  if (res.ok) return null;
  return json(
    429,
    {
      success: false,
      error: "This request link has been used too often. Ask the desk for a new link.",
      code: "RATE_LIMITED",
      reason: "BETA_GUEST_BUDGET",
    },
    { "retry-after": String(res.retryAfterS) },
  );
}
