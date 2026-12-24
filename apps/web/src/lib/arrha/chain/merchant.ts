/**
 * Merchant-side calls: capture (`token.transfer(account → merchant)` under the hold rule) and
 * release (`policy.release(account, rule_id)`), built with `@arrha/sdk` (`buildCapture`,
 * `buildRelease`) and signed by the merchant, a G-address `Delegated` signer. The relay pays
 * the fee. V1 and Protocol 30 V2 address credentials are both handled.
 *
 * Capture auth (`authorizeForRule`): the account's entry from simulation, with
 * `AuthPayload { context_rule_ids: [rule], signers: { Delegated(merchant): "" } }`, plus the
 * merchant's own entry for `account.__check_auth`, which simulation cannot produce. Both
 * signers refuse anything but exactly the built call.
 */
import {
  type Invocation,
  addressCredentials,
  authorizeForRule,
  buildCapture,
  buildRelease,
} from "@arrha/sdk";
import type { Account } from "@stellar/stellar-sdk";
import {
  Address,
  Asset,
  Keypair,
  Memo,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import type { CaptureAuthInput, MerchantSigner, SignedCall } from "../types.ts";
import { ChainError } from "./errors.ts";
import { type PaymentBounds, type TxLookup, withTimeout } from "./payment.ts";
import type { ChainReader } from "./reader.ts";
import { fill, msg } from "../../i18n/translate.ts";

/** How long merchant signatures stay valid, in ledgers (about 5 minutes; the relay wants > 5). */
const AUTH_LEDGERS = 60;

/** A merchant signer backed by a local testnet key. */
export function keypairMerchantSigner(kp: Keypair, networkPassphrase: string): MerchantSigner {
  return {
    address: kp.publicKey(),
    authorizeCapture(input: CaptureAuthInput): Promise<string[]> {
      return authorizeForRule({
        entries: input.entries,
        expected: input.expected,
        account: input.account,
        ruleId: input.ruleId,
        signer: kp,
        latestLedger: input.latestLedger,
        ledgersValid: AUTH_LEDGERS,
        networkPassphrase,
      });
    },
    async signAuthEntry(entryB64: string): Promise<string> {
      const entry = xdr.SorobanAuthorizationEntry.fromXdr(entryB64, "base64");
      const creds = addressCredentials(entry.credentials);
      if (!creds)
        throw new ChainError("WRONG_SIGNER", msg("Only address credentials can be signed"));
      const signer = Address.fromScAddress(creds.address).toString();
      if (signer !== kp.publicKey())
        throw new ChainError("WRONG_SIGNER", msg("This entry is for another signer"));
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

/** True if `root` is exactly `call` (contract, function, arguments) with nothing nested. */
function isExactly(root: xdr.SorobanAuthorizedInvocation, call: Invocation): boolean {
  const fn = root.function;
  return (
    fn.type === "sorobanAuthorizedFunctionTypeContractFn" &&
    Address.fromScAddress(fn.contractFn.contractAddress).toString() === call.contractId &&
    fn.contractFn.functionName.toString() === call.functionName &&
    fn.contractFn.args.length === call.args.length &&
    fn.contractFn.args.every((a, i) => a.toXdr("base64") === call.args[i]) &&
    root.subInvocations.length === 0
  );
}

export class MerchantCalls {
  private readonly reader: ChainReader;

  constructor(reader: ChainReader) {
    this.reader = reader;
  }

  /** Merchant capture of `amount` from the hold on `ruleId` of `account`, signed. */
  async capture(
    signer: MerchantSigner,
    account: string,
    ruleId: number,
    amount: bigint,
  ): Promise<SignedCall> {
    const call = buildCapture({
      account,
      token: this.reader.cfg.token,
      to: signer.address,
      amount,
      ruleId,
    });
    const { auth } = await this.reader.simulate(call.hostFunction);
    const signed = await signer.authorizeCapture({
      entries: auth,
      expected: call,
      account,
      ruleId,
      latestLedger: await this.reader.latestLedger(),
    });
    return { func: call.hostFunction, auth: signed };
  }

  /** Merchant release of what is left of the hold on `ruleId` of `account`, signed. */
  async release(signer: MerchantSigner, account: string, ruleId: number): Promise<SignedCall> {
    const call = buildRelease({ policy: this.reader.cfg.policyId, account, ruleId });
    const { auth } = await this.reader.simulate(call.hostFunction);
    const validUntil = (await this.reader.latestLedger()) + AUTH_LEDGERS;
    const out: string[] = [];
    for (const b64 of auth) {
      const entry = xdr.SorobanAuthorizationEntry.fromXdr(b64, "base64");
      const creds = addressCredentials(entry.credentials);
      if (
        !creds ||
        Address.fromScAddress(creds.address).toString() !== signer.address ||
        !isExactly(entry.rootInvocation, call)
      ) {
        throw new ChainError(
          "UNEXPECTED_SHAPE",
          msg("Release needs only the merchant's authorization"),
        );
      }
      const withExpiry = new xdr.SorobanAuthorizationEntry({
        credentials:
          entry.credentials.type === "sorobanCredentialsAddressV2"
            ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(
                new xdr.SorobanAddressCredentials({
                  address: creds.address,
                  nonce: creds.nonce,
                  signatureExpirationLedger: validUntil,
                  signature: creds.signature,
                }),
              )
            : xdr.SorobanCredentials.sorobanCredentialsAddress(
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
    if (out.length !== 1)
      throw new ChainError(
        "UNEXPECTED_SHAPE",
        msg("Release needs exactly the merchant's authorization"),
      );
    return { func: call.hostFunction, auth: out };
  }
}

/** The account, looked for up to `tries` times, a second apart; null when it is not there. */
async function findAccount(
  reader: ChainReader,
  address: string,
  tries: number,
): Promise<Account | null> {
  for (let i = 1; ; i += 1) {
    try {
      return await reader.server.getAccount(address);
    } catch {
      if (i >= tries) return null;
      await new Promise((r) => setTimeout(r, 1_000));
    }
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
    throw new ChainError("SETUP_FAILED", msg("The configured token is not this asset's contract"));
  }
  let account: Account;
  try {
    account = await reader.server.getAccount(kp.publicKey());
  } catch {
    const r = await fetch(
      `https://friendbot.stellar.org?addr=${encodeURIComponent(kp.publicKey())}`,
      { signal: AbortSignal.timeout(30_000) },
    );
    // Friendbot funds an address once. It refuses when an earlier request for this same desk just
    // landed (a page reloaded during its setup): then the account is there, only a moment late.
    const found = await findAccount(reader, kp.publicKey(), r.ok ? 1 : 3);
    if (!found)
      throw new ChainError(
        "SETUP_FAILED",
        fill(msg("Testnet friendbot answered {status}"), { status: r.status }),
      );
    account = found;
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
    throw new ChainError("SETUP_FAILED", msg("The trustline transaction was rejected"));
  const res = await reader.server.pollTransaction(sent.hash, { attempts: 30 });
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new ChainError(
      "SETUP_FAILED",
      fill(msg("The trustline transaction {status}"), { status: res.status.toLowerCase() }),
    );
  }
}

/** 125000000n -> "12.5000000": a classic payment amount (7 decimals). */
export function classicAmount(stroops: bigint): string {
  const s = stroops.toString().padStart(8, "0");
  return `${s.slice(0, -7)}.${s.slice(-7)}`;
}

/** How many ledgers a settlement payment may wait for inclusion (about 60 s). */
export const PAYMENT_LEDGERS = 12;

/** A signed payment not yet sent: its hash and bounds are known before anything leaves. */
export interface PreparedPayment extends PaymentBounds {
  hash: string;
  /** The transaction's sequence number: once the account is past it, it can never land. */
  sequence: string;
  /** Signed envelope, base64 XDR. */
  xdr: string;
}

/**
 * A plain USDC payment from the merchant's own account to `to` (the Fystack settlement wallet),
 * signed by the merchant key; the merchant pays the fee. It can only move the merchant's own
 * balance: guest funds stay in the guest's wallet under the hold rule. Built and signed only;
 * `submitPayment` sends it. It can land only up to `maxLedger` (ledger bounds).
 */
export async function prepareUsdcPayment(
  reader: ChainReader,
  kp: Keypair,
  asset: { code: string; issuer: string },
  to: string,
  amount: bigint,
  memo: string | null,
): Promise<PreparedPayment> {
  if (amount <= 0n) throw new ChainError("PAYMENT_FAILED", msg("Amount must be greater than zero"));
  if (!/^G[A-Z2-7]{55}$/.test(to) || to === kp.publicKey()) {
    throw new ChainError("PAYMENT_FAILED", msg("Not a settlement account"));
  }
  const [account, latest] = await Promise.all([
    reader.server.getAccount(kp.publicKey()),
    reader.latestLedger(),
  ]);
  const maxLedger = latest + PAYMENT_LEDGERS;
  let b = new TransactionBuilder(account, {
    fee: "1000",
    networkPassphrase: reader.cfg.networkPassphrase,
  }).addOperation(
    Operation.payment({
      destination: to,
      asset: new Asset(asset.code, asset.issuer),
      amount: classicAmount(amount),
    }),
  );
  if (memo) b = b.addMemo(Memo.text(memo));
  const tx = b.setLedgerbounds(0, maxLedger).setTimeout(120).build();
  tx.sign(kp);
  return {
    hash: Array.from(tx.hash(), (b: number) => b.toString(16).padStart(2, "0")).join(""),
    xdr: tx.toEnvelope().toXdr("base64"),
    sequence: tx.sequence,
    submittedLedger: latest,
    maxLedger,
  };
}

/**
 * Sends a prepared payment. "rejected": the network refused it and it will never land.
 * Throws when the answer is lost: the payment may or may not have been accepted. (The caller,
 * `sendSettlement`, also gives up after 15 s and treats that the same way.)
 */
export async function submitPayment(
  reader: ChainReader,
  xdrB64: string,
): Promise<"accepted" | "rejected"> {
  const tx = TransactionBuilder.fromXdr(xdrB64, reader.cfg.networkPassphrase);
  const sent = await reader.server.sendTransaction(tx);
  return sent.status === "PENDING" || sent.status === "DUPLICATE" ? "accepted" : "rejected";
}

/** One look at a payment by hash, with the ledger range the RPC keeps. */
export async function lookupPayment(reader: ChainReader, hash: string): Promise<TxLookup> {
  const r = await withTimeout(reader.server.getTransaction(hash));
  const S = rpc.Api.GetTransactionStatus;
  const status =
    r.status === S.SUCCESS ? "SUCCESS" : r.status === S.FAILED ? "FAILED" : "NOT_FOUND";
  return { status, latestLedger: r.latestLedger, oldestLedger: r.oldestLedger };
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

/** The account's current sequence number (to prove an old payment can no longer land). */
export async function accountSequence(reader: ChainReader, address: string): Promise<string> {
  return (await withTimeout(reader.server.getAccount(address))).sequenceNumber();
}
