/**
 * Real Stellar testnet records shown on the landing page ("On testnet").
 *
 * Every value here is copied from docs/testnet.md, where each one was checked on chain. Nothing
 * is invented.
 */

export const EXPLORER = "https://stellar.expert/explorer/testnet";

export const txUrl = (hash: string): string => `${EXPLORER}/tx/${hash}`;
export const contractUrl = (id: string): string => `${EXPLORER}/contract/${id}`;

export interface ProofContract {
  name: string;
  role: string;
  id: string;
}

/** docs/testnet.md, "arrha-policy (production contract)" and "arrha-factory (wallet factory)". */
export const PROOF_CONTRACTS: readonly ProofContract[] = [
  {
    name: "arrha-policy",
    role: "Guard and hold rules on every Arrha wallet",
    id: "CAU4OLZJSSMM2CQ55OTIOE5Z7NS2BEGOFGQUA3WKAD4Z6S4DKAQII3FY",
  },
  {
    name: "arrha-factory",
    role: "Deploys passkey wallets with the guard installed",
    id: "CCDOAQUIJYZTAODTW3LU5ZKNOLPXPMQPMSFNJKKG5SGIZAWFZ5GVRH5B",
  },
];

export const accountUrl = (id: string): string =>
  id.startsWith("C") ? contractUrl(id) : `${EXPLORER}/account/${id}`;

export interface ProofStep {
  step: "Wallet" | "Hold" | "Capture" | "Release";
  detail: string;
  hash: string;
}

export interface ProofParty {
  role: string;
  id: string;
}

export interface ProofRun {
  label: string;
  /** Where the label's claims come from, so a reader can tell chain facts from our own record. */
  note: string;
  parties: readonly ProofParty[];
  steps: readonly ProofStep[];
}

/** docs/testnet.md, "Real passkey run (18 Dec 2026, staging.arrha.app)". */
export const PROOF_RUN: ProofRun = {
  label:
    "Staging run, 18 Dec 2026: the guest approved with a passkey on a phone, the merchant acted from another device",
  note: "The chain shows a passkey signature for staging.arrha.app; which devices were used comes from our own record of the run.",
  parties: [
    { role: "Guest wallet", id: "CAE2DW24M4YWFGA5Q6F44SQT63VLS5VWKMZ6KZVELJZ57EWPOJYGCPTW" },
    { role: "Merchant", id: "GAI2MVH2BJY7QXJUDS3475LVPXQZKEGX3E2NQ4C4BTWE4FRTH4OE5L34" },
  ],
  steps: [
    {
      step: "Wallet",
      detail: "Factory deploys the guest's passkey wallet with the guard",
      hash: "81cea874e44c40fbb4ab69dd9abcc3132b00971aa85d51184e50dd213c2375a8",
    },
    {
      step: "Hold",
      detail: "Guest approves 20 USDC with a passkey",
      hash: "f526b817ae2fce6aed81b12356080efaf29c5966d7236b11940e9b43adee3b7a",
    },
    {
      step: "Capture",
      detail: "Merchant captures 5 USDC",
      hash: "84cc65905e0905269dd8c8035dd633d79b9ca6eea8d9cebb3fc69d08956523fd",
    },
    {
      step: "Release",
      detail: "Merchant releases the other 15",
      hash: "9fab8ae0e80b63e9c1e16cb3655259d23cdbba41afa429bd0a5d2054c77dd823",
    },
  ],
};

/** First and last characters, for display; the link always carries the full value. */
export const shorten = (value: string, head = 6, tail = 6): string =>
  `${value.slice(0, head)}…${value.slice(-tail)}`;
