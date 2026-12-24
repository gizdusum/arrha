// Keep the shared Arrha contracts alive on testnet: extend the TTL of the arrha-policy and
// arrha-factory instance and code entries, paid by the testnet fee sponsor.
//
// Why: Soroban archives an entry when its TTL runs out, and someone must pay rent to extend it.
// - The policy never extends its own instance or code: without this it is archived when the
//   TTL it got at deployment runs out, and every hold, capture and wallet deployment fails.
// - The factory extends its instance and code to the network maximum once they are a day below
//   it. That costs about one day of rent (0.575 XLM on 18 Dec 2026), paid by the first wallet
//   deployment after it falls due, which pushes that deployment over the relay's fee ceiling.
//   Extending it here first keeps user calls at their normal fee.
//
// Only these four ledger entries are touched, and only with ExtendFootprintTTL (no contract
// call, no auth). The factory's code must be the pinned arrha-factory wasm.
//
// Run (dry run, prints TTLs and costs):  pnpm --filter @arrha/relay ttl:extend
// Send:                                  pnpm --filter @arrha/relay ttl:extend --send
// Options: --policy-days N (keep the policy at about N days, default 180, like the factory),
//          --max-xlm X (refuse, sending nothing, if the total would cost more; default 100).
//
// The policy is kept as far ahead as the network allows, so months without this timer, or a rent
// spike during which it refuses, do not archive it. From 30 to 180 days cost 32 XLM on 24 Dec 2026.
//
// Exit 0 when done (or nothing was due), 1 with one line on stderr when it refuses or fails, 3 when
// testnet was reset: then there is nothing to extend, and testnet:recover puts the contracts back.
// The sponsor secret comes from ~/.arrha/testnet.env or ARRHA_SPONSOR_SECRET and is never printed.
import {
  Address,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  type Transaction,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { loadConfig, loadSponsor, readEnv } from "../src/config.ts";
import { hex } from "../src/xdr.ts";
import {
  DEFAULT_MAX_XLM,
  DEFAULT_POLICY_DAYS,
  RESET_EXIT_CODE,
  TestnetResetError,
  missingContract,
} from "./testnet-reset.ts";

// Any failure or refusal: one line on stderr and exit 1, or 3 after a testnet reset (systemd logs it and marks the run failed).
process.setUncaughtExceptionCaptureCallback((e: unknown) => {
  console.error(`ttl-extend: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(e instanceof TestnetResetError ? RESET_EXIT_CODE : 1);
});

const DAY = 17_280;
const args = process.argv.slice(2);
const send = args.includes("--send");
function num(flag: string, fallback: number): number {
  const i = args.indexOf(flag);
  const v = i >= 0 ? Number(args[i + 1]) : fallback;
  if (!Number.isFinite(v) || v <= 0) throw new Error(`${flag} must be a positive number`);
  return v;
}
const policyDays = num("--policy-days", DEFAULT_POLICY_DAYS);
const maxStroops = BigInt(Math.round(num("--max-xlm", DEFAULT_MAX_XLM) * 1e7));

const env = readEnv();
const cfg = loadConfig(env);
const server = new rpc.Server(cfg.rpcUrl, { timeout: 30_000 });

const instanceKey = (id: string): xdr.LedgerKey =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(id).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
const codeKey = (hash: string): xdr.LedgerKey =>
  xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));

/** The instance and code keys of a contract, with the lower TTL of the two (ledgers left). */
async function entries(id: string, latest: number) {
  const inst = instanceKey(id);
  const [entry] = (await server.getLedgerEntries(inst)).entries;
  if (entry?.val.type !== "contractData") throw await missingContract(id, cfg.horizonUrl);
  const val = entry.val.contractData.val;
  if (val.type !== "scvContractInstance") throw new Error(`${id}: not a contract instance`);
  const exe = val.instance.executable;
  if (exe.type !== "contractExecutableWasm") throw new Error(`${id}: not a wasm contract`);
  const wasm = hex(exe.wasmHash);
  const code = codeKey(wasm);
  const [codeEntry] = (await server.getLedgerEntries(code)).entries;
  const ttls = [entry.liveUntilLedgerSeq, codeEntry?.liveUntilLedgerSeq].map((t) =>
    t === undefined ? 0 : t - latest,
  );
  return { keys: [inst, code], wasm, ttl: Math.min(...ttls) };
}

/** The network's maximum entry TTL, in ledgers. */
async function maxTtl(): Promise<number> {
  const key = xdr.LedgerKey.configSetting(
    new xdr.LedgerKeyConfigSetting({
      configSettingId: xdr.ConfigSettingId.configSettingStateArchival,
    }),
  );
  const [e] = (await server.getLedgerEntries(key)).entries;
  if (e?.val.type !== "configSetting") throw new Error("no state archival settings");
  const cs = e.val.configSetting;
  if (cs.type !== "configSettingStateArchival") throw new Error("unexpected config setting");
  return cs.stateArchivalSettings.maxEntryTtl;
}

const sponsor = loadSponsor(env);
const latest = (await server.getLatestLedger()).sequence;
const max = await maxTtl();
const factory = await entries(cfg.factoryId, latest);
if (factory.wasm !== cfg.factoryWasmHash) {
  throw new Error(`factory ${cfg.factoryId} runs ${factory.wasm}, not ${cfg.factoryWasmHash}`);
}
const policy = await entries(cfg.policyId, latest);

const days = (ledgers: number) => (ledgers / DAY).toFixed(1);
const xlm = (stroops: bigint) => `${(Number(stroops) / 1e7).toFixed(4)} XLM`;
// Half a day of slack, so a daily run makes one real top-up instead of a near-empty one.
const plan = [
  // The factory extends itself once it is a day below the maximum; stay above that.
  { name: "arrha-factory", ...factory, due: factory.ttl < max - DAY / 2, extendTo: max - 1 },
  {
    name: "arrha-policy",
    ...policy,
    due: policy.ttl < policyDays * DAY - DAY / 2,
    extendTo: Math.min(policyDays * DAY, max - 1),
  },
];

// Price every extension first; refuse before anything is sent if the total is over the cap.
const source = await server.getAccount(sponsor.publicKey());
const prepared: { name: string; tx: Transaction }[] = [];
let total = 0n;
for (const p of plan) {
  console.log(`${p.name}: ${days(p.ttl)} days left (${String(p.ttl)} ledgers)`);
  if (!p.due) continue;
  const tx = new TransactionBuilder(source, {
    fee: "100",
    networkPassphrase: cfg.networkPassphrase,
  })
    .addOperation(Operation.extendFootprintTtl({ extendTo: p.extendTo }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly(p.keys).build())
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${p.name}: simulation failed`);
  const ready = rpc.assembleTransaction(tx, sim).build();
  console.log(`  extend to ${days(p.extendTo)} days: ${xlm(BigInt(ready.fee))}`);
  total += BigInt(ready.fee);
  prepared.push({ name: p.name, tx: ready });
}
if (total > maxStroops) {
  throw new Error(`refused: ${xlm(total)} is over --max-xlm ${xlm(maxStroops)}; nothing sent`);
}
if (!send) {
  console.log(`Dry run: ${xlm(total)}. Add --send to submit.`);
} else {
  for (const { name, tx } of prepared) {
    tx.sign(sponsor);
    const sent = await server.sendTransaction(tx);
    if (sent.status !== "PENDING") throw new Error(`${name}: send ${sent.status}`);
    const done = await server.pollTransaction(sent.hash, { attempts: 30 });
    console.log(
      `  ${name} ${done.status}: https://stellar.expert/explorer/testnet/tx/${sent.hash}`,
    );
    if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new Error(`${name}: transaction ${sent.hash} ended ${done.status}`);
    }
  }
  console.log(`Sponsor ${sponsor.publicKey()} paid at most ${xlm(total)}.`);
}
