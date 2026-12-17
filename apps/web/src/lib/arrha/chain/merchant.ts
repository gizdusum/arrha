/**
 * Merchant-side calls: capture (`token.transfer(account → merchant)` under the hold rule) and
 * release (`policy.release(account, rule_id)`). The merchant is a G-address `Delegated`
 * signer; the relay pays the fee. Built from simulation, then signed by the merchant.
 *
 * Capture auth, as the kit account expects it (see `invokeAsAccount` in
 * scripts/testnet-e2e/testnet-e2e.ts, proven on testnet):
 * 1. The account's own entry from simulation, with `AuthPayload { context_rule_ids: [rule],
 *    signers: { Delegated(merchant): "" } }` as its signature.
 * 2. A merchant entry authorizing `account.__check_auth(AuthDigestPreimage)`, which the
 *    account requires from a Delegated signer (simulation cannot produce it).
 * Handles V1 and Protocol 30 V2 address credentials.
 */
import {
  Account,
  Address,
  Asset,
  Keypair,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  buildAuthorizationEntryPreimage,
  hash,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import type { MerchantSigner } from "../types.ts";
import { i128 } from "./encoding.ts";
import { ChainError } from "./errors.ts";
import { READ_SOURCE, type ChainReader } from "./reader.ts";

/** How long merchant signatures stay valid. The relay allows (latest + 5, latest + 1000]. */
const AUTH_LEDGERS = 100;

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const addr = (a: string) => Address.fromString(a).toScVal();
const map = (entries: [xdr.ScVal, xdr.ScVal][]) =>
  xdr.ScVal.scvMap(entries.map(([key, val]) => new xdr.ScMapEntry({ key, val })));

/** A merchant signer backed by a local testnet key. */
export function keypairMerchantSigner(kp: Keypair, networkPassphrase: string): MerchantSigner {
  return {
    address: kp.publicKey(),
    async signAuthEntry(entryB64: string): Promise<string> {
      const entry = xdr.SorobanAuthorizationEntry.fromXdr(entryB64, "base64");
      const creds = addressCredentials(entry.credentials);
      if (!creds) throw new ChainError("WRONG_SIGNER", "Only address credentials can be signed");
      const signer = Address.fromScAddress(creds.address).toString();
      if (signer !== kp.publicKey())
        throw new ChainError("WRONG_SIGNER", "This entry is for another signer");
      const signed = await authorizeEntry(
        entry,
        kp,
        creds.signatureExpirationLedger,
        networkPassphrase,
      );
      return signed.toXdr("base64");
    },
  };
}

function addressCredentials(c: xdr.SorobanCredentials): xdr.SorobanAddressCredentials | null {
  switch (c.type) {
    case "sorobanCredentialsAddress":
      return c.address;
    case "sorobanCredentialsAddressV2":
      return c.addressV2;
    case "sorobanCredentialsAddressWithDelegates":
      return c.addressWithDelegates.addressCredentials;
    case "sorobanCredentialsSourceAccount":
      return null;
  }
}

function withCredentials(
  original: xdr.SorobanCredentials,
  creds: xdr.SorobanAddressCredentials,
): xdr.SorobanCredentials {
  return original.type === "sorobanCredentialsAddressV2"
    ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(creds)
    : xdr.SorobanCredentials.sorobanCredentialsAddress(creds);
}

function randomNonce(): xdr.Int64 {
  const b = crypto.getRandomValues(new Uint8Array(8));
  let n = 0n;
  for (const x of b) n = (n << 8n) | BigInt(x);
  return xdr.Int64.fromString(BigInt.asIntN(64, n).toString());
}

/** A host function plus signed auth entries, base64, ready for the relay. */
export interface SignedCall {
  func: string;
  auth: string[];
}

export class MerchantCalls {
  private readonly reader: ChainReader;

  constructor(reader: ChainReader) {
    this.reader = reader;
  }

  private get passphrase() {
    return this.reader.cfg.networkPassphrase;
  }

  /** Simulates `contract.fn(args)` in recording mode; returns the func and auth to sign. */
  private async simulate(
    contract: string,
    fn: string,
    args: xdr.ScVal[],
  ): Promise<{ func: xdr.HostFunction; auth: xdr.SorobanAuthorizationEntry[] }> {
    const op = Operation.invokeContractFunction({ contract, function: fn, args });
    const tx = new TransactionBuilder(new Account(READ_SOURCE, "0"), {
      fee: "100",
      networkPassphrase: this.passphrase,
    })
      .addOperation(op)
      .setTimeout(60)
      .build();
    const sim = await this.reader.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim))
      throw new ChainError("SIMULATION_FAILED", sim.error.split("\n")[0] ?? sim.error);
    const body = op.body;
    if (body.type !== "invokeHostFunction")
      throw new ChainError("UNEXPECTED_SHAPE", "Unexpected operation in the simulated call");
    return { func: body.invokeHostFunctionOp.hostFunction, auth: sim.result?.auth ?? [] };
  }

  /** Merchant capture of `amount` from the hold on `ruleId` of `account`. */
  async capture(
    signer: MerchantSigner,
    account: string,
    ruleId: number,
    amount: bigint,
  ): Promise<SignedCall> {
    const { token } = this.reader.cfg;
    const { func, auth } = await this.simulate(token, "transfer", [
      addr(account),
      addr(signer.address),
      i128(amount),
    ]);
    const validUntil = (await this.reader.latestLedger()) + AUTH_LEDGERS;
    const out: string[] = [];
    let accountSeen = false;
    for (const entry of auth) {
      const creds = addressCredentials(entry.credentials);
      if (!creds || Address.fromScAddress(creds.address).toString() !== account) {
        throw new ChainError(
          "UNEXPECTED_SHAPE",
          "Capture needs only the payer account's authorization",
        );
      }
      accountSeen = true;
      const payloadHash = hash(
        buildAuthorizationEntryPreimage(entry, validUntil, this.passphrase).toXdr(),
      );
      const ruleIds = xdr.ScVal.scvVec([xdr.ScVal.scvU32(ruleId)]);
      const delegated = xdr.ScVal.scvVec([sym("Delegated"), addr(signer.address)]);
      const signed = new xdr.SorobanAddressCredentials({
        address: creds.address,
        nonce: creds.nonce,
        signatureExpirationLedger: validUntil,
        signature: map([
          [sym("context_rule_ids"), ruleIds],
          [sym("signers"), map([[delegated, xdr.ScVal.scvBytes(new Uint8Array())]])],
        ]),
      });
      out.push(
        new xdr.SorobanAuthorizationEntry({
          credentials: withCredentials(entry.credentials, signed),
          rootInvocation: entry.rootInvocation,
        }).toXdr("base64"),
      );
      // The merchant's own entry for the account's __check_auth digest.
      const digest = map([
        [sym("account"), addr(account)],
        [sym("context_rule_ids"), ruleIds],
        [sym("signature_payload"), xdr.ScVal.scvBytes(payloadHash)],
      ]);
      const checkAuth = new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
          new xdr.SorobanAddressCredentials({
            address: Address.fromString(signer.address).toScAddress(),
            nonce: randomNonce(),
            signatureExpirationLedger: validUntil,
            signature: xdr.ScVal.scvVoid(),
          }),
        ),
        rootInvocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
            new xdr.InvokeContractArgs({
              contractAddress: Address.fromString(account).toScAddress(),
              functionName: "__check_auth",
              args: [digest],
            }),
          ),
          subInvocations: [],
        }),
      });
      out.push(await signer.signAuthEntry(checkAuth.toXdr("base64")));
    }
    if (!accountSeen)
      throw new ChainError(
        "UNEXPECTED_SHAPE",
        "Simulation did not ask for the payer's authorization",
      );
    return { func: func.toXdr("base64"), auth: out };
  }

  /** Merchant release of what is left of the hold on `ruleId` of `account`. */
  async release(signer: MerchantSigner, account: string, ruleId: number): Promise<SignedCall> {
    const { func, auth } = await this.simulate(this.reader.cfg.policyId, "release", [
      addr(account),
      xdr.ScVal.scvU32(ruleId),
    ]);
    const validUntil = (await this.reader.latestLedger()) + AUTH_LEDGERS;
    const out: string[] = [];
    for (const entry of auth) {
      const creds = addressCredentials(entry.credentials);
      if (!creds || Address.fromScAddress(creds.address).toString() !== signer.address) {
        throw new ChainError("UNEXPECTED_SHAPE", "Release needs only the merchant's authorization");
      }
      const withExpiry = new xdr.SorobanAuthorizationEntry({
        credentials: withCredentials(
          entry.credentials,
          new xdr.SorobanAddressCredentials({
            address: creds.address,
            nonce: creds.nonce,
            signatureExpirationLedger: validUntil,
            signature: creds.signature,
          }),
        ),
        rootInvocation: entry.rootInvocation,
      });
      out.push(await signer.signAuthEntry(withExpiry.toXdr("base64")));
    }
    return { func: func.toXdr("base64"), auth: out };
  }
}

/**
 * Testnet merchant account setup: friendbot XLM, then a trustline to the held token's asset so
 * captures can be paid to it (a Stellar Asset Contract cannot credit a G-address without one).
 * The merchant pays this one transaction itself; the relay does not sponsor it.
 */
export async function setupMerchantAccount(
  reader: ChainReader,
  kp: Keypair,
  asset: { code: string; issuer: string },
): Promise<void> {
  const a = new Asset(asset.code, asset.issuer);
  if (a.contractId(reader.cfg.networkPassphrase) !== reader.cfg.token) {
    throw new ChainError("SETUP_FAILED", "The configured token is not this asset's contract");
  }
  let account: Account;
  try {
    account = await reader.server.getAccount(kp.publicKey());
  } catch {
    const r = await fetch(
      `https://friendbot.stellar.org?addr=${encodeURIComponent(kp.publicKey())}`,
    );
    if (!r.ok) throw new ChainError("SETUP_FAILED", `Testnet friendbot answered ${r.status}`);
    account = await reader.server.getAccount(kp.publicKey());
  }
  const tx = new TransactionBuilder(account, {
    fee: "1000",
    networkPassphrase: reader.cfg.networkPassphrase,
  })
    .addOperation(Operation.changeTrust({ asset: a }))
    .setTimeout(60)
    .build();
  tx.sign(kp);
  const sent = await reader.server.sendTransaction(tx);
  if (sent.status === "ERROR")
    throw new ChainError("SETUP_FAILED", "The trustline transaction was rejected");
  const res = await reader.server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new ChainError("SETUP_FAILED", `The trustline transaction ${res.status.toLowerCase()}`);
  }
}

/** True once the merchant has a trustline to the asset (and so can receive captures). */
export async function merchantReady(
  reader: ChainReader,
  address: string,
  asset: { code: string; issuer: string },
): Promise<boolean> {
  try {
    const key = xdr.LedgerKey.trustline(
      new xdr.LedgerKeyTrustLine({
        accountId: Keypair.fromPublicKey(address).xdrAccountId(),
        asset: new Asset(asset.code, asset.issuer).toTrustLineXdrObject(),
      }),
    );
    const res = await reader.server.getLedgerEntries(key);
    return res.entries.length > 0;
  } catch {
    return false;
  }
}
