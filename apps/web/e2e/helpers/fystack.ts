/**
 * Signs Fystack-style webhooks for tests: Ed25519 over the event with keys sorted, hex.
 *
 * MOCK_WEBHOOK_SEED is a test-only key whose public half is `MOCK_WEBHOOK_PUBLIC_KEY` in
 * src/lib/fystack/config.ts. It is public on purpose and guards only ARRHA_FYSTACK_MODE=mock,
 * which the server refuses in production.
 */
import { createPrivateKey, sign } from "node:crypto";
import { canonicalJson } from "../../src/lib/fystack/webhook.ts";

export const MOCK_WEBHOOK_SEED = "52a0fc3e9d772d04cc4a36b0649b1251c4443f65ff9b633fdba421894c0e50f6";

const PKCS8_ED25519_PREFIX = "302e020100300506032b657004220420";

export function signWebhook(event: unknown, seedHex: string = MOCK_WEBHOOK_SEED): string {
  const key = createPrivateKey({
    key: Buffer.from(PKCS8_ED25519_PREFIX + seedHex, "hex"),
    format: "der",
    type: "pkcs8",
  });
  return sign(null, Buffer.from(canonicalJson(event), "utf8"), key).toString("hex");
}

/** A `deposit.confirmed` event shaped like Fystack's documented example. */
export function depositEvent(o: {
  txHash: string;
  toAddress: string;
  walletId: string;
  assetId: string;
  amount?: string;
  id?: string;
}) {
  const id = o.id ?? `dep-${o.txHash.slice(0, 12)}`;
  return {
    webhook_id: "wh-test",
    resource_id: id,
    url: "https://example.test/api/fystack/webhook",
    event: "deposit.confirmed",
    payload: {
      id,
      idempotency_key: `idem-${id}`,
      amount: o.amount ?? "12.5",
      status: "confirmed",
      tx_hash: o.txHash,
      from_address: "GD4BVKSEUKL2AINU6ENPUJZ3Q5DCMPABUF2WTSBZVC33CBWJZBWYCA2L",
      to_address: o.toAddress,
      asset_id: o.assetId,
      wallet_id: o.walletId,
      block_number: 123456,
      type: "token_transfer",
      direction: "in",
    },
  };
}
