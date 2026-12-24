// Fee headroom and TTL check: simulate the sponsored actions on testnet and fail if any fee uses
// more than 60 % of its relay ceiling (packages/relay/src/fee-headroom.ts), or if a contract
// entry the app needs has less than 14 days of TTL left (packages/relay/src/ttl-watch.ts).
//
// Why: on 22 Dec 2026 the 21 Dec contracts made wallet creation cost more than its 0.6 XLM
// ceiling, and the live app refused every new wallet. Testnet fees drift (rent follows the
// network's state size) and jump once a day (the factory's TTL catch-up), so this check runs
// after each deploy (deploy/app/smoke.sh) and on demand (`pnpm check:fees`).
//
// What it does, in order:
// 0. Reads the TTL of every global entry the live app needs: the instance and wasm code of the
//    policy, factory, WebAuthn verifier and USDC contract, and the wallet (kit) code. On 22 Dec
//    the policy had 6 days left and nothing warned. Read only; printed even if 1-3 fail.
// 1. Simulates `factory.deploy` on the configured factory: the exact call the relay sponsors,
//    first, so it sees today's factory TTL state (a catch-up due shows up here).
// 2. Builds a probe hold with throwaway keys funded by friendbot, the way scripts/testnet-e2e
//    does: a test asset ("ARRP"), a factory for it from the deployed factory wasm, the
//    configured arrha-policy, a wallet with one Delegated test key. These setup transactions
//    are paid by the throwaway keys; no Arrha key or fund is used.
//    Simulates the wallet's first send through `execute` (a passkey send, Delegated here).
// 3. Simulates the wallet's first hold approval (a guest's usual case), then submits it as the
//    probe hold; simulates (never submits) a capture and a release on it. All with real
//    signatures, so the wallet's auth and the policy run as they do for users.
// The relay compares the simulated resource fee plus its 100-stroop bid to the ceiling; so
// does this. A passkey wallet's approval costs a few percent more than the Delegated probe's.
// Exit 1 also when an entry has less than 14 days of TTL left.
//
// Ceilings: the relay's code defaults, or ARRHA_FEE_CEILING_*_STROOPS when set (the same env
// the relay reads). Exit 0: all within 60 %. Exit 1: one or more over (named). Exit 2: could
// not measure (RPC, friendbot).
//
// Run: pnpm check:fees
import {
  Address,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  authorizeInvocation,
  buildAuthorizationEntryPreimage,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { randomBytes } from "node:crypto";
import { feeCeilings } from "../../packages/relay/src/config.ts";
import { ttlText, ttlWatch, type TtlLine } from "../../packages/relay/src/ttl-watch.ts";
import {
  type MeasuredAction,
  headroom,
  headroomText,
} from "../../packages/relay/src/fee-headroom.ts";

const RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const POLICY =
  process.env.ARRHA_POLICY_ID ?? "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V";
const FACTORY =
  process.env.ARRHA_FACTORY_ID ?? "CAZIOK6IKD7X6CAIHIDUGI5DLCW44ZKKRNIRI2Q3UVRCC7O4M54UPJID";
const VERIFIER =
  process.env.ARRHA_WEBAUTHN_VERIFIER ?? "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
const USDC =
  process.env.NEXT_PUBLIC_USDC_SAC_ID ??
  process.env.USDC_SAC_ID ??
  "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const KIT_ACCOUNT_WASM_HASH =
  process.env.ARRHA_ACCOUNT_WASM_HASH ??
  "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
const FACTORY_WASM_HASH = "1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8";
const BID = 100; // the relay's inclusion bid, added to the resource fee
const U = 10_000_000n;

const server = new rpc.Server(RPC_URL, { timeout: 30_000 });

function cannot(what: string, e: unknown): never {
  console.error(
    `check:fees could not measure (${what}): ${e instanceof Error ? e.message : String(e)}`,
  );
  process.exit(2);
}

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const addr = (a: string) => Address.fromString(a).toScVal();
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const u32 = (n: number) => xdr.ScVal.scvU32(n);
const map = (entries: [xdr.ScVal, xdr.ScVal][]) =>
  xdr.ScVal.scvMap(entries.map(([key, val]) => new xdr.ScMapEntry({ key, val })));
const delegated = (g: string) => xdr.ScVal.scvVec([sym("Delegated"), addr(g)]);

function invokeOp(
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  auth: xdr.SorobanAuthorizationEntry[] = [],
) {
  return Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(contract).toScAddress(),
        functionName: fn,
        args,
      }),
    ),
    auth,
  });
}

async function build(source: string, op: xdr.Operation) {
  const acc = await server.getAccount(source);
  return new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(op)
    .setTimeout(60)
    .build();
}

/** The fee the relay would offer for this call: simulated resource fee plus its bid. */
async function measure(label: string, source: string, op: xdr.Operation): Promise<number> {
  const sim = await server.simulateTransaction(await build(source, op));
  if (!rpc.Api.isSimulationSuccess(sim)) {
    const err = rpc.Api.isSimulationError(sim) ? sim.error.split("\n")[0] : "no result";
    throw new Error(`${label}: simulation failed: ${err}`);
  }
  return Number(sim.minResourceFee) + BID;
}

async function submit(source: Keypair, op: xdr.Operation, label: string) {
  const prepared = await server.prepareTransaction(await build(source.publicKey(), op));
  prepared.sign(source);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`${label}: send error`);
  const res = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error(`${label}: ${res.status}`);
  return res.returnValue;
}

async function classic(source: Keypair, op: xdr.Operation) {
  const tx = await build(source.publicKey(), op);
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  await server.pollTransaction(sent.hash, { attempts: 30 });
}

/**
 * The call with the wallet's auth signed by `signer` (a Delegated key) on `ruleId`, plus the
 * key's own entry for `__check_auth` (as scripts/testnet-e2e signs it).
 */
async function signedAsAccount(
  feePayer: Keypair,
  account: string,
  signer: Keypair,
  ruleId: number,
  contract: string,
  fn: string,
  args: xdr.ScVal[],
): Promise<xdr.Operation> {
  const sim = await server.simulateTransaction(
    await build(feePayer.publicKey(), invokeOp(contract, fn, args)),
  );
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${fn}: recording simulation failed`);
  const validUntil = (await server.getLatestLedger()).sequence + 100;
  const out: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of sim.result?.auth ?? []) {
    const creds = entry.credentials;
    const ac =
      creds.type === "sorobanCredentialsAddressV2"
        ? creds.addressV2
        : creds.type === "sorobanCredentialsAddress"
          ? creds.address
          : null;
    if (!ac || Address.fromScAddress(ac.address).toString() !== account) {
      out.push(entry);
      continue;
    }
    const payload = hash(buildAuthorizationEntryPreimage(entry, validUntil, PASSPHRASE).toXdr());
    const ruleIds = xdr.ScVal.scvVec([u32(ruleId)]);
    const signed = new xdr.SorobanAddressCredentials({
      address: ac.address,
      nonce: ac.nonce,
      signatureExpirationLedger: validUntil,
      signature: map([
        [sym("context_rule_ids"), ruleIds],
        [
          sym("signers"),
          map([[delegated(signer.publicKey()), xdr.ScVal.scvBytes(Buffer.alloc(0))]]),
        ],
      ]),
    });
    out.push(
      new xdr.SorobanAuthorizationEntry({
        credentials:
          creds.type === "sorobanCredentialsAddressV2"
            ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(signed)
            : xdr.SorobanCredentials.sorobanCredentialsAddress(signed),
        rootInvocation: entry.rootInvocation,
      }),
    );
    const preimage = map([
      [sym("account"), addr(account)],
      [sym("context_rule_ids"), ruleIds],
      [sym("signature_payload"), xdr.ScVal.scvBytes(payload)],
    ]);
    out.push(
      await authorizeInvocation({
        signer,
        validUntilLedgerSeq: validUntil,
        networkPassphrase: PASSPHRASE,
        invocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
            new xdr.InvokeContractArgs({
              contractAddress: Address.fromString(account).toScAddress(),
              functionName: "__check_auth",
              args: [preimage],
            }),
          ),
          subInvocations: [],
        }),
      }),
    );
  }
  return invokeOp(contract, fn, args, out);
}

// 0. TTL of everything the live app needs.
const instanceKey = (id: string) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(id).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
const codeKey = (wasm: string) =>
  xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasm, "hex") }));
let ttlLines: TtlLine[] = [];
try {
  const watched: { name: string; liveUntil: number | null }[] = [];
  const live = async (key: xdr.LedgerKey) =>
    (await server.getLedgerEntries(key)).entries[0] ?? null;
  for (const [name, id] of [
    ["policy", POLICY],
    ["factory", FACTORY],
    ["webauthn verifier", VERIFIER],
    ["USDC contract", USDC],
  ] as const) {
    const inst = await live(instanceKey(id));
    watched.push({ name: `${name} instance`, liveUntil: inst?.liveUntilLedgerSeq ?? null });
    const val = inst?.val.type === "contractData" ? inst.val.contractData.val : null;
    const exe = val?.type === "scvContractInstance" ? val.instance.executable : null;
    if (exe?.type === "contractExecutableWasm") {
      const wasm = Buffer.from(exe.wasmHash.toXdr()).toString("hex");
      const code = await live(codeKey(wasm));
      watched.push({ name: `${name} code`, liveUntil: code?.liveUntilLedgerSeq ?? null });
    }
  }
  const kit = await live(codeKey(KIT_ACCOUNT_WASM_HASH));
  watched.push({ name: "wallet code", liveUntil: kit?.liveUntilLedgerSeq ?? null });
  ttlLines = ttlWatch(watched, (await server.getLatestLedger()).sequence);
  for (const l of ttlLines) console.log(ttlText(l));
} catch (e) {
  cannot("contract TTL", e);
}
const ttlShort = ttlLines.filter((l) => !l.ok);

const fees: Partial<Record<MeasuredAction, number>> = {};

// 1. Wallet creation on the configured factory, before anything below touches its TTL.
const looker = Keypair.random();
await fetch(`https://friendbot.stellar.org?addr=${looker.publicKey()}`).catch((e: unknown) =>
  cannot("friendbot", e),
);
try {
  const passkey = xdr.ScVal.scvVec([
    sym("External"),
    addr(VERIFIER),
    xdr.ScVal.scvBytes(Buffer.concat([Buffer.from([4]), randomBytes(80)])),
  ]);
  fees.createWallet = await measure(
    "createWallet",
    looker.publicKey(),
    invokeOp(FACTORY, "deploy", [xdr.ScVal.scvBytes(randomBytes(32)), xdr.ScVal.scvVec([passkey])]),
  );
} catch (e) {
  cannot("createWallet", e);
}

// 2. A probe hold, set up with throwaway keys.
try {
  const [ops, issuer, payer, merchant] = [
    Keypair.random(),
    Keypair.random(),
    Keypair.random(),
    Keypair.random(),
  ];
  await Promise.all(
    [ops, issuer, payer, merchant].map(async (k) => {
      const r = await fetch(`https://friendbot.stellar.org?addr=${k.publicKey()}`);
      if (!r.ok) throw new Error(`friendbot ${String(r.status)}`);
    }),
  );
  const asset = new Asset("ARRP", issuer.publicKey());
  await submit(ops, Operation.createStellarAssetContract({ asset }), "asset contract").catch(
    () => undefined,
  );
  const token = asset.contractId(PASSPHRASE);
  await classic(merchant, Operation.changeTrust({ asset }));
  const factoryRet = await submit(
    ops,
    Operation.createCustomContract({
      address: Address.fromString(ops.publicKey()),
      wasmHash: Buffer.from(FACTORY_WASM_HASH, "hex"),
      constructorArgs: [
        xdr.ScVal.scvBytes(Buffer.from(KIT_ACCOUNT_WASM_HASH, "hex")),
        addr(POLICY),
        addr(token),
      ],
    }),
    "probe factory",
  );
  if (!factoryRet) throw new Error("probe factory: no address");
  const factory = Address.fromScVal(factoryRet).toString();
  const accountRet = await submit(
    ops,
    invokeOp(factory, "deploy", [
      xdr.ScVal.scvBytes(randomBytes(32)),
      xdr.ScVal.scvVec([delegated(payer.publicKey())]),
    ]),
    "probe wallet",
  );
  if (!accountRet) throw new Error("probe wallet: no address");
  const account = Address.fromScVal(accountRet).toString();
  await submit(issuer, invokeOp(token, "mint", [addr(account), i128(1000n * U)]), "mint");
  // A new wallet's first send: account.execute(token, "transfer", [account, to, amount]).
  fees.execute = await measure(
    "execute",
    ops.publicKey(),
    await signedAsAccount(ops, account, payer, 0, account, "execute", [
      addr(token),
      sym("transfer"),
      xdr.ScVal.scvVec([addr(account), addr(merchant.publicKey()), i128(3n * U)]),
    ]),
  );
  const holdArgs = (m: string, amount: bigint, until: number) => [
    xdr.ScVal.scvVec([sym("CallContract"), addr(token)]),
    xdr.ScVal.scvString("hotel hold"),
    u32(until),
    xdr.ScVal.scvVec([delegated(m)]),
    map([
      [
        addr(POLICY),
        xdr.ScVal.scvVec([
          sym("Hold"),
          map([
            [sym("amount"), i128(amount * U)],
            [sym("merchant"), addr(m)],
            [sym("token"), addr(token)],
          ]),
        ]),
      ],
    ]),
  ];
  const until = (await server.getLatestLedger()).sequence + 2000;
  const holdOp = await signedAsAccount(
    ops,
    account,
    payer,
    0,
    account,
    "add_context_rule",
    holdArgs(merchant.publicKey(), 200n, until),
  );
  // A guest's first hold also creates the policy's records for the wallet: measure that one.
  fees.addHold = await measure("addHold", ops.publicKey(), holdOp);
  const ruleRet = await submit(ops, holdOp, "probe hold");
  const rule: unknown = ruleRet ? scValToNative(ruleRet) : null;
  if (typeof rule !== "object" || rule === null || !("id" in rule) || typeof rule.id !== "number")
    throw new Error("probe hold: no rule id");
  const probeRule = rule.id;

  // 3. Simulated only: a capture and a release.
  fees.capture = await measure(
    "capture",
    ops.publicKey(),
    await signedAsAccount(ops, account, merchant, probeRule, token, "transfer", [
      addr(account),
      addr(merchant.publicKey()),
      i128(140n * U),
    ]),
  );
  fees.release = await measure(
    "release",
    merchant.publicKey(),
    invokeOp(POLICY, "release", [addr(account), u32(probeRule)]),
  );
} catch (e) {
  for (const l of headroom(fees, feeCeilings(ceilingEnv()))) console.log(headroomText(l));
  cannot("probe hold", e);
}

function ceilingEnv() {
  const n = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));
  return {
    ARRHA_FEE_CEILING_STROOPS: n(process.env.ARRHA_FEE_CEILING_STROOPS),
    ARRHA_FEE_CEILING_CREATE_WALLET_STROOPS: n(process.env.ARRHA_FEE_CEILING_CREATE_WALLET_STROOPS),
    ARRHA_FEE_CEILING_ADD_HOLD_STROOPS: n(process.env.ARRHA_FEE_CEILING_ADD_HOLD_STROOPS),
  } as Parameters<typeof feeCeilings>[0];
}

const lines = headroom(fees, feeCeilings(ceilingEnv()));
for (const l of lines) console.log(headroomText(l));
const over = lines.filter((l) => !l.ok);
if (over.length > 0) {
  console.log(`check:fees: ${over.map((l) => l.action).join(", ")} over 60 % of the ceiling`);
}
if (ttlShort.length > 0) {
  console.log(`check:fees: ${ttlShort.map((l) => l.name).join(", ")} under 14 days of TTL`);
}
if (over.length > 0 || ttlShort.length > 0) process.exit(1);
console.log("check:fees: every action within 60 % of its ceiling, every entry 14 days or more");
