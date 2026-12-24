// Keep a copy of every testnet transaction the docs cite, in docs/evidence/.
//
// Why: a Stellar testnet reset deletes every transaction, and with them the proofs in README,
// docs/submissions and docs/testnet.md. The copy holds each signed envelope, so anyone can
// recompute its hash and check its signatures without the network.
//
// Run: pnpm testnet:evidence
//
// Sources: Horizon for the transaction and its balance changes; the RPC for contract events, which
// it keeps about 7 days, then stellar.expert, which keeps the transaction's meta longer. A saved
// transaction is kept as it is and never fetched again, so the script can run after a reset.
// Public data only. Exit 1 when a cited transaction could not be saved.
import {
  Networks,
  TransactionBuilder,
  StrKey,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { hex } from "../src/xdr.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const OUT = join(ROOT, "docs/evidence/transactions.jsonl");
const INDEX = join(ROOT, "docs/evidence/README.md");
const HORIZON = "https://horizon-testnet.stellar.org";
const EXPERT = "https://api.stellar.expert/explorer/testnet";
const server = new rpc.Server("https://soroban-testnet.stellar.org", { timeout: 30_000 });

/** Deployments that docs/testnet.md cites in short form, and the verifier's. */
const ALSO: Record<string, string> = {
  "21d335faa04c2e08acf0bbfca73cb322db6c82a133bcac7e6f104fd4eb9b6d94": "docs/testnet.md",
  "6b1c666139862371279f08e4afe0533efa3e728996749304fe725299a748ea86": "docs/testnet.md",
  "34ede443ed6af602bc1f8123ed092b77bc35f161d90048e4e230393884e1e644": "docs/testnet.md",
  b497f83d53017d57f653c1a8ce401c929132964c1972629bedbe157a63f9ab26: "deploy/testnet",
};

const Tx = z
  .object({
    _links: z.unknown().optional(),
    hash: z.string(),
    successful: z.boolean(),
    created_at: z.string(),
    ledger: z.number(),
    envelope_xdr: z.string(),
  })
  .loose();
const Ops = z.object({
  _embedded: z.object({
    records: z.array(
      z.object({
        type: z.string(),
        asset_balance_changes: z.array(z.record(z.string(), z.unknown())).nullish(),
      }),
    ),
  }),
});
const Saved = z.object({
  hash: z.string(),
  horizon: Tx,
  what: z.string(),
  balanceChanges: z.array(z.record(z.string(), z.unknown())),
  events: z.array(
    z.object({
      contract: z.string(),
      topics: z.array(z.unknown()),
      data: z.unknown(),
      xdr: z.string(),
    }),
  ),
  eventsFrom: z.enum(["rpc", "stellar.expert", "none"]),
});
type Saved = z.infer<typeof Saved>;

/** null: no such page (404). */
async function getJson(url: string): Promise<unknown> {
  for (let n = 1; ; n++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (r.ok) return r.json();
    if (r.status === 404) return null;
    if (n === 5) throw new Error(`${new URL(url).host} answered ${String(r.status)}`);
    await new Promise((done) => setTimeout(done, 3000 * n));
  }
}

/** Hash to the files that cite it. */
function cited(): Map<string, Set<string>> {
  const files = ["README.md", "docs/testnet.md"].concat(
    readdirSync(join(ROOT, "docs/submissions")).map((f) => `docs/submissions/${f}`),
  );
  const out = new Map<string, Set<string>>();
  const add = (hash: string, file: string) => out.set(hash, (out.get(hash) ?? new Set()).add(file));
  for (const file of files)
    for (const [hash] of readFileSync(join(ROOT, file), "utf8").matchAll(/\b[0-9a-f]{64}\b/g))
      add(hash, file);
  for (const [hash, file] of Object.entries(ALSO)) add(hash, file);
  return out;
}

/** Values JSON can hold: big integers as text, bytes as hex. */
const plain = (v: unknown): unknown =>
  JSON.parse(
    JSON.stringify(v, (_, x: unknown) =>
      typeof x === "bigint"
        ? String(x)
        : x instanceof Uint8Array
          ? Buffer.from(x).toString("hex")
          : x,
    ),
  );

function decodeEvents(meta: xdr.TransactionMeta): Saved["events"] {
  if (meta.type !== "v4") throw new Error(`unexpected transaction meta ${meta.type}`);
  return meta.v4.operations
    .flatMap((op) => op.events)
    .flatMap((e) => {
      if (!e.contractId) return [];
      const { topics, data } = e.body.v0;
      return {
        contract: StrKey.encodeContract(e.contractId.toBytes()),
        topics: topics.map((t) => plain(scValToNative(t))),
        data: plain(scValToNative(data)),
        xdr: e.toXdr("base64"),
      };
    });
}

async function events(hash: string): Promise<Pick<Saved, "events" | "eventsFrom">> {
  const r = await server.getTransaction(hash);
  if (r.status !== rpc.Api.GetTransactionStatus.NOT_FOUND)
    return { events: decodeEvents(r.resultMetaXdr), eventsFrom: "rpc" };
  const page = z.object({ meta: z.string() }).safeParse(await getJson(`${EXPERT}/tx/${hash}`));
  if (!page.success) return { events: [], eventsFrom: "none" };
  const meta = xdr.TransactionMeta.fromXdr(page.data.meta, "base64");
  return { events: decodeEvents(meta), eventsFrom: "stellar.expert" };
}

/** What the transaction did, from its own envelope. */
function describe(tx: ReturnType<typeof TransactionBuilder.fromXdr>): string {
  const inner = "innerTransaction" in tx ? tx.innerTransaction : tx;
  return inner.operations
    .map((op) => {
      if (op.type !== "invokeHostFunction") return op.type;
      const f = op.func;
      if (f.type === "hostFunctionTypeInvokeContract") return String(f.invokeContract.functionName);
      return f.type.replace("hostFunctionType", "");
    })
    .join(", ");
}

async function fetchOne(hash: string): Promise<Saved | null> {
  const page = await getJson(`${HORIZON}/transactions/${hash}`);
  if (page === null) return null;
  const horizon = Tx.parse(page);
  delete horizon._links;
  const tx = TransactionBuilder.fromXdr(horizon.envelope_xdr, Networks.TESTNET);
  if (hex(tx.hash()) !== hash) throw new Error(`the envelope has another hash`);
  const ops = Ops.parse(await getJson(`${HORIZON}/transactions/${hash}/operations`));
  return {
    hash,
    horizon,
    what: describe(tx),
    balanceChanges: ops._embedded.records.flatMap((o) => o.asset_balance_changes ?? []),
    ...(await events(hash)),
  };
}

const saved = new Map<string, Saved>();
if (existsSync(OUT))
  for (const line of readFileSync(OUT, "utf8").split("\n").filter(Boolean)) {
    const s = Saved.parse(JSON.parse(line));
    saved.set(s.hash, s);
  }

const cites = cited();
const others: string[] = [];
let failed = 0;
for (const hash of cites.keys()) {
  if (saved.has(hash)) continue;
  try {
    const one = await fetchOne(hash);
    if (one) saved.set(hash, one);
    else others.push(hash);
  } catch (e) {
    failed++;
    console.error(`${hash}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const rows = [...saved.values()].sort((a, b) => a.horizon.ledger - b.horizon.ledger);
writeFileSync(OUT, rows.map((r) => `${JSON.stringify(r)}\n`).join(""));

const names = (r: Saved) =>
  r.events.map((e) =>
    e.topics[0] === "arrha" ? `**${String(e.topics[1])}**` : String(e.topics[0]),
  );
const table = rows.map((r) =>
  [
    r.horizon.created_at.replace("T", " ").replace("Z", ""),
    `[\`${r.hash.slice(0, 8)}…${r.hash.slice(-4)}\`](https://stellar.expert/explorer/testnet/tx/${r.hash})`,
    r.horizon.successful ? "ok" : "failed",
    r.what,
    r.eventsFrom === "none" ? "not available" : names(r).join(", ") || "none",
    [...(cites.get(r.hash) ?? [])].join(", ") || "no longer cited",
  ].join(" | "),
);
const old = existsSync(INDEX) ? readFileSync(INDEX, "utf8") : "";
const [head] = old.split("<!-- index -->");
writeFileSync(
  INDEX,
  `${head ?? ""}<!-- index -->\n\n| Time (UTC) | Transaction | Result | Call | Events | Cited in |\n| --- | --- | --- | --- | --- | --- |\n${table.map((t) => `| ${t} |`).join("\n")}\n`,
);

console.log(`${String(rows.length)} transactions saved in docs/evidence/`);
if (others.length > 0)
  console.log(
    `Not on Horizon, so not saved. Each must be a wasm hash, not a transaction:\n  ${others.join("\n  ")}`,
  );
if (failed > 0) process.exit(1);
