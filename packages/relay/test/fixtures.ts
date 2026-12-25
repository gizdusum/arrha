/** Builders for real XDR calls and a scriptable fake network. */
import {
  Account,
  Address,
  Keypair,
  Networks,
  SorobanDataBuilder,
  StrKey,
  hash,
  nativeToScVal,
  rpc,
  xdr,
  type FeeBumpTransaction,
  type Transaction,
} from "@stellar/stellar-sdk";
import { randomBytes } from "node:crypto";
import {
  FACTORY_WASM_HASH,
  KIT_ACCOUNT_WASM_HASH,
  RelayConfigSchema,
  type RelayConfig,
} from "../src/config.ts";
import type {
  PollResult,
  SentTx,
  SendResult,
  SimulationAuthMode,
  StellarNetwork,
} from "../src/network.ts";
import { MemoryRateLimitStore, type RateLimitResult } from "../src/rate-limit.ts";
import { fromUnits, toUnits } from "../src/faucet.ts";
import type { WalletRegistry } from "../src/registry.ts";

export const LATEST = 1_000_000;
export const contract = (): string => StrKey.encodeContract(randomBytes(32));
export const gAddress = (): string => Keypair.random().publicKey();

export function testConfig(over: Partial<RelayConfig> = {}): RelayConfig {
  return RelayConfigSchema.parse({
    rpcUrl: "https://rpc.invalid",
    horizonUrl: "https://horizon.invalid",
    networkPassphrase: Networks.TESTNET,
    policyId: contract(),
    usdcSacId: contract(),
    usdcIssuer: gAddress(),
    accountWasmHash: KIT_ACCOUNT_WASM_HASH,
    webauthnVerifier: contract(),
    factoryId: contract(),
    factoryWasmHash: FACTORY_WASM_HASH,
    feeCeilings: {
      createWallet: 4_500_000,
      addHold: 5_000_000,
      capture: 1_000_000,
      execute: 1_000_000,
      release: 1_000_000,
      removeRule: 1_000_000,
      faucetTransfer: 1_000_000,
    },
    maxAuthLedgers: 1_000,
    maxHoldLedgers: 31 * 17_280,
    trustedProxyHops: 1,
    relayLimits: {
      perWalletPerHour: 5,
      perIpPerHour: 8,
      globalPerHour: 40,
      walletCreationsPerHour: 4,
      failuresPerMinute: 6,
      feeBudgetStroopsPerDay: 10_000_000,
    },
    faucet: {
      amount: "50",
      perIpPerDay: 3,
      totalPerDay: 10,
      maxXlmPerUsdc: "2",
      xlmBudgetPerDay: "1000",
      refillDrips: 4,
    },
    ...over,
  });
}

// ------------------------------------------------------------------ ScVal helpers
export const sym = (s: string): xdr.ScVal => xdr.ScVal.scvSymbol(s);
export const addr = (a: string): xdr.ScVal => Address.fromString(a).toScVal();
export const i128 = (n: bigint): xdr.ScVal => nativeToScVal(n, { type: "i128" });
export const u32 = (n: number): xdr.ScVal => xdr.ScVal.scvU32(n);
export const str = (s: string): xdr.ScVal => xdr.ScVal.scvString(s);
export const vec = (v: xdr.ScVal[]): xdr.ScVal => xdr.ScVal.scvVec(v);
export const map = (entries: [xdr.ScVal, xdr.ScVal][]): xdr.ScVal =>
  xdr.ScVal.scvMap(entries.map(([key, val]) => new xdr.ScMapEntry({ key, val })));
export const delegated = (a: string): xdr.ScVal => vec([sym("Delegated"), addr(a)]);
/** Kit WebAuthn key data: `0x04 || x || y` (65 bytes) then the credential id. */
export const passkeyKeyData = (credentialIdBytes = 16): Buffer =>
  Buffer.concat([Buffer.from([4]), randomBytes(64), randomBytes(credentialIdBytes)]);
export const external = (verifier: string, keyData: Buffer = passkeyKeyData()): xdr.ScVal =>
  vec([sym("External"), addr(verifier), xdr.ScVal.scvBytes(keyData)]);
export const guardParams = (token: string): xdr.ScVal =>
  vec([sym("Guard"), map([[sym("token"), addr(token)]])]);
export const holdParams = (amount: bigint, merchant: string, token: string): xdr.ScVal =>
  vec([
    sym("Hold"),
    map([
      [sym("amount"), i128(amount)],
      [sym("merchant"), addr(merchant)],
      [sym("token"), addr(token)],
    ]),
  ]);

// ------------------------------------------------------------------ auth entries
export interface EntryOptions {
  readonly exp?: number;
  readonly signature?: xdr.ScVal;
  readonly v2?: boolean;
  readonly sub?: xdr.SorobanAuthorizedInvocation[];
}

export function entryFor(
  address: xdr.ScAddress,
  fn: xdr.SorobanAuthorizedFunction,
  opts: EntryOptions = {},
): xdr.SorobanAuthorizationEntry {
  const creds = new xdr.SorobanAddressCredentials({
    address,
    nonce: 7n,
    signatureExpirationLedger: opts.exp ?? LATEST + 720,
    signature: opts.signature ?? xdr.ScVal.scvVoid(),
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials:
      opts.v2 === true
        ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(creds)
        : xdr.SorobanCredentials.sorobanCredentialsAddress(creds),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: fn,
      subInvocations: opts.sub ?? [],
    }),
  });
}

export const entry = (
  address: string,
  fn: xdr.SorobanAuthorizedFunction,
  opts: EntryOptions = {},
): xdr.SorobanAuthorizationEntry => entryFor(Address.fromString(address).toScAddress(), fn, opts);

export function sourceAccountEntry(
  fn: xdr.SorobanAuthorizedFunction,
): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: fn, subInvocations: [] }),
  });
}

export const invokeArgs = (target: string, fn: string, args: xdr.ScVal[]): xdr.InvokeContractArgs =>
  new xdr.InvokeContractArgs({
    contractAddress: Address.fromString(target).toScAddress(),
    functionName: fn,
    args,
  });
export const contractFn = (c: xdr.InvokeContractArgs): xdr.SorobanAuthorizedFunction =>
  xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(c);

/** Smart-account AuthPayload `{context_rule_ids: [ids], signers: {signer: sig}}`. */
export const authPayload = (ruleIds: number[], signers: xdr.ScVal[]): xdr.ScVal =>
  map([
    [sym("context_rule_ids"), vec(ruleIds.map(u32))],
    [sym("signers"), map(signers.map((s) => [s, xdr.ScVal.scvBytes(new Uint8Array())]))],
  ]);

export interface Call {
  readonly func: xdr.HostFunction;
  readonly auth: readonly xdr.SorobanAuthorizationEntry[];
}

/** `target.fn(args)` with one address-credential entry for `signer` authorizing exactly that call. */
export function invoke(
  target: string,
  fn: string,
  args: xdr.ScVal[],
  signer: string,
  opts: EntryOptions = {},
): Call {
  const c = invokeArgs(target, fn, args);
  return {
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(c),
    auth: [entry(signer, contractFn(c), opts)],
  };
}

/** The kit's shared, sign-only default deployer (the path the relay no longer sponsors). */
export const KIT_SHARED_DEPLOYER = Keypair.fromRawEd25519Seed(
  hash(Buffer.from("openzeppelin-smart-account-kit")),
).publicKey();

/**
 * Kit-style wallet deployment through the shared deployer: CreateContractV2 of the kit wasm
 * with the guard, plus the deployer's auth entry. Exactly what the relay used to sponsor.
 */
export function kitCreateWallet(cfg: RelayConfig): Call {
  const args = new xdr.CreateContractArgsV2({
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new xdr.ContractIdPreimageFromAddress({
        address: Address.fromString(KIT_SHARED_DEPLOYER).toScAddress(),
        salt: randomBytes(32),
      }),
    ),
    executable: xdr.ContractExecutable.contractExecutableWasm(
      Buffer.from(cfg.accountWasmHash, "hex"),
    ),
    constructorArgs: [
      vec([external(cfg.webauthnVerifier)]),
      map([[addr(cfg.policyId), guardParams(cfg.usdcSacId)]]),
    ],
  });
  const fn =
    xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(args);
  return {
    func: xdr.HostFunction.hostFunctionTypeCreateContractV2(args),
    auth: [entry(KIT_SHARED_DEPLOYER, fn)],
  };
}

export interface WalletOptions {
  readonly fn?: string;
  readonly salt?: xdr.ScVal;
  readonly signers?: xdr.ScVal[];
  readonly extraArg?: xdr.ScVal;
  /** Auth entries to attach (the factory needs none). */
  readonly auth?: readonly xdr.SorobanAuthorizationEntry[];
}

/** `factory.deploy(salt, [passkey])`, no auth entries: how Arrha wallets are created. */
export function createWallet(cfg: RelayConfig, o: WalletOptions = {}): Call {
  const args = [
    o.salt ?? xdr.ScVal.scvBytes(randomBytes(32)),
    vec(o.signers ?? [external(cfg.webauthnVerifier)]),
    ...(o.extraArg ? [o.extraArg] : []),
  ];
  return {
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(
      invokeArgs(cfg.factoryId, o.fn ?? "deploy", args),
    ),
    auth: o.auth ?? [],
  };
}

export interface HoldRuleOptions {
  readonly ctxType?: xdr.ScVal;
  readonly name?: xdr.ScVal;
  readonly validUntil?: xdr.ScVal;
  readonly signers?: xdr.ScVal[];
  readonly policies?: xdr.ScVal;
  readonly merchant?: string;
  readonly amount?: bigint;
  readonly extraArg?: boolean;
}

export function addHoldRule(cfg: RelayConfig, account: string, o: HoldRuleOptions = {}): Call {
  const merchant = o.merchant ?? gAddress();
  return invoke(
    account,
    "add_context_rule",
    [
      o.ctxType ?? vec([sym("CallContract"), addr(cfg.usdcSacId)]),
      o.name ?? str("hotel hold"),
      o.validUntil ?? u32(LATEST + 2_000),
      vec(o.signers ?? [delegated(merchant)]),
      o.policies ??
        map([[addr(cfg.policyId), holdParams(o.amount ?? 200_0000000n, merchant, cfg.usdcSacId)]]),
      ...(o.extraArg === true ? [u32(0)] : []),
    ],
    account,
    { signature: authPayload([0], [external(cfg.webauthnVerifier)]) },
  );
}

export interface CaptureOptions {
  readonly ruleIds?: number[];
  readonly signer?: string;
  readonly amount?: bigint;
  readonly to?: string;
  readonly signature?: xdr.ScVal;
}

/**
 * Merchant capture: `usdc.transfer(account, merchant, amount)`; the account entry is signed by
 * `Delegated(merchant)` on one rule (V2 credentials), plus the merchant's `__check_auth` entry.
 */
export function capture(
  cfg: RelayConfig,
  account: string,
  merchant: string,
  o: CaptureOptions = {},
): Call {
  const c = invokeArgs(cfg.usdcSacId, "transfer", [
    addr(account),
    addr(o.to ?? merchant),
    i128(o.amount ?? 140_0000000n),
  ]);
  const accountEntry = entry(account, contractFn(c), {
    signature: o.signature ?? authPayload(o.ruleIds ?? [3], [delegated(o.signer ?? merchant)]),
    v2: true,
  });
  const checkAuth = invokeArgs(account, "__check_auth", [
    map([[sym("signature_payload"), xdr.ScVal.scvBytes(randomBytes(32))]]),
  ]);
  return {
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(c),
    auth: [accountEntry, entry(o.signer ?? merchant, contractFn(checkAuth))],
  };
}

export function executeTransfer(
  cfg: RelayConfig,
  account: string,
  to: string,
  o: { amount?: bigint; token?: string; fn?: string; from?: string } = {},
): Call {
  return invoke(
    account,
    "execute",
    [
      addr(o.token ?? cfg.usdcSacId),
      sym(o.fn ?? "transfer"),
      vec([addr(o.from ?? account), addr(to), i128(o.amount ?? 10_0000000n)]),
    ],
    account,
  );
}

export const release = (cfg: RelayConfig, account: string, merchant: string, ruleId = 3): Call =>
  invoke(cfg.policyId, "release", [addr(account), u32(ruleId)], merchant);

export const removeRule = (account: string, ruleId = 3): Call =>
  invoke(account, "remove_context_rule", [u32(ruleId)], account);

export const toBody = (c: Call): { func: string; auth: string[] } => ({
  func: c.func.toXdr("base64"),
  auth: c.auth.map((a) => a.toXdr("base64")),
});

// ------------------------------------------------------------------ fake network

export interface FakeHold {
  readonly merchant: string;
  readonly token: string;
  /**
   * Default `active`: 200 authorized, nothing captured, 100 ledgers left. `partial`: 50
   * captured, still active. `lastLedger`: `valid_until` is the latest ledger (still active).
   */
  readonly state?: "active" | "partial" | "lastLedger" | "captured" | "released" | "expired";
}

/** A scriptable {@link StellarNetwork}: set a field, then exercise the code under test. */
export class FakeNetwork implements StellarNetwork {
  latest = LATEST;
  latestFails = false;
  wasm = new Map<string, string>();
  /** What the factory's `config()` returns. */
  factoryPins: { wasm: string; policy: string; token: string };
  /** Wallets the factory vouches for (`is_arrha_account`). */
  arrha = new Set<string>();
  holds = new Map<string, FakeHold>();
  /** Every contract function read, in order. */
  readonly reads: string[] = [];
  /** Raw return value for every `read`, overriding the policy model. */
  readOverride: xdr.ScVal | null = null;
  /** Test-USDC balance of each wallet, read through the SAC's `balance` (faucet top-up). */
  readonly walletUsdc = new Map<string, bigint>();
  /** The SAC `balance` read fails (RPC down for that call only). */
  balanceFails = false;
  minResourceFee = "50000";
  simError: string | null = null;
  simRestore = false;
  /** Entries of the footprint the simulation found archived (restored by the call itself). */
  simArchived: number[] = [];
  readFails = false;
  sendStatus: SendResult["status"] = "PENDING";
  /** Answers for the next sends, before `sendStatus` applies again. */
  readonly sendScript: (SendResult["status"] | "txBadSeq")[] = [];
  pollStatus: PollResult["status"] = "SUCCESS";
  usdcBalance: string | null = null;
  /** XLM per USDC the order book asks (null: no liquidity). Testnet quoted ~0.44 on 17 Dec. */
  dexPrice: string | null = "0.44";
  readonly quotes: string[] = [];
  /** While set, `poll` waits for it: transactions stay in flight, as on a real network. */
  pollGate: Promise<void> | null = null;
  readonly sent: (Transaction | FeeBumpTransaction)[] = [];
  readonly simulated: Transaction[] = [];
  readonly simModes: SimulationAuthMode[] = [];
  /** The sponsor's sequence as RPC reports it: it moves only when a transaction is included. */
  private seq = 100n;
  /** Highest sequence accepted into the mempool (what the next one must follow). */
  private accepted = 100n;
  private readonly inFlight = new Map<string, bigint>();
  private readonly cfg: RelayConfig;

  constructor(cfg: RelayConfig) {
    this.cfg = cfg;
    this.wasm.set(cfg.factoryId, cfg.factoryWasmHash);
    this.factoryPins = { wasm: cfg.accountWasmHash, policy: cfg.policyId, token: cfg.usdcSacId };
  }

  /** Register an Arrha wallet: kit wasm, deployed by the factory. */
  wallet(account: string = contract()): string {
    this.wasm.set(account, this.cfg.accountWasmHash);
    this.arrha.add(account);
    return account;
  }

  hold(account: string, ruleId: number, merchant: string, token = this.cfg.usdcSacId): void {
    this.holds.set(`${account}:${String(ruleId)}`, { merchant, token });
  }

  /** `remove_context_rule` the relay allows: a closed hold's rule on an Arrha wallet. */
  removal(account: string = this.wallet(), ruleId = 3): Call {
    this.closedHold(account, ruleId);
    return removeRule(account, ruleId);
  }

  /** A hold that is over, so its rule may be removed (`removeRule`). */
  closedHold(
    account: string,
    ruleId = 3,
    state: NonNullable<FakeHold["state"]> = "released",
    token = this.cfg.usdcSacId,
  ): void {
    this.holds.set(`${account}:${String(ruleId)}`, { merchant: gAddress(), token, state });
  }

  latestLedger(): Promise<number> {
    return this.latestFails ? Promise.reject(new Error("rpc down")) : Promise.resolve(this.latest);
  }

  getAccount(a: string): Promise<Account> {
    return Promise.resolve(new Account(a, this.seq.toString()));
  }

  simulate(
    tx: Transaction,
    mode: SimulationAuthMode,
  ): Promise<rpc.Api.SimulateTransactionResponse> {
    this.simulated.push(tx);
    this.simModes.push(mode);
    const built = new SorobanDataBuilder().setResourceFee(BigInt(this.minResourceFee)).build();
    const data = new xdr.SorobanTransactionData({
      ext:
        this.simArchived.length === 0
          ? xdr.SorobanTransactionDataExt.v0()
          : xdr.SorobanTransactionDataExt.resourceExt(
              new xdr.SorobanResourcesExtV0({ archivedSorobanEntries: this.simArchived }),
            ),
      resources: built.resources,
      resourceFee: built.resourceFee,
    }).toXdr("base64");
    const base: rpc.Api.RawSimulateTransactionResponse = {
      id: "1",
      latestLedger: this.latest,
      events: [],
    };
    const raw: rpc.Api.RawSimulateTransactionResponse =
      this.simError !== null
        ? { ...base, error: this.simError }
        : {
            ...base,
            transactionData: data,
            minResourceFee: this.minResourceFee,
            results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXdr("base64") }],
            ...(this.simRestore
              ? { restorePreamble: { minResourceFee: "100", transactionData: data } }
              : {}),
          };
    return Promise.resolve(rpc.parseRawSimulation(raw));
  }

  /** Like stellar-core: a transaction must use exactly the next sequence after the last accepted one. */
  send(tx: Transaction | FeeBumpTransaction): Promise<SendResult> {
    this.sent.push(tx);
    const hash = Buffer.from(tx.hash()).toString("hex");
    const status = this.sendScript.shift() ?? this.sendStatus;
    if (status === "txBadSeq") return Promise.resolve({ hash, status: "ERROR", error: status });
    if (status !== "PENDING") return Promise.resolve({ hash, status });
    const seq = "sequence" in tx ? BigInt(tx.sequence) : this.accepted + 1n;
    if (seq !== this.accepted + 1n) {
      return Promise.resolve({ hash, status: "ERROR", error: "txBadSeq" });
    }
    this.accepted = seq;
    this.inFlight.set(hash, seq);
    return Promise.resolve({ hash, status: "PENDING" });
  }

  /**
   * Settle every transaction still in flight after its time bound: `landed` ones consume
   * their sequence numbers, dropped ones leave the mempool (the next one reuses the number).
   */
  settleInFlight(landed: boolean): void {
    for (const seq of this.inFlight.values()) if (landed && seq > this.seq) this.seq = seq;
    if (!landed) this.accepted = this.seq;
    this.inFlight.clear();
  }

  /** Inclusion (success or failure) consumes the sequence number. */
  async poll(hash: string): Promise<PollResult> {
    if (this.pollGate) await this.pollGate;
    const seq = this.inFlight.get(hash);
    if (seq !== undefined && this.pollStatus !== "NOT_FOUND" && seq > this.seq) this.seq = seq;
    return this.pollStatus === "NOT_FOUND"
      ? { status: "NOT_FOUND" }
      : { status: this.pollStatus, ledger: this.latest };
  }

  /** What `overtaken` answers. */
  gone = false;
  readonly overtakenAsked: SentTx[] = [];
  overtaken(tx: SentTx): Promise<number | null> {
    this.overtakenAsked.push(tx);
    return Promise.resolve(this.gone ? this.latest : null);
  }

  /** The ledger of the node that answers `contractAsOf`; null: up to date. */
  nodeLedger: number | null = null;
  async contractAsOf(c: string): Promise<{ wasmHash: string | null; ledger: number }> {
    return { wasmHash: await this.contractWasmHash(c), ledger: this.nodeLedger ?? this.latest };
  }

  contractWasmHash(c: string): Promise<string | null> {
    return Promise.resolve(this.wasm.get(c) ?? null);
  }

  read(_source: string, target: string, fn: string, args: xdr.ScVal[]): Promise<xdr.ScVal> {
    this.reads.push(fn);
    if (this.readFails) return Promise.reject(new Error("rpc down"));
    if (this.readOverride !== null) return Promise.resolve(this.readOverride);
    if (fn === "config" && target === this.cfg.factoryId) {
      return Promise.resolve(
        map([
          [sym("account_wasm_hash"), xdr.ScVal.scvBytes(Buffer.from(this.factoryPins.wasm, "hex"))],
          [sym("policy"), addr(this.factoryPins.policy)],
          [sym("token"), addr(this.factoryPins.token)],
        ]),
      );
    }
    const [accountArg, ruleArg] = args;
    if (accountArg === undefined) return Promise.reject(new Error("no account"));
    const account = Address.fromScVal(accountArg).toString();
    if (fn === "balance" && target === this.cfg.usdcSacId) {
      if (this.balanceFails) return Promise.reject(new Error("rpc down"));
      // Unset: plenty (1000), as after a drip; a test sets a low balance to get a top-up.
      return Promise.resolve(i128(this.walletUsdc.get(account) ?? 10_000_000_000n));
    }
    if (fn === "is_arrha_account") {
      if (target !== this.cfg.factoryId) return Promise.reject(new Error("not the factory"));
      return Promise.resolve(xdr.ScVal.scvBool(this.arrha.has(account)));
    }
    if (fn === "get_hold") {
      if (target !== this.cfg.policyId) return Promise.reject(new Error("not the policy"));
      const id = ruleArg?.type === "scvU32" ? ruleArg.u32 : -1;
      const h = this.holds.get(`${account}:${String(id)}`);
      if (h === undefined) return Promise.resolve(xdr.ScVal.scvVoid());
      return Promise.resolve(
        map([
          [sym("authorized"), i128(200n)],
          [sym("captured"), i128(h.state === "captured" ? 200n : h.state === "partial" ? 50n : 0n)],
          [sym("merchant"), addr(h.merchant)],
          [sym("released"), xdr.ScVal.scvBool(h.state === "released")],
          [sym("rule_id"), u32(id)],
          [sym("token"), addr(h.token)],
          [
            sym("valid_until"),
            u32(
              h.state === "expired"
                ? this.latest - 1
                : h.state === "lastLedger"
                  ? this.latest
                  : this.latest + 100,
            ),
          ],
        ]),
      );
    }
    return Promise.reject(new Error(`unexpected read ${fn}`));
  }

  classicBalance(): Promise<string | null> {
    return Promise.resolve(this.usdcBalance);
  }

  quoteXlm(_asset: unknown, amount: string): Promise<string | null> {
    this.quotes.push(amount);
    if (this.dexPrice === null) return Promise.resolve(null);
    return Promise.resolve(fromUnits((toUnits(amount) * toUnits(this.dexPrice)) / 10_000_000n));
  }
}

/** Record `account` as deployed through the relay (what a confirmed `createWallet` does). */
export async function markCreated(registry: WalletRegistry, account: string): Promise<string> {
  await registry.add(account);
  return account;
}

/** A rate-limit store whose storage is broken (to prove the handler's last-resort catch). */
export class BrokenRateLimitStore extends MemoryRateLimitStore {
  override hit(): Promise<RateLimitResult> {
    return Promise.reject(new Error("storage down"));
  }
}
