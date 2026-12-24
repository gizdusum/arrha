# Roadmap

Arrha started on 14 Dec 2026 during Stellar Hacks: Full Orbit. This page says what exists today
on testnet, what comes next, and what does not exist yet. Dates after today are plans, not
promises. The same list is on the app's `/roadmap` page.

## Built (testnet)

- **Hold policy and wallet factory.** Authorize, capture, release and expiry, enforced by a
  Soroban policy on passkey smart wallets. A permanent guard stops the payer from spending held
  funds or weakening the wallet. No admin, no upgrade path. 158 contract tests (147 for the policy,
  11 for the factory), including the adversarial cases
  ([`docs/test-coverage.md`](docs/test-coverage.md)).
- **Merchant SDK.** `ArrhaMerchant`, the client a hotel system or a payment provider starts with:
  holds by the merchant's own booking id, retries that do not capture twice, and a feed of hold
  events (run once on testnet, 24 Dec 2026). Under it, `verifyHold` (fail-closed on-chain check),
  capture and release builders and an error decoder, tested against testnet. Used from this
  repository.
- **Front desk and guest wallet.** A merchant console that requests, captures and releases, and
  a passkey wallet that approves holds, with a fail-closed fee sponsor and a test USDC faucet.
- **Real passkey runs.** iPhone Face ID approvals on staging, captured and released on chain
  (18 and 20 Dec 2026, [`README.md`](README.md#on-chain-evidence-stellar-testnet)).
- **Fystack settlement (sandbox).** Captured USDC sent on to a Fystack custody wallet, confirmed
  by Fystack's signed webhook ([`docs/fystack.md`](docs/fystack.md)).
- **Reflector display estimate.** An indicative local-currency line under USDC amounts.
- **Hosted testnet beta** at arrha.app, behind per-label beta codes.

## Next

- **Full Orbit** (entered on 20 Dec 2026, deadline 29 Dec): the demo video and the last checks.
- **Independent security audit** of `arrha-policy` and `arrha-factory`, before any mainnet
  deployment. Until then Arrha stays on testnet with test USDC.
- **Pilot merchants on testnet:** hotels, charging operators and AI agent platforms trying holds
  in their own flows.
- **SDK on npm and hosted docs**, with the protocol spec
  ([`docs/scf/hold-protocol-spec.md`](docs/scf/hold-protocol-spec.md)) as the reference.
- **Shorter request links:** a request id resolved by a server instead of the whole request in
  the QR code, and a signed request so the merchant name can be verified.

## Later

- **Several devices per wallet.** Today every signer on the wallet's main rule must sign; a
  one-of-several design is not built.
- **Merchant accounts.** Merchant sign-in and keys outside the browser (today the demo desk key
  lives in the browser tab and is gone when the tab closes).
- **Mainnet.** Only after the audit, with real USDC, and with the same rule: every hold approved
  by the payer's own passkey.

What is mocked, missing or weak today: [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).
