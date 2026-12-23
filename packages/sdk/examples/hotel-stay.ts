/**
 * A hotel stay: hold at check-in, two charges and a release at check-out, with a lost answer on
 * the way. Runs offline on a chain in memory:
 *
 *   pnpm --filter @arrha/sdk example:hotel
 *
 * The hotel's side is the code you would run on testnet (`testnet-setup.ts`), where it has not
 * been run yet.
 */
import { fileURLToPath } from "node:url";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { ArrhaClientError, ArrhaMerchant, createMemoryStore } from "@arrha/sdk";
import { FakeChain, signerOf } from "../test/fake-chain.ts";

const usdc = (n: number): bigint => BigInt(n) * 10_000_000n; // 7 decimals

// #region retry
/** Repeat a call until it settles. The same ids make that safe: nothing is captured twice. */
async function settle<T>(call: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof ArrhaClientError) || !e.retryable || i === attempts) throw e;
      // In production, put the job back in your queue here with a delay.
    }
  }
}
// #endregion retry

// #region check-in
/** Check-in: ask for the hold. Show `walletQuery` as a QR code on the guest's phone. */
export function checkIn(hotel: ArrhaMerchant, booking: string, checkOut: Date) {
  return hotel.requestHold({
    reference: booking, // your own reservation id
    amount: usdc(200),
    expiresAt: checkOut,
    merchantName: "Hotel Pera",
  });
}
// #endregion check-in

// #region check-out
/** Check-out: charge the room and the minibar, then give the rest back. */
export async function checkOut(hotel: ArrhaMerchant, booking: string) {
  await settle(() => hotel.capture(booking, { id: "room", amount: usdc(120) }));
  await settle(() => hotel.capture(booking, { id: "minibar", amount: usdc(20) }));
  return settle(() => hotel.release(booking));
}
// #endregion check-out

export async function main(log: (line: string) => void = console.log): Promise<string[]> {
  const chain = new FakeChain();
  const hotel = new ArrhaMerchant({
    chain,
    submitter: chain,
    signer: signerOf(Keypair.random()),
    store: createMemoryStore(), // a real desk needs a durable store
    networkPassphrase: Networks.TESTNET,
    ...chain.ids,
    confirmTimeoutMs: 0, // the chain in memory answers at once
  });
  log("Offline example: the chain and the guest are simulated, nothing touches testnet.");

  const request = await checkIn(hotel, "BOOKING-1042", new Date(Date.now() + 6 * 3_600_000));
  log(`Asked for a hold: /wallet?${request.walletQuery.slice(0, 24)}...`);

  // The guest's part: approve in the wallet with a passkey.
  const approval = chain.approve({
    requestId: request.id,
    merchant: hotel.address,
    amount: request.amount,
  });

  const accepted = await hotel.acceptHold(approval);
  if (accepted === null) throw new Error("not our hold");
  await hotel.checkHold("BOOKING-1042"); // again, right before the key is handed over
  log(`Hold verified for ${accepted.reference}: ${accepted.hold.remaining} units. Room key given.`);

  chain.deliveries.push("dropped", "lost"); // first the request is lost, then the answer
  const { amount } = await checkOut(hotel, "BOOKING-1042");
  const end = await hotel.status("BOOKING-1042");
  if (end.state !== "released") throw new Error(`unexpected state ${end.state}`);
  log(`Charged ${end.captured} units, released ${amount}, in ${chain.landed} transactions.`);
  return [end.captured.toString(), amount.toString(), chain.landed.toString()];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
