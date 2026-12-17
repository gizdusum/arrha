/**
 * Real Stellar testnet records shown on the landing page ("On testnet").
 *
 * Every value here is copied from docs/testnet.md. Nothing is invented: a value that is not in
 * that file yet is `null`, and the page leaves its row out instead of showing a guess.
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

export interface ProofStep {
  step: "Hold" | "Capture" | "Release";
  detail: string;
  hash: string | null;
}

export interface ProofRun {
  label: string;
  steps: readonly ProofStep[];
}

/**
 * The staging run (iPhone passkey approves a 20 USDC hold, the merchant captures 5 from a PC and
 * releases the rest). ARRHA QUALITY is adding its hashes to docs/testnet.md; until then they stay
 * null and the page shows the web app run below instead.
 */
export const STAGING_RUN: ProofRun = {
  label: "Staging run: passkey on iPhone, merchant on PC",
  steps: [
    { step: "Hold", detail: "Guest approves 20 USDC with a passkey", hash: null },
    { step: "Capture", detail: "Merchant captures 5 USDC", hash: null },
    { step: "Release", detail: "Merchant releases the other 15", hash: null },
  ],
};

/** docs/testnet.md, "Web app run (17 Dec 2026, wallet from the factory)". */
export const WEB_APP_RUN: ProofRun = {
  label: "Web app run, 17 Dec 2026: passkey wallet from the factory, Circle testnet USDC",
  steps: [
    {
      step: "Hold",
      detail: "Guest approves 20 USDC with a passkey",
      hash: "9dad866cf4c7ff24327c233ed8b8f7c324770ac6b3403414b1e6ef8776297656",
    },
    {
      step: "Capture",
      detail: "Merchant captures 5 USDC",
      hash: "49b15bb2fa16e2999338367e8a527287b2c1877007aef7a0425506ff9043eef6",
    },
    {
      step: "Release",
      detail: "Merchant releases the other 15",
      hash: "531e7b8bc42a450cb93610f138e3e55557f381b6ab94523183cb9d807b56a1a1",
    },
  ],
};

/** The run the landing shows: the staging run once all of its hashes are in, else the web app run. */
export const PROOF_RUN: ProofRun = STAGING_RUN.steps.every((s) => s.hash !== null)
  ? STAGING_RUN
  : WEB_APP_RUN;

/** First and last characters, for display; the link always carries the full value. */
export const shorten = (value: string, head = 6, tail = 6): string =>
  `${value.slice(0, head)}…${value.slice(-tail)}`;
