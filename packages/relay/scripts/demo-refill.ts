// Tops up the local demo's testnet fee sponsor (`pnpm demo`), the way deploy/app/sponsor-refill.mjs
// does it on the server: friendbot funds a fresh throwaway account with 10,000 test XLM, and that
// account is merged into the sponsor. Friendbot funds an address once only, so asking it again for
// the sponsor itself does not work. Needs only the sponsor's public address, never its secret, and
// stops on any network but testnet.
import {
  Account,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

/**
 * Below this the demo tops the sponsor up. A guest starts with 250 test USDC, which the faucet buys
 * with the sponsor's XLM at up to 2 XLM each (500), and one demo cost about 450 XLM at the rent of
 * 22 Dec 2026.
 */
export const LOW_SPONSOR_XLM = 1_000;
const FRIENDBOT = "https://friendbot.stellar.org";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

async function json(fetchIt: Fetch, url: string, init?: RequestInit): Promise<unknown> {
  const res = await fetchIt(url, init);
  if (!res.ok) throw new Error(`${new URL(url).host} answered HTTP ${String(res.status)}`);
  return res.json();
}

/** The account's test XLM, from Horizon's account record. */
export function nativeXlm(account: unknown): number {
  const { balances } = account as { balances: { asset_type: string; balance: string }[] };
  return Number(balances.find((b) => b.asset_type === "native")?.balance ?? "0");
}

/**
 * Tops the sponsor up once when it holds less than {@link LOW_SPONSOR_XLM}; does nothing otherwise.
 * Returns what it holds afterwards. Throws when friendbot or Horizon refuses, with nothing taken
 * from the sponsor: it only ever receives.
 */
export async function topUpSponsor(
  sponsor: string,
  horizon: string,
  fetchIt: Fetch,
): Promise<{ xlm: number; toppedUp: boolean }> {
  const read = async (address: string) => json(fetchIt, `${horizon}/accounts/${address}`);
  const before = nativeXlm(await read(sponsor));
  if (before >= LOW_SPONSOR_XLM) return { xlm: before, toppedUp: false };

  const root = (await json(fetchIt, horizon)) as { network_passphrase?: string };
  if (root.network_passphrase !== (Networks.TESTNET as string)) {
    throw new Error(`${horizon} is not Stellar testnet`);
  }
  const helper = Keypair.random();
  await json(fetchIt, `${FRIENDBOT}?addr=${helper.publicKey()}`);
  const { sequence } = (await read(helper.publicKey())) as { sequence: string };
  const tx = new TransactionBuilder(new Account(helper.publicKey(), sequence), {
    fee: String(Number(BASE_FEE) * 10),
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.accountMerge({ destination: sponsor }))
    .setTimeout(60)
    .build();
  tx.sign(helper);
  await json(fetchIt, `${horizon}/transactions`, {
    method: "POST",
    body: new URLSearchParams({ tx: tx.toXdr() }),
  });
  return { xlm: nativeXlm(await read(sponsor)), toppedUp: true };
}
