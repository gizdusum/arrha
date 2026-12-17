import {
  Account,
  Address,
  Keypair,
  Networks,
  SorobanDataBuilder,
  StrKey,
  nativeToScVal,
  rpc,
  xdr,
  type Asset,
  type FeeBumpTransaction,
  type Transaction,
} from "@stellar/stellar-sdk";
import { randomBytes } from "node:crypto";
import { RelayConfigSchema, type RelayConfig, KIT_ACCOUNT_WASM_HASH } from "../src/config.ts";
import type { PollResult, SendResult, StellarNetwork } from "../src/network.ts";

export const LATEST = 1_000_000;
export const contract = () => StrKey.encodeContract(randomBytes(32));
export const gAddress = () => Keypair.random().publicKey();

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
    deployer: gAddress(),
    feeCeilingStroops: 1_000_000,
    maxAuthLedgers: 1_000,
    maxHoldLedgers: 31 * 17_280,
    relayLimits: { perWalletPerHour: 5, perIpPerHour: 8 },
    faucet: { amount: "50", perIpPerDay: 3, totalPerDay: 10, maxXlmPerRefill: "500", refillDrips: 4 },
    ...over,
  });
}

// ------------------------------------------------------------------ ScVal helpers
export const sym = (s: string) => xdr.ScVal.scvSymbol(s);
export const addr = (a: string) => Address.fromString(a).toScVal();
export const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
export const u32 = (n: number) => xdr.ScVal.scvU32(n);
export const str = (s: string) => xdr.ScVal.scvString(s);
export const vec = (v: xdr.ScVal[]) => xdr.ScVal.scvVec(v);
export const map = (entries: [xdr.ScVal, xdr.ScVal][]) =>
  xdr.ScVal.scvMap(entries.map(([key, val]) => new xdr.ScMapEntry({ key, val })));
export const delegated = (a: string) => vec([sym("Delegated"), addr(a)]);
export const external = (verifier: string) => vec([sym("External"), addr(verifier), xdr.ScVal.scvBytes(randomBytes(65))]);
export const guardParams = (token: string) => vec([sym("Guard"), map([[sym("token"), addr(token)]])]);
export const holdParams = (amount: bigint, merchant: string, token: string) =>
  vec([
    sym("Hold"),
    map([
      [sym("amount"), i128(amount)],
      [sym("merchant"), addr(merchant)],
      [sym("token"), addr(token)],
    ]),
  ]);

// ------------------------------------------------------------------ auth entries
export function entry(
  address: string,
  fn: xdr.SorobanAuthorizedFunction,
  opts: { exp?: number; signature?: xdr.ScVal; v2?: boolean; sub?: xdr.SorobanAuthorizedInvocation[] } = {},
): xdr.SorobanAuthorizationEntry {
  const creds = new xdr.SorobanAddressCredentials({
    address: Address.fromString(address).toScAddress(),
    nonce: 7n,
    signatureExpirationLedger: opts.exp ?? LATEST + 720,
    signature: opts.signature ?? xdr.ScVal.scvVoid(),
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials: opts.v2
      ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(creds)
      : xdr.SorobanCredentials.sorobanCredentialsAddress(creds),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: fn, subInvocations: opts.sub ?? [] }),
  });
}

export function sourceAccountEntry(fn: xdr.SorobanAuthorizedFunction) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: fn, subInvocations: [] }),
  });
}

export const invokeArgs = (target: string, fn: string, args: xdr.ScVal[]) =>
  new xdr.InvokeContractArgs({ contractAddress: Address.fromString(target).toScAddress(), functionName: fn, args });
export const contractFn = (c: xdr.InvokeContractArgs) => xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(c);

/** Smart-account AuthPayload {context_rule_ids: [ruleIds], signers: {signer: sig}}. */
export const authPayload = (ruleIds: number[], signers: xdr.ScVal[]) =>
  map([
    [sym("context_rule_ids"), vec(ruleIds.map(u32))],
    [sym("signers"), map(signers.map((s) => [s, xdr.ScVal.scvBytes(new Uint8Array())]))],
  ]);

export interface Call {
  func: xdr.HostFunction;
  auth: xdr.SorobanAuthorizationEntry[];
}

/** Call `target.fn(args)` with one address-credential entry for `signerAddress` authorizing the call. */
export function invoke(
  target: string,
  fn: string,
  args: xdr.ScVal[],
  signerAddress: string,
  opts: Parameters<typeof entry>[2] = {},
): Call {
  const c = invokeArgs(target, fn, args);
  return { func: xdr.HostFunction.hostFunctionTypeInvokeContract(c), auth: [entry(signerAddress, contractFn(c), opts)] };
}

export function createWallet(
  cfg: RelayConfig,
  o: {
    wasm?: string;
    signers?: xdr.ScVal[];
    policies?: xdr.ScVal;
    deployer?: string;
    authDeployer?: string;
    authArgs?: xdr.CreateContractArgsV2;
    ctorExtra?: xdr.ScVal[];
  } = {},
): Call {
  const deployer = o.deployer ?? cfg.deployer;
  const args = new xdr.CreateContractArgsV2({
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new xdr.ContractIdPreimageFromAddress({ address: Address.fromString(deployer).toScAddress(), salt: randomBytes(32) }),
    ),
    executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(o.wasm ?? cfg.accountWasmHash, "hex")),
    constructorArgs: [
      vec(o.signers ?? [external(cfg.webauthnVerifier)]),
      o.policies ?? map([[addr(cfg.policyId), guardParams(cfg.usdcSacId)]]),
      ...(o.ctorExtra ?? []),
    ],
  });
  const fn = xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(o.authArgs ?? args);
  return {
    func: xdr.HostFunction.hostFunctionTypeCreateContractV2(args),
    auth: [entry(o.authDeployer ?? deployer, fn)],
  };
}

export function addHoldRule(
  cfg: RelayConfig,
  account: string,
  o: {
    ctxType?: xdr.ScVal;
    validUntil?: xdr.ScVal;
    signers?: xdr.ScVal[];
    policies?: xdr.ScVal;
    merchant?: string;
    amount?: bigint;
  } = {},
): Call {
  const merchant = o.merchant ?? gAddress();
  return invoke(
    account,
    "add_context_rule",
    [
      o.ctxType ?? vec([sym("CallContract"), addr(cfg.usdcSacId)]),
      str("hotel hold"),
      o.validUntil ?? u32(LATEST + 2_000),
      vec(o.signers ?? [delegated(merchant)]),
      o.policies ?? map([[addr(cfg.policyId), holdParams(o.amount ?? 200_0000000n, merchant, cfg.usdcSacId)]]),
    ],
    account,
    { signature: authPayload([0], [external(cfg.webauthnVerifier)]) },
  );
}

/** Merchant capture: usdc.transfer(account, merchant, amount) with the account entry signed by Delegated(merchant) on rule `ruleId`, plus the merchant's __check_auth entry. */
export function capture(
  cfg: RelayConfig,
  account: string,
  merchant: string,
  o: { ruleIds?: number[]; signer?: string; amount?: bigint; to?: string } = {},
): Call {
  const c = invokeArgs(cfg.usdcSacId, "transfer", [addr(account), addr(o.to ?? merchant), i128(o.amount ?? 140_0000000n)]);
  const accountEntry = entry(account, contractFn(c), {
    signature: authPayload(o.ruleIds ?? [3], [delegated(o.signer ?? merchant)]),
    v2: true,
  });
  const checkAuth = invokeArgs(account, "__check_auth", [map([[sym("signature_payload"), xdr.ScVal.scvBytes(randomBytes(32))]])]);
  return {
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(c),
    auth: [accountEntry, entry(o.signer ?? merchant, contractFn(checkAuth))],
  };
}

export const executeTransfer = (cfg: RelayConfig, account: string, to: string, amount = 10_0000000n, token = cfg.usdcSacId, fn = "transfer") =>
  invoke(account, "execute", [addr(token), sym(fn), vec([addr(account), addr(to), i128(amount)])], account);

export const release = (cfg: RelayConfig, account: string, merchant: string, ruleId = 3) =>
  invoke(cfg.policyId, "release", [addr(account), u32(ruleId)], merchant);

export const removeRule = (account: string, ruleId = 3) => invoke(account, "remove_context_rule", [u32(ruleId)], account);

export const toBody = (c: Call) => ({ func: c.func.toXdr("base64"), auth: c.auth.map((a) => a.toXdr("base64")) });

// ------------------------------------------------------------------ fake network

export interface FakeHold {
  merchant: string;
  token: string;
}

export class FakeNetwork implements StellarNetwork {
  latest = LATEST;
  wasm = new Map<string, string>();
  guarded = new Map<string, string>();
  holds = new Map<string, FakeHold>();
  minResourceFee = "50000";
  simError: string | null = null;
  readFails = false;
  sendStatus: SendResult["status"] = "PENDING";
  pollStatus: PollResult["status"] = "SUCCESS";
  usdcBalance: string | null = null;
  sent: (Transaction | FeeBumpTransaction)[] = [];
  simulated: Transaction[] = [];
  simModes: string[] = [];
  private seq = 100n;
  private readonly cfg: RelayConfig;

  constructor(cfg: RelayConfig) {
    this.cfg = cfg;
  }

  /** Register a guarded Arrha wallet. */
  wallet(account: string = contract()): string {
    this.wasm.set(account, this.cfg.accountWasmHash);
    this.guarded.set(account, this.cfg.usdcSacId);
    return account;
  }

  hold(account: string, ruleId: number, merchant: string, token = this.cfg.usdcSacId) {
    this.holds.set(`${account}:${ruleId}`, { merchant, token });
  }

  async latestLedger() {
    return this.latest;
  }
  async getAccount(a: string) {
    return new Account(a, (this.seq++).toString());
  }
  async simulate(tx: Transaction, mode: "enforce" | "record" = "enforce"): Promise<rpc.Api.SimulateTransactionResponse> {
    this.simulated.push(tx);
    this.simModes.push(mode);
    if (this.simError) {
      return rpc.parseRawSimulation({ id: "1", latestLedger: this.latest, error: this.simError, events: [], _parsed: false } as never);
    }
    return rpc.parseRawSimulation({
      id: "1",
      latestLedger: this.latest,
      transactionData: new SorobanDataBuilder().setResourceFee(BigInt(this.minResourceFee)).build().toXdr("base64"),
      minResourceFee: this.minResourceFee,
      results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXdr("base64") }],
      events: [],
      _parsed: false,
    } as never);
  }
  async send(tx: Transaction | FeeBumpTransaction): Promise<SendResult> {
    this.sent.push(tx);
    return { hash: Buffer.from(tx.hash()).toString("hex"), status: this.sendStatus };
  }
  async poll(): Promise<PollResult> {
    return { status: this.pollStatus };
  }
  async contractWasmHash(c: string) {
    return this.wasm.get(c) ?? null;
  }
  async read(_source: string, _contract: string, fn: string, args: xdr.ScVal[]): Promise<xdr.ScVal> {
    if (this.readFails) throw new Error("rpc down");
    const account = Address.fromScVal(args[0]!).toString();
    if (fn === "guarded_token") {
      const t = this.guarded.get(account);
      return t ? addr(t) : xdr.ScVal.scvVoid();
    }
    if (fn === "get_hold") {
      const id = args[1]!.type === "scvU32" ? args[1]!.u32 : -1;
      const h = this.holds.get(`${account}:${id}`);
      if (!h) return xdr.ScVal.scvVoid();
      return map([
        [sym("authorized"), i128(200n)],
        [sym("captured"), i128(0n)],
        [sym("merchant"), addr(h.merchant)],
        [sym("released"), xdr.ScVal.scvBool(false)],
        [sym("rule_id"), u32(id)],
        [sym("token"), addr(h.token)],
        [sym("valid_until"), u32(this.latest + 100)],
      ]);
    }
    throw new Error(`unexpected read ${fn}`);
  }
  async classicBalance(_a: string, _asset: Asset) {
    return this.usdcBalance;
  }
}
