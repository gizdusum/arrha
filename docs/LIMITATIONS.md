# Limitations

Everything unfinished, mocked or known to be weak is listed here. Updated as the build progresses.

## Current state (17 Dec 2026)

- No contracts, SDK logic or web app are implemented yet. Only the skeleton exists.
- The non-custodial hold design passed local tests against the real Smart Account Kit account wasm and an end-to-end run on testnet (`docs/spike-results.md`). The testnet run used a G-address signer and a test asset in place of the passkey and USDC. `contracts/spike` is throwaway prototype code, not the production contract.
- While a hold is active, the payer must spend through the account's `execute` entry point; direct token transfers are rejected. `approve` is always disabled in Arrha wallets.
- The token issuer can still claw back or freeze funds; Arrha cannot prevent that.
- Testnet only. No mainnet deployment, no real funds, no audit.
