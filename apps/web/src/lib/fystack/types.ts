/**
 * Shapes shared by the Fystack settlement routes (`/api/fystack/*`) and the merchant desk.
 * Plain data only: safe to import on the client.
 */

/** `GET /api/fystack/wallet`: where the desk sends settled USDC. */
export interface FystackWalletInfo {
  /** "mock" on CI and in the offline demo; "sandbox" against Fystack's testnet sandbox. */
  mode: "mock" | "sandbox";
  /** The Fystack wallet's Stellar testnet deposit address (G...). */
  address: string;
  /** A memo the deposit must carry, when Fystack gives one; null otherwise. */
  memo: string | null;
}

/** `GET /api/fystack/settlement?tx=<hash>`: whether Fystack reported the deposit. */
export type FystackSettlementStatus =
  | { received: false }
  | {
      received: true;
      /** Amount as Fystack reported it (decimal string, USDC). */
      amount: string;
      /** When the signed deposit webhook arrived (ISO time). */
      at: string;
    };
