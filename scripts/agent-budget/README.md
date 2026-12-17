# Agent budget: an example scenario

An example of what Arrha holds can do outside the hotel demo. It is not a product feature, and nothing in the web app uses it. Built on Stellar. **Testnet only.**

"Give an agent at most 5 USDC for this job; it captures what it used." A user's Arrha wallet puts a 5 USDC hold on an API provider, which takes the merchant role. A simulated agent makes metered API calls, and after each one the provider captures what that call cost. When a call would cost more than what is left, the policy refuses the capture on chain. At the end the provider releases the rest, and the user's funds are free again. They never left the user's wallet except for what was captured.

```bash
pnpm agent-budget
```

## What it uses

- **Contracts.** Only the deployed testnet contracts of [`docs/testnet.md`](../../docs/testnet.md):
  - the `arrha-policy` contract `CAU4OLZJ…II3FY`;
  - the USDC `arrha-factory` `CCDOAQUI…VRH5B`, which makes the user's wallet;
  - Circle testnet USDC (`CBIELTK6…XDAMA`).
  - No contract changes.
- **Arrha logic.** All of it goes through [`@arrha/sdk`](../../packages/sdk): `buildWalletDeploy`, `walletStatus`, `buildHoldRule`, `verifyHold`, `buildCapture`, `buildRelease`, `authorizeForRule` and `decodeArrhaError`. `@stellar/stellar-sdk` only builds, simulates and sends the transactions.
- **Test USDC.** This is real Circle testnet USDC. The payer buys it with friendbot XLM on the testnet DEX: a `pathPaymentStrictReceive`, the same route the relay faucet uses. No browser is needed.

## Signer: a stand-in for the passkey

The user's wallet has a G-address `Delegated` signer in place of a passkey, the same approach as `scripts/testnet-e2e`. The script signs the user's approval of the budget with that key. In the web wallet the user approves every hold with a passkey.

A real agent product would add a budget the user approves with a passkey, so that no software holding a key could open holds on its own. This script does not do that.

## Keys

The first run writes three throwaway testnet keys to `agent-budget.secret.json` next to the script and funds them through friendbot:

- the fee payer;
- the payer (the wallet's signer);
- the provider.

The file is git-ignored (`*secret*`) and written with mode 0600. Later runs reuse it. The script prints only public keys, never secrets. Each run deploys a new wallet.

## The over-budget call

The agent's fourth call costs 3 USDC with 2.8 USDC left. The script shows the refusal twice:

1. **Simulation.** The enforcing simulation fails with the policy's `OverCapture` (#8). This is what any client sees before submitting.
2. **On chain.** The script then submits the same signed capture anyway. It borrows the footprint of an allowed capture, with the auth nonce entries swapped for this call's, so that the transaction lands on the ledger.
   - It fails with `invokeHostFunctionTrapped`.
   - The failed transaction's diagnostic events show the policy contract raising `OverCapture` (#8).
   - Nothing moves.
   - The script stops with an error if the failure decodes as anything else.

## Testnet run (18 Dec 2026)

| Role                                       | Address                                                    |
| ------------------------------------------ | ---------------------------------------------------------- |
| User's Arrha wallet (from the factory)     | `CCVPUGZC22OLQJYKNMLZFJK4ZNT4SD2Z6AHJCJGUZ3NB5RVB4KP2W2J4` |
| Payer (signer standing in for the passkey) | `GAMKELRMJLESY6NFH7NO5WRZRCW67DNAO6B74COPUTIJTZ6PCWHACA2P` |
| API provider (merchant)                    | `GCYTWPLXEV5I7R7HVAYRR5XD43NAZLZP3XMGMUOH6D6BXBT2BYSLMJJU` |

| Step                                                                  | Result                                                             | Tx                                                                                                                         |
| --------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Payer buys test USDC on the testnet DEX                               | ok                                                                 | [`6b332a99…`](https://stellar.expert/explorer/testnet/tx/6b332a999d0d7bfd61d1960175eb49ec331926f723a7804f157134c42025d632) |
| Factory deploys the user's wallet                                     | ok, `is_arrha_account` true                                        | [`f71e5306…`](https://stellar.expert/explorer/testnet/tx/f71e5306ecb13a40913bf97d7fe4825c4cc1c758fb88d15ee3b451f26397aa5a) |
| Payer moves 6 USDC into the wallet                                    | ok                                                                 | [`0e5615d3…`](https://stellar.expert/explorer/testnet/tx/0e5615d330daac3bccee5139649cb6e1cc2d12faf2a60cf68990fdd394a0c0b1) |
| User approves a 5 USDC budget for the provider (hold, about one hour) | ok, rule 1                                                         | [`025b8b1c…`](https://stellar.expert/explorer/testnet/tx/025b8b1c573ba87d35469b6ff8c6096a658bcb287d4aa142e615aec025900d59) |
| Provider checks the hold (`verifyHold`)                               | ok, 5 USDC available                                               | read only                                                                                                                  |
| API call 1: provider captures 0.4                                     | ok, 4.6 left                                                       | [`7d191963…`](https://stellar.expert/explorer/testnet/tx/7d1919631a3143e1808d58eec0fc14266db70c69c304e7c28d6e946e26de3c60) |
| API call 2: provider captures 0.7                                     | ok, 3.9 left                                                       | [`f182a74d…`](https://stellar.expert/explorer/testnet/tx/f182a74d6b3a82e95ad44871c0c0f46d7e861ace6481691195aaa378eabd3f68) |
| API call 3: provider captures 1.1                                     | ok, 2.8 left                                                       | [`0b901223…`](https://stellar.expert/explorer/testnet/tx/0b90122343a7cbc39bcf80b0d3d3e088a8424794999d67dce81bf87608ee0a55) |
| API call 4 costs 3, simulation                                        | refused, `OverCapture` (#8)                                        | not submitted                                                                                                              |
| API call 4, submitted anyway                                          | failed on chain, `OverCapture` (#8) from the policy; nothing moved | [`1db238df…`](https://stellar.expert/explorer/testnet/tx/1db238df3870bce4bf93cb4d6f622bb426cec21bb2f1b53fa6cc0268701d5d47) |
| Provider releases the unused 2.8                                      | ok; `verifyHold` now says `HOLD_RELEASED`                          | [`915a9609…`](https://stellar.expert/explorer/testnet/tx/915a9609ced9ad969274ba4b5bbcce3b71aebe4f42386a9589de6955fb0156e5) |

Budget 5 USDC, used 2.2 USDC, released 2.8 USDC. At the end the wallet held 3.8 USDC, all free to spend: the 6 USDC moved in, minus the 2.2 captured.

All nine transactions were checked on stellar.expert (ledgers 6304391 to 6304400): the over-budget capture failed, as intended, and the other eight succeeded. The provider's USDC trustline was added in an earlier run with the same keys ([`efd8a369…`](https://stellar.expert/explorer/testnet/tx/efd8a36940a177d583c540e746a686e430a956b3b77a88ad187366ea754089d3)).

## Limits

- **Signer.** A stand-in signer replaces the passkey; see above.
- **The agent.** It is a loop with fixed costs, not a real agent or a real API.
- **One provider, one wallet.** The provider captures from a single wallet. A real service would run `verifyHold` against its own trusted RPC and keep its key on a server.
- **Network.** Testnet only. The public RPC and friendbot can be slow or refuse requests; run again if a step times out.
