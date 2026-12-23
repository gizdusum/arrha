/** Testnet only: every way into another network fails before anything is read or signed. */
import { Networks } from "@stellar/stellar-sdk";
import { ArrhaClientError, ArrhaSdkError, errorText } from "./errors.ts";

const PUBLIC: string = Networks.PUBLIC;
const TESTNET: string = Networks.TESTNET;

/** Whether `passphrase` is exactly the one of Stellar testnet. */
export const isTestnet = (passphrase: string): boolean => passphrase === TESTNET;

/** The low-level functions also serve a local network, so they refuse only the public one. */
export function refuseMainnet(networkPassphrase: string): void {
  if (networkPassphrase.trim() === PUBLIC)
    throw new ArrhaSdkError("NETWORK_NOT_ALLOWED", "Arrha runs on testnet only, not on mainnet");
}

/**
 * A check that the RPC serves testnet. It asks once and remembers only a good answer, so an
 * unreachable RPC is asked again and a wrong one is refused every time.
 */
export function testnetCheck(chain: { networkPassphrase(): Promise<string> }): () => Promise<void> {
  let known = false;
  return async () => {
    if (known) return;
    let served: string;
    try {
      served = await chain.networkPassphrase();
    } catch (e) {
      throw new ArrhaClientError("CHAIN_READ_FAILED", `network check: ${errorText(e)}`, {
        cause: e,
      });
    }
    if (!isTestnet(served))
      throw new ArrhaClientError("NETWORK_NOT_ALLOWED", "the RPC does not serve Stellar testnet");
    known = true;
  };
}
