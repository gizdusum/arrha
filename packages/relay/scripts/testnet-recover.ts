// Bring the Arrha contracts back after a Stellar testnet reset, at the same addresses.
//
//   pnpm testnet:recover --check      look only: what is there and what is missing
//   pnpm testnet:recover              put back what is missing, then test it
//   pnpm testnet:recover --rehearse   the same work with throwaway keys, other addresses and
//                                     other wasm hashes, twice; the live contracts are not touched
//     --no-issuer      rehearse "Circle's test USDC is not back yet": the token's issuer is missing
//     --take-verifier  rehearse someone else's code at the passkey verifier's address
//
// It can be run again at any point: every step looks first and does only what is missing. A
// contract's address depends on the network, the deployer and the salt, so with the values in
// deploy/testnet/deployment.json the addresses in the code stay right and nothing is rebuilt.
//
// Testnet only: it stops unless both the RPC and Horizon say they are testnet. The deployer's key
// is read from the Stellar CLI identity `arrha-deployer` (or ARRHA_DEPLOYER_SECRET) only when
// something has to be sent, and is never printed. When and why to run it: docs/RUNBOOK.md.
//
// Exit 0: everything is there. 2: something is missing (--check), or the contracts are back but
// Arrha cannot fully work yet; the last lines say why. 1: it failed or refused.
import {
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import { loadConfig, readEnv } from "../src/config.ts";
import { hex } from "../src/xdr.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FRIENDBOT = "https://friendbot.stellar.org";
const IDENTITY = "arrha-deployer";
const DAY = 17_280;
/** A Soroban fee is a 32-bit number of stroops; the rest of the fee needs a little room. */
const MAX_FEE_STROOPS = 4_290_000_000n;

const sha = z.string().regex(/^[0-9a-f]{64}$/);
const contract = z.object({ contract: z.string(), salt: sha, wasmSha256: sha, file: z.string() });
const Deployment = z.object({
  network: z.object({ passphrase: z.literal(Networks.TESTNET) }),
  sponsors: z.object({ live: z.string() }),
  usdc: z.object({ code: z.string(), issuer: z.string(), contract: z.string() }),
  walletWasm: z.object({ sha256: sha, file: z.string() }),
  deployer: z.string(),
  policy: contract,
  factory: contract,
  verifier: contract.extend({ deployer: z.string(), deployerSeedText: z.string() }),
});

export function loadDeployment(): z.infer<typeof Deployment> {
  const file = join(ROOT, "deploy/testnet/deployment.json");
  return Deployment.parse(JSON.parse(readFileSync(file, "utf8")));
}

/** The address a contract gets on testnet from its deployer and salt. */
export function contractId(deployer: string, salt: string): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(Networks.TESTNET)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(deployer).toScAddress(),
          salt: Buffer.from(salt, "hex"),
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

/** Smart Account Kit's shared deployer: its key is public by design (deploy/testnet/README.md). */
export const sharedDeployer = (text: string): Keypair =>
  Keypair.fromRawEd25519Seed(hash(Buffer.from(text)));

/** Throws unless the network calls itself testnet. */
export function assertTestnet(who: string, passphrase: unknown): void {
  if (passphrase !== Networks.TESTNET)
    throw new Error(`${who} is not Stellar testnet (${String(passphrase)}): nothing was sent`);
}

/** What the state of the test USDC means for the live app. */
export function usdcVerdict(s: {
  issuer: boolean;
  /** XLM asked for one drip on the market, or null when nobody sells that much. */
  quote: number | null;
  /** The most the faucet pays for one drip. */
  cap: number;
}): { ok: boolean; lines: string[] } {
  const works = "Works: the site, new wallets, the front desk's requests.";
  const waits =
    "Does not work: test USDC for new wallets, so nobody can approve a hold or pay. Nothing is wrong with Arrha.";
  const next =
    'Wait and run `pnpm testnet:recover --check` again every day. Meanwhile show the offline demo, which says that it is one: docs/RUNBOOK.md, "Circle\'s test USDC is not back".';
  if (!s.issuer)
    return {
      ok: false,
      lines: ["CIRCLE'S TEST USDC IS NOT BACK YET: its issuer has no account.", works, waits, next],
    };
  if (s.quote === null)
    return {
      ok: false,
      lines: [
        "CIRCLE'S TEST USDC IS BACK, BUT NOBODY SELLS IT YET: Arrha's faucet buys it with test XLM on the testnet market.",
        works,
        waits,
        next,
      ],
    };
  if (s.quote > s.cap)
    return {
      ok: false,
      lines: [
        `TEST USDC IS TOO DEAR: one drip costs ${s.quote.toFixed(0)} test XLM and the faucet pays at most ${s.cap.toFixed(0)}.`,
        works,
        waits,
        next,
      ],
    };
  return { ok: true, lines: [`Test USDC can be bought (${s.quote.toFixed(1)} XLM for one drip).`] };
}

interface Wasm {
  readonly name: string;
  readonly bytes: Buffer;
  readonly hash: string;
}
interface Contract {
  readonly id: string;
  readonly deployer: string;
  readonly salt: string;
  readonly wasm: Wasm;
  readonly args: xdr.ScVal[];
}
/** Everything one recovery puts back. */
interface Plan {
  readonly accounts: readonly { name: string; address: string }[];
  readonly wallet: Wasm;
  readonly asset: Asset;
  readonly policy: Contract;
  readonly factory: Contract;
  readonly verifier: Contract;
  /** Asked for only when something must be signed. */
  readonly deployerKey: () => Keypair;
  readonly verifierKey: Keypair;
}

const say = (line = "") => {
  console.log(line);
};
const text = (e: unknown) => (e instanceof Error ? e.message : JSON.stringify(e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The public RPC sheds load; ask again. A refusal by a contract is not thrown, so never retried. */
const TRANSIENT =
  /retry later|queue full|TRY_AGAIN|fetch failed|ECONNRESET|ETIMEDOUT|aborted|\b(429|50[0234])\b/i;
async function retry<T>(f: () => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await f();
    } catch (e) {
      if (n >= 6 || !TRANSIENT.test(text(e))) throw e;
      await sleep(2_000 * n);
    }
  }
}

const cfg = loadConfig(readEnv());
const server = new rpc.Server(cfg.rpcUrl, { timeout: 30_000 });

async function horizon(path: string): Promise<unknown> {
  return retry(async () => {
    const r = await fetch(`${cfg.horizonUrl}${path}`, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`Horizon answered ${String(r.status)}`);
    return (await r.json()) as unknown;
  });
}

const accountKey = (g: string) =>
  xdr.LedgerKey.account(
    new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(g).xdrAccountId() }),
  );
const codeKey = (h: string) =>
  xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(h, "hex") }));
const instanceKey = (c: string) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(c).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );

async function entry(key: xdr.LedgerKey): Promise<rpc.Api.LedgerEntryResult | undefined> {
  return (await retry(() => server.getLedgerEntries(key))).entries[0];
}
const exists = async (key: xdr.LedgerKey) => (await entry(key)) !== undefined;

/** What runs at an address: a wasm hash, "asset" for a Stellar asset contract, null for nothing. */
async function codeAt(id: string): Promise<string | null> {
  const e = await entry(instanceKey(id));
  if (e?.val.type !== "contractData") return null;
  const val = e.val.contractData.val;
  if (val.type !== "scvContractInstance") return null;
  const exe = val.instance.executable;
  return exe.type === "contractExecutableWasm" ? hex(exe.wasmHash) : "asset";
}

let sentCount = 0;

/** Sign, send and wait; the source account signs and pays. */
async function submit(key: Keypair, op: xdr.Operation, data?: xdr.SorobanTransactionData) {
  const account = await retry(() => server.getAccount(key.publicKey()));
  const builder = new TransactionBuilder(account, {
    fee: "10000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(120);
  if (data) builder.setSorobanData(data);
  const tx = builder.build();
  const sim = await retry(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error.split("\n")[0]);
  if (BigInt(sim.minResourceFee) > MAX_FEE_STROOPS)
    throw new Error(
      `this step costs ${String(BigInt(sim.minResourceFee) / 10_000_000n)} test XLM, more than one transaction can pay: testnet rent is very high now (docs/RUNBOOK.md, "Rent spike"). Try again later`,
    );
  const ready = rpc.assembleTransaction(tx, sim).build();
  ready.sign(key);
  const sent = await retry(async () => {
    const r = await server.sendTransaction(ready);
    if (r.status === "TRY_AGAIN_LATER") throw new Error("TRY_AGAIN");
    return r;
  });
  if (sent.status === "ERROR")
    throw new Error(`refused by the network: ${sent.errorResult?.result.type ?? "unknown"}`);
  const done = await retry(() => server.pollTransaction(sent.hash, { attempts: 60 }));
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error(`transaction ${sent.hash} ended ${done.status}`);
  sentCount++;
  return { hash: sent.hash, value: done.returnValue, fee: Number(ready.fee) / 1e7 };
}

async function fund(address: string): Promise<void> {
  const r = await fetch(`${FRIENDBOT}?addr=${address}`, { signal: AbortSignal.timeout(60_000) });
  // 400: someone funded it in the meantime. The look below decides.
  if (!r.ok && r.status !== 400) throw new Error(`Friendbot answered ${String(r.status)}`);
  for (let n = 0; n < 15; n++) {
    if (await exists(accountKey(address))) return;
    await sleep(2_000);
  }
  throw new Error(`Friendbot (${String(r.status)}) did not fund ${address}`);
}

function deployOp(c: Contract) {
  return Operation.createCustomContract({
    address: Address.fromString(c.deployer),
    wasmHash: Buffer.from(c.wasm.hash, "hex"),
    salt: Buffer.from(c.salt, "hex"),
    constructorArgs: c.args,
  });
}

/** One line per thing: there, missing, or put back. */
function line(state: "ok" | "MISSING" | "WRONG" | "back" | "changed", what: string, note = "") {
  say(`  ${state.padEnd(8)}${what}${note ? `  ${note}` : ""}`);
}

interface Outcome {
  missing: number;
  /** Set when the verifier's own address runs other code and ours was put elsewhere. */
  otherVerifier?: string;
}

async function recover(plan: Plan, check: boolean): Promise<Outcome> {
  const out: Outcome = { missing: 0 };
  /** Looks, then puts back unless this is only a check. */
  const step = async (what: string, there: boolean, put: () => Promise<string>) => {
    if (there) {
      line("ok", what);
      return;
    }
    out.missing++;
    if (check) line("MISSING", what);
    else {
      const note = await put().catch((e: unknown) => {
        throw new Error(`${what}: ${text(e)}`);
      });
      line("back", what, note);
    }
  };
  const paid = (r: { hash: string; fee: number }) => `${r.fee.toFixed(2)} XLM, tx ${r.hash}`;

  say("Accounts");
  for (const a of plan.accounts)
    await step(`${a.name} ${a.address}`, await exists(accountKey(a.address)), async () => {
      await fund(a.address);
      return "10,000 test XLM from Friendbot";
    });

  say("Code (wasm)");
  for (const w of [plan.wallet, plan.verifier.wasm, plan.policy.wasm, plan.factory.wasm])
    await step(`${w.name} ${w.hash.slice(0, 8)}…`, await exists(codeKey(w.hash)), async () =>
      paid(await submit(plan.deployerKey(), Operation.uploadContractWasm({ wasm: w.bytes }))),
    );

  say("Contracts");
  const token = plan.asset.contractId(Networks.TESTNET);
  await step(`test USDC contract ${token}`, (await codeAt(token)) !== null, async () =>
    paid(
      await submit(plan.deployerKey(), Operation.createStellarAssetContract({ asset: plan.asset })),
    ),
  );

  const deployed: Contract[] = [];
  const contractStep = async (what: string, c: Contract, key: () => Keypair) => {
    const runs = await codeAt(c.id);
    if (runs !== null && runs !== c.wasm.hash) {
      line("WRONG", `${what} ${c.id}`, `runs other code (${runs.slice(0, 8)}…)`);
      return false;
    }
    await step(`${what} ${c.id}`, runs !== null, async () => {
      const r = await submit(key(), deployOp(c));
      const id = r.value ? Address.fromScVal(r.value).toString() : "none";
      if (id !== c.id) throw new Error(`got the address ${id}, expected ${c.id}`);
      return paid(r);
    });
    deployed.push(c);
    return true;
  };

  if (!(await exists(accountKey(plan.verifier.deployer))) && !(await codeAt(plan.verifier.id)))
    await step(`shared deployer of the verifier ${plan.verifier.deployer}`, false, async () => {
      await fund(plan.verifier.deployer);
      return "10,000 test XLM from Friendbot";
    });
  if (!(await contractStep("passkey verifier", plan.verifier, () => plan.verifierKey))) {
    // Its deployer's key is public, so anyone could have put other code there first.
    const deployer = plan.policy.deployer;
    const ours = { ...plan.verifier, deployer, id: contractId(deployer, plan.verifier.salt) };
    out.otherVerifier = ours.id;
    await contractStep("passkey verifier, our own copy", ours, plan.deployerKey);
  }
  for (const [what, c] of [
    ["arrha-policy", plan.policy],
    ["arrha-factory", plan.factory],
  ] as const)
    if (!(await contractStep(what, c, plan.deployerKey)))
      throw new Error(`${what}: other code runs at ${c.id}. Do not go on: ask for help`);

  say("Time left before the network archives them");
  const latest = (await retry(() => server.getLatestLedger())).sequence;
  const max = await maxTtl();
  const watched: [string, xdr.LedgerKey][] = [
    ["wallet code", codeKey(plan.wallet.hash)],
    ["test USDC contract", instanceKey(token)],
    ...deployed.flatMap((c): [string, xdr.LedgerKey][] => [
      [`${c.wasm.name} code`, codeKey(c.wasm.hash)],
      [c.wasm.name, instanceKey(c.id)],
    ]),
  ];
  const due: xdr.LedgerKey[] = [];
  for (const [name, key] of watched) {
    const until = (await entry(key))?.liveUntilLedgerSeq;
    if (until === undefined) continue; // already counted as missing above
    const left = until - latest;
    // Longer is not worth a transaction once most of the maximum is left.
    const short = left < max * 0.8;
    if (short) due.push(key);
    say(
      `  ${(left / DAY).toFixed(0).padStart(4)} days  ${name}${short ? "  (will be extended)" : ""}`,
    );
  }
  if (due.length > 0 && !check) {
    const r = await submit(
      plan.deployerKey(),
      Operation.extendFootprintTtl({ extendTo: max - 1 }),
      new SorobanDataBuilder().setReadOnly(due).build(),
    );
    line("back", `${String(due.length)} extended to ${(max / DAY).toFixed(0)} days`, paid(r));
  }
  return out;
}

async function maxTtl(): Promise<number> {
  const key = xdr.LedgerKey.configSetting(
    new xdr.LedgerKeyConfigSetting({
      configSettingId: xdr.ConfigSettingId.configSettingStateArchival,
    }),
  );
  const e = await entry(key);
  if (e?.val.type !== "configSetting") throw new Error("no state archival settings");
  const cs = e.val.configSetting;
  if (cs.type !== "configSettingStateArchival") throw new Error("unexpected config setting");
  return cs.stateArchivalSettings.maxEntryTtl;
}

/** A read-only call: simulated, never sent. */
async function read(source: string, id: string, fn: string, args: xdr.ScVal[]): Promise<unknown> {
  const account = await retry(() => server.getAccount(source));
  const tx = new TransactionBuilder(account, { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.invokeContractFunction({ contract: id, function: fn, args }))
    .setTimeout(60)
    .build();
  const sim = await retry(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error.split("\n")[0] ?? ""}`);
  if (!sim.result) throw new Error(`${fn}: no result`);
  return scValToNative(sim.result.retval) as unknown;
}

/** A wallet is made by the factory; `send` makes one for real, otherwise it is only simulated. */
async function smoke(plan: Plan, send: boolean): Promise<void> {
  say(send ? "Test: one new wallet, for real" : "Test: one new wallet, simulated");
  const source = plan.policy.deployer;
  const conf = JSON.stringify(await read(source, plan.factory.id, "config", []), (_, v: unknown) =>
    v instanceof Uint8Array ? hex(v) : v,
  );
  for (const want of [plan.wallet.hash, plan.policy.id, plan.asset.contractId(Networks.TESTNET)])
    if (!conf.includes(want)) throw new Error(`the factory is not set up with ${want}: ${conf}`);
  line("ok", "the factory names the right wallet code, policy and token");

  const signer = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("Delegated"),
    Address.fromString(Keypair.random().publicKey()).toScVal(),
  ]);
  const args = [nativeToScVal(randomBytes(32)), xdr.ScVal.scvVec([signer])];
  if (!send) {
    const made = await read(source, plan.factory.id, "deploy", args);
    line("ok", `the factory can make a wallet (${String(made).slice(0, 8)}…, not sent)`);
    return;
  }
  const op = Operation.invokeContractFunction({
    contract: plan.factory.id,
    function: "deploy",
    args,
  });
  const r = await submit(plan.deployerKey(), op);
  if (!r.value) throw new Error("the factory gave no wallet");
  const wallet = Address.fromScVal(r.value);
  const [vouched, held, balance] = [
    await read(source, plan.factory.id, "is_arrha_account", [wallet.toScVal()]),
    await read(source, plan.policy.id, "held_total", [wallet.toScVal()]),
    await read(source, plan.asset.contractId(Networks.TESTNET), "balance", [wallet.toScVal()]),
  ];
  if (vouched !== true || held !== 0n || balance !== 0n)
    throw new Error(`wallet ${wallet.toString()}: ${String([vouched, held, balance])}`);
  line("ok", `wallet ${wallet.toString()} made and vouched for`, `tx ${r.hash}`);
}

const Paths = z.object({
  _embedded: z.object({ records: z.array(z.object({ source_amount: z.string() })) }),
});

/** Can the faucet get test USDC today? Read only. */
async function usdcState(asset: Asset) {
  const issuer = await exists(accountKey(asset.getIssuer() ?? ""));
  const { amount, maxXlmPerUsdc } = cfg.faucet;
  const q = new URLSearchParams({
    source_assets: "native",
    destination_asset_type: "credit_alphanum4",
    destination_asset_code: asset.getCode(),
    destination_asset_issuer: asset.getIssuer() ?? "",
    destination_amount: amount,
  });
  const found = issuer
    ? Paths.parse(await horizon(`/paths/strict-receive?${q.toString()}`))._embedded.records
    : [];
  const prices = found.map((r) => Number(r.source_amount));
  return usdcVerdict({
    issuer,
    quote: prices.length > 0 ? Math.min(...prices) : null,
    cap: Number(amount) * Number(maxXlmPerUsdc),
  });
}

/** The deployer's key: from the environment, or from the Stellar CLI on this computer. */
function deployerSecret(): string {
  if (process.env.ARRHA_DEPLOYER_SECRET) return process.env.ARRHA_DEPLOYER_SECRET;
  try {
    return execFileSync("stellar", ["keys", "secret", IDENTITY], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    throw new Error(
      `the deployer's key is not on this computer. Put back your backup of ~/.config/stellar/identity/${IDENTITY}.toml and install the Stellar CLI (docs/RUNBOOK.md)`,
    );
  }
}

/** The public address of the identity on this computer; its key is not read out. */
function deployerOnThisComputer(): string | null {
  try {
    return execFileSync("stellar", ["keys", "public-key", IDENTITY], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function wasmFile(name: string, file: string, want: string): Wasm {
  const bytes = readFileSync(join(ROOT, file));
  if (hex(hash(bytes)) !== want) throw new Error(`${file} is not the deployed code (${want})`);
  return { name, bytes, hash: want };
}

function livePlan(): Plan {
  const d = loadDeployment();
  const policy: Contract = {
    ...{ id: d.policy.contract, deployer: d.deployer, salt: d.policy.salt, args: [] },
    wasm: wasmFile("arrha-policy", d.policy.file, d.policy.wasmSha256),
  };
  const verifier: Contract = {
    ...{ id: d.verifier.contract, deployer: d.verifier.deployer, salt: d.verifier.salt, args: [] },
    wasm: wasmFile("passkey verifier", d.verifier.file, d.verifier.wasmSha256),
  };
  const factory: Contract = {
    ...{ id: d.factory.contract, deployer: d.deployer, salt: d.factory.salt },
    args: factoryArgs(d.walletWasm.sha256, d.policy.contract, d.usdc.contract),
    wasm: wasmFile("arrha-factory", d.factory.file, d.factory.wasmSha256),
  };
  const asset = new Asset(d.usdc.code, d.usdc.issuer);
  // The addresses the app and the relay use must be the ones this brings back.
  const same: [string, string, string][] = [
    ["policy", contractId(d.deployer, d.policy.salt), cfg.policyId],
    ["factory", contractId(d.deployer, d.factory.salt), cfg.factoryId],
    ["verifier", contractId(d.verifier.deployer, d.verifier.salt), cfg.webauthnVerifier],
    ["test USDC", asset.contractId(Networks.TESTNET), cfg.usdcSacId],
  ];
  for (const [name, computed, used] of same)
    if (computed !== used)
      throw new Error(`${name}: this would make ${computed}, but the settings say ${used}`);

  const sponsor = readEnv().ARRHA_SPONSOR_SECRET;
  const accounts = [
    { name: "deployer", address: d.deployer },
    { name: "live site's fee sponsor", address: d.sponsors.live },
  ];
  if (sponsor && StrKey.isValidEd25519SecretSeed(sponsor))
    accounts.push({
      name: "this computer's fee sponsor",
      address: Keypair.fromSecret(sponsor).publicKey(),
    });
  let key: Keypair | undefined;
  return {
    ...{ accounts, asset, policy, factory, verifier },
    wallet: wasmFile("wallet", d.walletWasm.file, d.walletWasm.sha256),
    verifierKey: sharedDeployer(d.verifier.deployerSeedText),
    deployerKey: () => {
      key ??= Keypair.fromSecret(deployerSecret());
      if (key.publicKey() !== d.deployer)
        throw new Error(`the key found is for ${key.publicKey()}, not the deployer ${d.deployer}`);
      return key;
    },
  };
}

const factoryArgs = (wallet: string, policy: string, token: string) => [
  xdr.ScVal.scvBytes(Buffer.from(wallet, "hex")),
  Address.fromString(policy).toScVal(),
  Address.fromString(token).toScVal(),
];

/** The same code under a new hash, so a rehearsal really uploads it: one more custom section. */
export function relabel(w: Wasm): Wasm {
  const name = Buffer.from("arrha-rehearsal");
  const body = Buffer.concat([Buffer.from([name.length]), name, randomBytes(16)]);
  const bytes = Buffer.concat([w.bytes, Buffer.from([0, body.length]), body]);
  return { ...w, bytes, hash: hex(hash(bytes)) };
}

/** The live plan with throwaway keys: same salts and code, other addresses and hashes. */
function rehearsalPlan(live: Plan): { plan: Plan; issuer: Keypair } {
  const [deployer, sponsor, shared, issuer] = [1, 2, 3, 4].map(() => Keypair.random()) as [
    Keypair,
    Keypair,
    Keypair,
    Keypair,
  ];
  const asset = new Asset("ARRT", issuer.publicKey());
  const wallet = relabel(live.wallet);
  const at = (c: Contract, by: Keypair, args: xdr.ScVal[] = []): Contract => ({
    ...{ deployer: by.publicKey(), id: contractId(by.publicKey(), c.salt), salt: c.salt, args },
    wasm: relabel(c.wasm),
  });
  const policy = at(live.policy, deployer);
  const args = factoryArgs(wallet.hash, policy.id, asset.contractId(Networks.TESTNET));
  return {
    issuer,
    plan: {
      ...{ asset, wallet, policy },
      accounts: [
        { name: "throwaway deployer", address: deployer.publicKey() },
        { name: "throwaway sponsor", address: sponsor.publicKey() },
      ],
      factory: at(live.factory, deployer, args),
      verifier: at(live.verifier, shared),
      deployerKey: () => deployer,
      verifierKey: shared,
    },
  };
}

async function rehearse(noIssuer: boolean, takeVerifier: boolean): Promise<void> {
  const { plan, issuer } = rehearsalPlan(livePlan());
  say("REHEARSAL with throwaway keys. The live contracts are not touched.\n");
  if (!noIssuer) await fund(issuer.publicKey());
  if (takeVerifier) {
    for (const k of [plan.verifierKey, plan.deployerKey()]) await fund(k.publicKey());
    const squatter = { ...plan.verifier, wasm: livePlan().policy.wasm };
    await submit(plan.verifierKey, deployOp(squatter));
    say(`Other code was put at the verifier's address ${plan.verifier.id} first.\n`);
  }
  const first = await recover(plan, false);
  await smoke(plan, true);
  const spent = sentCount;
  say("\nSecond run: nothing should be missing and nothing sent");
  const again = await recover(plan, false);
  if (again.missing > 0 || sentCount !== spent) throw new Error("the second run was not a no-op");
  await smoke(plan, false);
  const usdc = await usdcState(plan.asset);
  say(`\n${usdc.lines.join("\n")}`);
  say(
    `\nRehearsal passed: ${String(first.missing)} things put back, ${String(spent)} transactions, then a second run that sent nothing.`,
  );
}

async function main(args: string[]): Promise<number> {
  const known = ["--check", "--rehearse", "--no-issuer", "--take-verifier"];
  const unknown = args.filter((a) => a !== "--" && !known.includes(a));
  if (unknown.length > 0) throw new Error(`unknown option ${unknown.join(" ")}`);
  const check = args.includes("--check");
  if (check && args.includes("--rehearse")) throw new Error("use --check or --rehearse, not both");

  assertTestnet("the RPC", (await retry(() => server.getNetwork())).passphrase);
  const root = z.object({ network_passphrase: z.string() }).parse(await horizon("/"));
  assertTestnet("Horizon", root.network_passphrase);
  if (args.includes("--rehearse")) {
    await rehearse(args.includes("--no-issuer"), args.includes("--take-verifier"));
    return 0;
  }

  const plan = livePlan();
  say(check ? "Looking only: nothing is sent.\n" : "Putting back what is missing.\n");
  const out = await recover(plan, check);
  if (check) {
    const here = process.env.ARRHA_DEPLOYER_SECRET
      ? plan.policy.deployer
      : deployerOnThisComputer();
    if (here === plan.policy.deployer) line("ok", "the deployer's key is on this computer");
    else line("MISSING", "the deployer's key on this computer", "(docs/RUNBOOK.md, Backup)");
  }
  if (!check || out.missing === 0) await smoke(plan, !check);
  const usdc = await usdcState(plan.asset);

  say();
  for (const l of usdc.lines) say(l);
  if (out.otherVerifier)
    say(
      `\nTHE PASSKEY VERIFIER HAS A NEW ADDRESS: other code runs at the old one. The app must be built again with\n  NEXT_PUBLIC_WEBAUTHN_VERIFIER=${out.otherVerifier}  (deploy/app/build.env)\n  ARRHA_WEBAUTHN_VERIFIER=${out.otherVerifier}  (/etc/arrha/app.env on the server)\nUntil then no passkey wallet is safe to use.`,
    );
  if (check && out.missing > 0) {
    say(`\n${String(out.missing)} missing. To put them back: pnpm testnet:recover`);
    return 2;
  }
  if (!usdc.ok || out.otherVerifier) return 2;
  say(
    check ? "\nEverything is there." : "\nDone: the contracts are at the addresses the app uses.",
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      console.error(`\ntestnet:recover stopped: ${text(e)}`);
      console.error("It is safe to run it again: it goes on from what is there.");
      process.exitCode = 1;
    },
  );
}
