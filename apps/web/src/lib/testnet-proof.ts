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
    id: "CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V",
  },
  {
    name: "arrha-factory",
    role: msg("Deploys passkey wallets with the guard installed"),
    id: "CAZIOK6IKD7X6CAIHIDUGI5DLCW44ZKKRNIRI2Q3UVRCC7O4M54UPJID",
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

/** docs/testnet.md, "Web app run (24 Dec 2026, current contracts)". */
export const PROOF_RUN: ProofRun = {
  label: msg(
    "Automated run, 24 Dec 2026, on the current contracts: a passkey wallet in Chromium, fees paid by the relay",
  ),
  note: msg(
    "The passkey was Chromium's virtual authenticator. The runs with a real iPhone passkey (18 and 20 Dec) used an earlier contract deployment; they are listed in docs/testnet.md.",
  ),
  parties: [
    { role: msg("Guest wallet"), id: "CDOTA2EYUL6MD3HR2E2QIZB4ROGMI5D5CIE3QLQCTMPVS6EB4IOBJPWT" },
    { role: msg("Merchant"), id: "GDBTU3M5CFAVJ752VOMFB2E3TS4XNTLCLDLC5S2JSMSGJ3EV4H3BFTY7" },
  ],
  steps: [
    {
      step: msg("Wallet"),
      detail: msg("Factory deploys the guest's passkey wallet with the guard"),
      hash: "7f4133c75dfddaa93af8ed55a11ea427ea97064151fa04b1afc7eb17ec1c69e1",
    },
    {
      step: msg("Hold##noun"),
      detail: msg("Guest approves 20 USDC with a passkey"),
      hash: "9757ec232d8b760907553e9a5863ec0c24c4140e081938a7a0250f253572489d",
    },
    {
      step: msg("Capture##noun"),
      detail: msg("Merchant captures 5 USDC"),
      hash: "c145a6ef1b0062808f4f47f5b2dd021d1a159dfdc0d066e1d219d24ca15cd7ff",
    },
    {
      step: msg("Release##noun"),
      detail: msg("Merchant releases the other 15"),
      hash: "07597168fc4c4f381cd7c15635dc03cff6e1baaa344150a77adeb3d0399f2900",
    },
  ],
};

/** First and last characters, for display; the link always carries the full value. */
export const shorten = (value: string, head = 6, tail = 6): string =>
  `${value.slice(0, head)}…${value.slice(-tail)}`;
