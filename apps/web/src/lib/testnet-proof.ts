import { msg } from "./i18n/translate.ts";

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
    role: msg("Guard and hold rules on every Arrha wallet"),
    id: "CAZ3BY4SDRJSNDXB6N3RRL2UDPB4RGPHUIIEI3PYFZRGE644IMMKTPCO",
  },
  {
    name: "arrha-factory",
    role: msg("Deploys passkey wallets with the guard installed"),
    id: "CAAXCL6R3ITX4MZ7DQAWI3PVWENQVUVROGBJ2OSXA2VJWAALHC7LAEA4",
  },
];

export const accountUrl = (id: string): string =>
  id.startsWith("C") ? contractUrl(id) : `${EXPLORER}/account/${id}`;

export interface ProofStep {
  step: "Wallet" | "Hold##noun" | "Capture##noun" | "Release##noun";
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

/** docs/testnet.md, "Web app run (21 Dec 2026, current contracts)". */
export const PROOF_RUN: ProofRun = {
  label: msg(
    "Automated run, 21 Dec 2026, on the current contracts: a passkey wallet in Chromium, fees paid by the relay",
  ),
  note: msg(
    "The passkey was Chromium's virtual authenticator. The runs with a real iPhone passkey (18 and 20 Dec) used the earlier contract deployment; they are listed in docs/testnet.md.",
  ),
  parties: [
    { role: msg("Guest wallet"), id: "CCZCVYWSXRSOIDA4LSUZBQHCTXDRFNKAMCZF5JKVPP4W6U6CPIYPVXNP" },
    { role: msg("Merchant"), id: "GA4BDXLLIAN3LNMX4JKC635GATSYUC6NWXDPNPRVRENSQ6AUTYVTBRUW" },
  ],
  steps: [
    {
      step: msg("Wallet"),
      detail: msg("Factory deploys the guest's passkey wallet with the guard"),
      hash: "a0fe773e17a1cf66b9c524193e70c562740052bb70d9dac23250b55e8d20c3a9",
    },
    {
      step: msg("Hold##noun"),
      detail: msg("Guest approves 20 USDC with a passkey"),
      hash: "73dc5e34ee988bcb3883dc7670c8f68af7a93e8cdbb00935a73533059d6e74fa",
    },
    {
      step: msg("Capture##noun"),
      detail: msg("Merchant captures 5 USDC"),
      hash: "c11ca04b9f3a936639c631abd01b4bc975a4271dfd5aa6eb652b587c445b28d5",
    },
    {
      step: msg("Release##noun"),
      detail: msg("Merchant releases the other 15"),
      hash: "940feed95f0ca4d1c91ff8c2bd9c0df814008610c63ee5bc17a79c46409da684",
    },
  ],
};

/** First and last characters, for display; the link always carries the full value. */
export const shorten = (value: string, head = 6, tail = 6): string =>
  `${value.slice(0, head)}…${value.slice(-tail)}`;
