/**
 * A payment provider with several merchants: one database, one event feed, one key per merchant
 * behind a signing service. Runs offline on a chain in memory:
 *
 *   pnpm --filter @arrha/sdk example:provider
 *
 * Not run on testnet yet; `testnet-setup.ts` shows the wiring.
 */
import { fileURLToPath } from "node:url";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import {
  ArrhaClientError,
  ArrhaMerchant,
  createHoldFeed,
  createMemoryStore,
  type HoldFeed,
  type MerchantSigner,
} from "@arrha/sdk";
import { FakeChain, signerOf } from "../test/fake-chain.ts";

// #region feed
/** Handle everything new, for all merchants. Returns the cursor to store for the next run. */
export async function handleEvents(
  feed: HoldFeed,
  merchants: ReadonlyMap<string, ArrhaMerchant>,
  from: { cursor: string } | { fromLedger: number },
  onEvent: (merchant: string, what: string) => void,
): Promise<string> {
  for (let at = from; ;) {
    const batch = await feed.read(at);
    for (const e of batch.events) {
      if (e.type !== "created") {
        onEvent(e.merchant, `${e.type} ${e.amount}`);
        continue;
      }
      try {
        // An event proves nothing: acceptHold verifies the hold on chain.
        const accepted = await merchants.get(e.merchant)?.acceptHold(e);
        if (accepted) onEvent(e.merchant, `accepted ${accepted.reference}`);
      } catch (err) {
        // Not a hold to trust: say so and go on. An outage is thrown, and the batch comes again.
        if (!(err instanceof ArrhaClientError) || err.retryable) throw err;
        onEvent(e.merchant, `refused ${err.reason ?? err.code}`);
      }
    }
    if (batch.caughtUp) return batch.cursor; // store it only now, after the work is done
    at = { cursor: batch.cursor };
  }
}
// #endregion feed

/** Stand-in for a KMS: it signs for its merchants, and the SDK never sees a key. */
class SigningService {
  private readonly keys = new Map<string, Keypair>();
  addMerchant(): MerchantSigner {
    const key = Keypair.random();
    this.keys.set(key.publicKey(), key);
    return signerOf(key);
  }
}

export async function main(log: (line: string) => void = console.log): Promise<string[]> {
  const chain = new FakeChain();
  const kms = new SigningService();
  const store = createMemoryStore(); // shared: records are kept apart by merchant address
  const names = ["Cafe Moda", "Bike Rental Kadikoy", "Hostel Galata"];
  const merchants = new Map(
    names.map((name) => {
      const client = new ArrhaMerchant({
        chain,
        submitter: chain,
        signer: kms.addMerchant(),
        store,
        networkPassphrase: Networks.TESTNET,
        ...chain.ids,
        confirmTimeoutMs: 0,
      });
      return [client.address, { name, client }] as const;
    }),
  );
  const clients = new Map([...merchants].map(([address, m]) => [address, m.client]));
  const seen: string[] = [];
  const note = (merchant: string, what: string) => {
    seen.push(what);
    log(`${merchants.get(merchant)?.name ?? merchant}: ${what}`);
  };
  log("Offline example: the chain and the payers are simulated, nothing touches testnet.");

  const feed = createHoldFeed({ chain, policy: chain.policy, merchants: [...clients.keys()] });
  let cursor = await handleEvents(feed, clients, { fromLedger: chain.ledger }, note);

  // The same payment id at every merchant: references are per merchant.
  const expiresAt = new Date(Date.now() + 2 * 3_600_000);
  for (const [address, { name, client }] of merchants) {
    const ask = { reference: "PAY-1", amount: 500n, expiresAt, merchantName: name };
    const { id } = await client.requestHold(ask);
    chain.approve({ requestId: id, merchant: address, amount: 500n }); // the payer
  }
  // Someone reports a hold on a wallet the Arrha factory never made.
  const [first] = clients.keys();
  const fake = chain.approve({ requestId: "zzzzzzzzzz", merchant: first ?? "", amount: 9_999n });
  chain.wallet(fake.account).vouched.clear();
  cursor = await handleEvents(feed, clients, { cursor }, note);

  let charge = 100n;
  for (const client of clients.values()) {
    await client.capture("PAY-1", { id: "final", amount: charge });
    await client.release("PAY-1");
    charge += 50n;
  }
  await handleEvents(feed, clients, { cursor }, note);
  return seen;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
