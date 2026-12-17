# Limitations

Everything unfinished, mocked or known to be weak is listed here. Updated as the build progresses.

## Current state (17 Dec 2026)

- No production contracts or SDK logic are implemented yet. The web app exists but runs on a mock hold backend (see below).
- The non-custodial hold design passed local tests against the real Smart Account Kit account wasm and an end-to-end run on testnet (`docs/spike-results.md`). The testnet run used a G-address signer and a test asset in place of the passkey and USDC. `contracts/spike` is throwaway prototype code, not the production contract.
- While a hold is active, the payer must spend through the account's `execute` entry point; direct token transfers are rejected. `approve` is always disabled in Arrha wallets.
- The token issuer can still claw back or freeze funds; Arrha cannot prevent that.
- Testnet only. No mainnet deployment, no real funds, no audit.

## Web app (`apps/web`)

The app is shaped around the policy design (`HoldBackend` in `apps/web/src/lib/arrha/types.ts` maps each method to the real call), but runs on a mock. Every item below is marked in the UI with a purple dashed **Mock** badge.

- **Hold backend is a mock.** `MockHoldBackend` (`apps/web/src/lib/arrha/mock-backend.ts`) keeps holds in memory and in the browser's `localStorage`. Nothing is sent to Stellar: no `add_context_rule`, no merchant `transfer`, no `policy.release`. It enforces the same rules as the policy (no over-capture including the sum of partials, no capture after expiry, only the hold's merchant can capture or release, approval and payer spends cannot dip into held funds, zero amounts rejected), but nothing enforces them on chain.
- **Rule ids are invented.** The mock assigns context rule ids 1, 2, 3… per account; no rule exists on chain.
- **Holds are only visible in one browser.** The merchant's share link works only in another tab of the same browser, because the mock stores state locally.
- **Balances are invented.** Each wallet starts with 500 test USDC in the mock. Total is not `token.balance`, held is not `policy.held_total`. The token id is a placeholder (`mock:USDC`) until `NEXT_PUBLIC_USDC_SAC_ID` is set.
- **Nothing is signed.** Approval, capture, release and payer sends are recorded without a passkey or merchant signature. The passkey paths (`addHoldRule` via `kit.rules.add` + `signAndSubmitAdmin`, `executeTransfer` via `kit.executeAndSubmit`, `signAuthEntry`) are written against smart-account-kit 0.11.1 but have never run. The policy install-param encoding (`Hold { amount, merchant, token }`, `Guard { token }`) follows the spike and must be checked against the production contract.
- **"Send USDC" is a mock.** It shows the guard rule (held funds cannot be sent) but submits nothing.
- **Demo wallet.** "Try with a demo wallet" makes up a random C-address. It cannot sign anything.
- **Demo merchant.** The merchant console uses a fixed placeholder merchant address and a mock merchant signer. There is no merchant sign-in.
- **Mock guest sees every open request** in the browser, not only the one the link points to.
- **Passkey wallet creation is disabled** until the testnet fee sponsor and the Arrha policy contract exist. smart-account-kit 0.11.1 refuses to deploy a wallet from its shared default deployer; it needs a relayer (`NEXT_PUBLIC_RELAYER_URL`) or a private deployer key, which must never be shipped to the browser. New wallets get the guard as a constructor policy, so the policy id (`NEXT_PUBLIC_ARRHA_POLICY_ID`) is required too. Connecting an existing passkey wallet is wired but untested on a real device.
- **No real-device passkey test yet.** Passkey flows are covered only by the Playwright virtual authenticator helper, and the testnet passkey test is opt-in.
