/**
 * The testnet fee sponsor (`/api/relay`) and test-USDC faucet (`/api/faucet`) from
 * packages/relay. The sponsor secret is read on the server from ~/.arrha/testnet.env (or the
 * process env) and never reaches the browser.
 *
 * One route module serves both on purpose: the faucet serves only wallets the relay deployed,
 * and that record lives in the relay's in-process state, which two separately bundled route
 * modules would not share.
 */
import { handleFaucet, handleRelay } from "@arrha/relay";

// node:fs for the secrets file; never cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  ctx: { params: Promise<{ endpoint: string }> },
): Promise<Response> {
  switch ((await ctx.params).endpoint) {
    case "relay":
      return handleRelay(req);
    case "faucet":
      return handleFaucet(req);
    default:
      return Response.json({ success: false, error: "Not found" }, { status: 404 });
  }
}
