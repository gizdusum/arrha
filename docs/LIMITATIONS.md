# Limitations

Everything unfinished, mocked or known to be weak is listed here. Updated as the build progresses.

## Current state (17 Dec 2026)

- No production contracts or SDK logic are implemented yet. The web app exists but runs on a mock hold backend (see below).
- The non-custodial hold design passed local tests against the real Smart Account Kit account wasm and an end-to-end run on testnet (`docs/spike-results.md`). The testnet run used a G-address signer and a test asset in place of the passkey and USDC. `contracts/spike` is throwaway prototype code, not the production contract.
- While a hold is active, the payer must spend through the account's `execute` entry point; direct token transfers are rejected. `approve` is always disabled in Arrha wallets.
- The token issuer can still claw back or freeze funds; Arrha cannot prevent that.
- Testnet only. No mainnet deployment, no real funds, no audit.

## Web app (`apps/web`)

Every item below is marked in the UI with a purple dashed **Mock** badge.

- **Hold backend is a mock.** `MockHoldBackend` (`apps/web/src/lib/arrha/mock-backend.ts`) keeps holds in memory and in the browser's `localStorage`. Nothing is sent to Stellar. It enforces the same rules a real backend must (no over-capture, no capture after expiry, no approval beyond the available balance, zero amounts rejected), but nothing enforces them on chain.
- **Holds are only visible in one browser.** The merchant's share link works only in another tab of the same browser, because the mock stores state locally.
- **Balances are invented.** Each wallet starts with 500 test USDC in the mock. Nothing is read from the USDC contract.
- **Approval is not signed.** The mock records "approved" without asking the passkey for a signature. The signer path (`PayerSigner.signAuthEntry`, wired to smart-account-kit) exists but is not called yet.
- **Demo wallet.** "Try with a demo wallet" makes up a random C-address. It cannot sign anything.
- **Demo merchant.** The merchant console uses a fixed placeholder merchant address. There is no merchant sign-in.
- **Mock guest sees every open request** in the browser, not only the one the link points to.
- **Passkey wallet creation is disabled** until the testnet fee sponsor exists. smart-account-kit 0.11.1 refuses to deploy a wallet from its shared default deployer; it needs a relayer (`NEXT_PUBLIC_RELAYER_URL`) or a private deployer key, which must never be shipped to the browser. Connecting an existing passkey wallet is wired but untested on a real device.
- **No real-device passkey test yet.** Passkey flows are covered only by the Playwright virtual authenticator helper, and the testnet passkey test is opt-in.
