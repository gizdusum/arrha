/**
 * The testnet fee sponsor (`/api/relay`) and test-USDC faucet (`/api/faucet`) from
 * packages/relay. The sponsor secret is read on the server from ~/.arrha/testnet.env (or the
 * process env) and never reaches the browser.
 *
 * One route module serves both on purpose: the faucet serves only wallets the relay deployed,
 * and that record lives in the relay's state (in process, or in SQLite when ARRHA_RELAY_DB is
 * set), which two separately bundled route modules would not share in memory.
 */
import { handleFaucet, handleRelay } from "@arrha/relay";
import { apiGate } from "@/lib/beta/server.ts";

// node:fs for the secrets file; never cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  ctx: { params: Promise<{ endpoint: string }> },
): Promise<Response> {
  // The beta gate checks in src/proxy.ts too; this keeps a matcher change from opening the API.
  const locked = await apiGate(req, "guest");
  if (locked) return locked;
  switch ((await ctx.params).endpoint) {
    case "relay":
      return handleRelay(req);
    case "faucet":
      return handleFaucet(req);
    default:
      return Response.json({ success: false, error: "Not found" }, { status: 404 });
  }
}
