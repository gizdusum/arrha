/**
 * How to connect the merchant client to testnet. Typechecked, but this wiring, with the
 * relay submitter, has not been run on testnet. `hotel-testnet.ts` has, with `createRpcSubmitter`.
 */

// #region setup
import { Networks } from "@stellar/stellar-sdk";
import {
  ArrhaMerchant,
  createRelaySubmitter,
  createRpcChain,
  type MerchantSigner,
  type StateStore,
} from "@arrha/sdk";

/** One client per merchant address. Policy, factory and USDC default to the testnet ones. */
export function connectMerchant(
  signer: MerchantSigner, // your KMS or HSM: { address, sign({ payload, preimage }) }
  store: StateStore, // your database: get and compare-and-set
): ArrhaMerchant {
  return new ArrhaMerchant({
    chain: createRpcChain({
      rpcUrl: "https://soroban-testnet.stellar.org", // use an RPC you trust
      networkPassphrase: Networks.TESTNET,
    }),
    signer,
    store,
    // An Arrha relay pays the fee. To pay it yourself: createRpcSubmitter.
    submitter: createRelaySubmitter({ url: "http://localhost:3100/api/relay" }),
    networkPassphrase: Networks.TESTNET, // anything else is refused
  });
}
// #endregion setup
