/**
 * "Send to a demo hotel": a one-tap recipient for trying Send without a Stellar address.
 * On testnet it is Arrha's own test account (the faucet's sponsor by default), so sent test
 * USDC goes back into the test pool; the send itself is a real testnet transaction, signed with
 * the guest's passkey. Never a real business. Pure, so the node test runner can check it.
 */
import { en, msg, type T } from "../../../lib/i18n/translate.ts";
import { addressProblem, normalAddress, shortAddress } from "./wallet-copy.ts";

export const DEMO_RECIPIENT_COPY = {
  chip: msg("Send to a demo hotel"),
  name: msg("Demo Hotel, test only"),
  note: msg("Test money goes back to Arrha's test pool."),
} as const;

/**
 * The offline demo's made-up recipient. Only the mock build uses it, where nothing is on chain.
 */
export const MOCK_DEMO_RECIPIENT = "GBUBEI34QYB2ISEKU2FLYWIBCO4AQKOO5UZQTVDSJBW2ZQGG5ZVOW46E";

/**
 * The address behind the chip: `ARRHA_DEMO_RECIPIENT` when it is a valid G or C address, else
 * the sponsor's public key; the made-up one on the offline mock. Null: no chip.
 *
 * @example
 * ```ts
 * pickDemoRecipient({ mock: false, override: undefined, sponsorPublic: "GA…" }); // "GA…"
 * ```
 */
export function pickDemoRecipient(o: {
  mock: boolean;
  override: string | undefined;
  sponsorPublic: string | null;
}): string | null {
  const valid = (a: string | null | undefined) =>
    a !== null && a !== undefined && a.trim() !== "" && addressProblem(a) === null
      ? normalAddress(a)
      : null;
  return valid(o.override) ?? (o.mock ? MOCK_DEMO_RECIPIENT : valid(o.sponsorPublic));
}

/** How a recipient is shown: the demo hotel by name, any other address shortened. */
export function recipientName(address: string, demo: string | null, t: T = en): string {
  return demo !== null && normalAddress(address) === demo
    ? t(DEMO_RECIPIENT_COPY.name)
    : shortAddress(address);
}
