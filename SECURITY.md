# Security

## Status

- **Testnet only.** Arrha runs on Stellar testnet with Circle's testnet USDC. There is no mainnet
  deployment and no real funds anywhere in this project. Do not use these contracts or this
  code with real money.
- **Not audited.** The contracts have unit, integration and adversarial tests and several
  internal reviews, but no independent security audit. An audit comes before any mainnet
  deployment ([`ROADMAP.md`](ROADMAP.md)).
- **Hackathon build.** Known gaps, mocks and weak points are listed openly in
  [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## Reporting a vulnerability

Please report privately, not in a public issue or pull request.

- Email **hello@arrha.app** with "Security" in the subject, or use GitHub's private
  vulnerability reporting ("Report a vulnerability" on the repository's Security tab) where it
  is enabled.
- Include what is affected (contract, relay, SDK, web app), the steps or a test that shows it,
  and what an attacker gains. A failing Soroban test against `contracts/arrha-policy` is the
  most useful form for contract issues.
- Do not use the hosted beta to move funds that are not yours, to exhaust the fee sponsor or
  faucet, or to degrade the service for others. Testnet funds are free; a local run
  (`pnpm demo`) is the place to try attacks.

We try to acknowledge a report within a few days and to say what we will do about it soon
after.
Fixes are credited in [`CHANGELOG.md`](CHANGELOG.md) unless you prefer otherwise.

## Scope

| In scope                                                                                                                                                                                           | Out of scope                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `contracts/arrha-policy` and `contracts/arrha-factory`: any way to capture more than approved, capture after expiry, capture for another merchant, spend held funds, or remove a hold or the guard | `contracts/spike` (frozen prototype, known flawed, not used)                                                 |
| `packages/relay`: making the fee sponsor sign anything other than the expected Arrha calls, or above its ceilings                                                                                  | The Smart Account Kit, OpenZeppelin `stellar-accounts`, Stellar itself, Circle's USDC, Reflector and Fystack |
| `packages/sdk`: `verifyHold` accepting a hold that is not real                                                                                                                                     | Issues that need a compromised passkey or merchant key                                                       |
| `apps/web`: anything that makes a passkey sign a call other than the one shown                                                                                                                     | Testnet resets, friendbot or RPC outages                                                                     |

## How Arrha is meant to be safe

- Every hold is approved by the payer's own passkey signature. Nothing is charged automatically.
- The policy contract, not the app, enforces the limits: no capture above the approved amount,
  none after expiry, none to anyone but the hold's merchant, and the payer cannot spend held
  funds or weaken the wallet while a hold is active.
- A merchant checks a hold on chain with `verifyHold` before relying on it; it fails closed.
- The fee sponsor is fail-closed: it signs only allowlisted Arrha calls, with a fee ceiling, an
  auth-expiry cap and rate limits. It holds no one's funds and has no authority over a hold.
- No secrets in git: keys live outside the repository, and `.env.example` files hold names only.

The assets, actors, invariants and the tests that prove each one:
[`docs/threat-model.md`](docs/threat-model.md). The test map for each required adversarial case:
[`docs/test-coverage.md`](docs/test-coverage.md).
