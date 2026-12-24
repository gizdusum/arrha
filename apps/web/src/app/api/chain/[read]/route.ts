/**
 * Public, read-only testnet reads for the marketing pages: `GET /api/chain/ledger` (recent
 * Arrha holds, captures and releases) and `GET /api/chain/contracts` (deployed wasm hashes).
 *
 * Not gated (src/lib/beta/gate.ts lists them as public): they read events and ledger entries
 * from the public RPC, cached in process, and spend no relay or faucet budget. A failed read
 * answers 200 with `ok: false`, so the pages fail soft.
 */
import { rpc } from "@stellar/stellar-sdk";
import { TESTNET_POLICY_ID, config } from "@/lib/arrha/config";
import { makeCache } from "@/lib/public-chain/cache";
import { readContracts, type ContractsReport } from "@/lib/public-chain/contracts";
import { readFeed, type Feed } from "@/lib/public-chain/feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Under the caches' own limits below, so a silent RPC leaves no open requests behind. */
const server = () => new rpc.Server(config.rpcUrl, { timeout: 8_000 });
const at = () => new Date().toISOString();

const holder = globalThis as typeof globalThis & {
  __arrhaPublicChain?: { ledger: () => Promise<Feed>; contracts: () => Promise<ContractsReport> };
};

holder.__arrhaPublicChain ??= {
  ledger: makeCache<Feed>(
    async () => ({ ok: true, ...(await readFeed(server(), TESTNET_POLICY_ID)), fetchedAt: at() }),
    (reason) => ({ ok: false, reason, fetchedAt: at() }),
    (v) => v.ok,
    { freshMs: 60_000, failMs: 15_000, timeoutMs: 12_000 },
  ),
  contracts: makeCache<ContractsReport>(
    async () => ({ ok: true, ...(await readContracts(server())), fetchedAt: at() }),
    (reason) => ({ ok: false, reason, fetchedAt: at() }),
    (v) => v.ok,
    { freshMs: 300_000, failMs: 15_000, timeoutMs: 8_000 },
  ),
};
const reads = holder.__arrhaPublicChain;

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ read: string }> },
): Promise<Response> {
  const read = (await ctx.params).read;
  if (read !== "ledger" && read !== "contracts") {
    return Response.json({ ok: false, reason: "not found" }, { status: 404 });
  }
  const body = await reads[read]();
  return Response.json(body, {
    headers: { "cache-control": "public, max-age=30", "x-robots-tag": "noindex" },
  });
}
