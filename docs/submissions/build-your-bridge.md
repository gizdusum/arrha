# Build Your Bridge submission (record)

**Submitted on 20 Dec 2026** to the "Stellar Payments with Fystack & Gaian" challenge; the form takes
one challenge. This page is the longer text prepared for it, kept as a record and not kept current.
What has changed since:

- **Contracts:** the IDs below are the first two deployments. Both were replaced after findings of our
  own reviews, the second on 24 Dec 2026, and must not be used. Current IDs:
  [`DEPLOYMENT.md`](../../DEPLOYMENT.md).
- **Amounts:** the demo today holds $200, charges $140 and gives $60 back, from 250 test USDC.
- **Slogan:** "Secure the promise, not the money." since 23 Dec 2026.
- **Team:** two people in Türkiye, not one builder as written below.
- **Test counts:** [`docs/quality-report.md`](../quality-report.md).

Placeholders in angle brackets were filled in the form only. No login or beta code is written in this
repository.

## Project name

Arrha

## Tracks

1. Build your Bridge (main track), area: Payments & Remittances.
2. Stellar Payments with Fystack & Gaian (sponsored track), Fystack only.

## One-line description

Pay the real amount. Card-style holds for USDC on Stellar: approve a limit once with a passkey, pay only for what you use, the rest is released. No wallet app needed. Built on Stellar. Testnet only.

## What does it do?

Some payments only know their final amount at the end: a hotel stay, a rental, a charging session. Cards solve this with a hold: authorize now, capture the real amount later, release the rest. Plain stablecoin payments have no such step, so a merchant either asks for the full amount up front or takes a risk.

Arrha adds the hold to USDC on Stellar testnet without moving the guest's money. At check-in the front desk asks for a hold of 20 USDC. The guest opens a link on a phone, creates a wallet with a passkey (no seed phrase) and approves the hold with that passkey. The 20 USDC stay in the guest's own wallet, reserved by a rule on the wallet for that merchant and until an expiry ledger. At check-out the desk captures what the stay cost, for example 5 USDC. The desk cannot capture more than the guest approved, cannot capture after the expiry, and cannot capture to any other address. The desk then releases the rest, or it frees itself at expiry. While the hold is active, the guest cannot spend the held amount either: a send that would dip into it is refused.

Every hold needs the payer's own passkey signature. Nothing is charged automatically.

In the sponsored track, the desk can send the captured USDC on to a Fystack MPC settlement wallet. Fystack's signed Deposit Confirmed webhook then marks the payment "Received in Fystack wallet" on the desk.

## How it works and what we built

- **Contracts (Soroban, Rust):** `arrha-policy` holds the rules for hold and guard roles. `arrha-factory` deploys guest wallets with the guard already installed and answers whether it made a given wallet. Wallets run the Smart Account Kit 0.11.1 account contract.
- **Merchant SDK (`@arrha/sdk`):** `verifyHold` checks on chain that a hold is real before the merchant relies on it (it fails closed), plus builders for hold approval, capture and release, and an error decoder.
- **Web app:** a merchant console (the front desk) and a guest wallet with passkey sign-in, a fee sponsor and a test USDC faucet, so a guest needs no XLM.
- **Tests:** 164 contract tests (arrha-policy 123, arrha-factory 11, spike 30), 737 TypeScript unit tests and 231 Playwright e2e tests, including over-capture, capture after expiry, replay, wrong merchant, a payer draining funds during a hold, and removing a hold rule or the guard. Details: `docs/threat-model.md`.

Stellar features used: Soroban smart accounts, passkey (WebAuthn) signers, Stellar Asset Contract USDC, fee sponsorship, Soroban events for indexing, and the Reflector FX oracle (read only) for an indicative local-currency estimate under each USDC amount.

## Fystack integration (sponsored track)

The hold policy pays every capture to the hold's merchant key, so a capture cannot go straight to another address. The desk therefore settles in two steps:

1. **Capture** under the hold rule, from the guest's wallet to the desk account.
2. **Send to Fystack wallet:** a plain USDC payment from the desk account to the deposit address of a Fystack MPC wallet. The desk presses the button; nothing is automatic. Guest funds are never touched by this step.

The deposit address is read through the Fystack API on the server (a read-only Viewer key is enough). Fystack's `deposit.confirmed` webhook is checked fail-closed with its signature, is idempotent, and is rate and size limited. Only the configured wallet and the USDC asset are accepted. The payment is built with ledger bounds and tracked by hash, so a retry cannot pay twice. Design and settings: `docs/fystack.md`.

**Proof 1, first delivery (Stellar testnet, 19 Dec 2026):** the desk sent 0.5 USDC to the Fystack wallet `GDY23KDBC3CH3QLEDBXSMAYPDO6AHMS6WQXK4JJXRTVMH42QW2C5MYPO` in transaction [`2d26be3c…69013`](https://stellar.expert/explorer/testnet/tx/2d26be3cdafc391a545b931295d68fa4293826fa4955f26820799ba242469013) (ledger 6321668). Fystack's webhook reached `https://staging.arrha.app/api/fystack/webhook` at 01:13:29 Istanbul time, the signature verified, and the answer was HTTP 200. This payment was made from the desk's own balance, not from a capture.

**Proof 2, full run from hold to Fystack (Stellar testnet, 19 Dec 2026, 01:34 to 01:37 Istanbul time):** the guest's passkey was a **virtual WebAuthn authenticator in a headless browser**, not a phone. Fees were paid by the fee sponsor.

| Step                                                 | Transaction                                                                                                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Guest wallet deployed by the factory                 | [`13d0dca2…5ca8`](https://stellar.expert/explorer/testnet/tx/13d0dca281c941a82b0b7dbfe80ea336bd08f8ed6f5b86634dc598f0a9bd5ca8) |
| Guest approves a 5 USDC hold                         | [`1a80b553…4200`](https://stellar.expert/explorer/testnet/tx/1a80b553753bd2daff20fe5ba3cc18b83057e87bc8706c36dfe6f5cdeb454200) |
| Desk captures 2 USDC                                 | [`a71ce224…5fae`](https://stellar.expert/explorer/testnet/tx/a71ce224da399ceb748729a9b9ce76a2b0bf9b768ba7e6bec8236fff8a3c5fae) |
| Desk releases the remaining 3 USDC                   | [`e22dcc1e…3863`](https://stellar.expert/explorer/testnet/tx/e22dcc1e36a67d13db27c4069f67515cd4368035b9e3f630af05481caf233863) |
| Desk sends the captured 2 USDC to the Fystack wallet | [`7bf95c56…ba34`](https://stellar.expert/explorer/testnet/tx/7bf95c56cefe178d598c95cebef25aaf9edd0d05f6a60bde66905d254484ba34) |

Fystack's signed Deposit Confirmed webhook reached staging at 01:36:57 Istanbul time, the signature verified and the answer was HTTP 200. Staging's settlement endpoint then reported the payment as received, amount 2. Each transaction above was checked on Horizon testnet as successful.

Limits: Fystack sandbox only, no real funds. The USDC trustline and the Fystack wallet were made by hand in the Fystack dashboard. The webhook record lives in server memory and resets when the server restarts. Proof 2 used a virtual authenticator; the real iPhone passkey run is the one in the next section, without Fystack.

## Proof on Stellar testnet

Contracts (testnet, `docs/testnet.md`):

| Contract                                        | ID                                                         |
| ----------------------------------------------- | ---------------------------------------------------------- |
| arrha-policy                                    | `CAZ3BY4SDRJSNDXB6N3RRL2UDPB4RGPHUIIEI3PYFZRGE644IMMKTPCO` |
| arrha-factory                                   | `CAAXCL6R3ITX4MZ7DQAWI3PVWENQVUVROGBJ2OSXA2VJWAALHC7LAEA4` |
| testnet USDC (Stellar Asset Contract, external) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |

Automated run of the web app on these contracts, 21 Dec 2026 (Chromium's virtual passkey, the relay paying fees):

| Step                                           | Transaction                                                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Wallet created by the factory, guard installed | [`a0fe773e…c3a9`](https://stellar.expert/explorer/testnet/tx/a0fe773e17a1cf66b9c524193e70c562740052bb70d9dac23250b55e8d20c3a9) |
| Guest approves a 20 USDC hold (passkey)        | [`73dc5e34…74fa`](https://stellar.expert/explorer/testnet/tx/73dc5e34ee988bcb3883dc7670c8f68af7a93e8cdbb00935a73533059d6e74fa) |
| Merchant captures 5 USDC, 15 stay held         | [`c11ca04b…28d5`](https://stellar.expert/explorer/testnet/tx/c11ca04b9f3a936639c631abd01b4bc975a4271dfd5aa6eb652b587c445b28d5) |
| Merchant releases the remaining 15 USDC        | [`940feed9…a684`](https://stellar.expert/explorer/testnet/tx/940feed95f0ca4d1c91ff8c2bd9c0df814008610c63ee5bc17a79c46409da684) |

The contracts were redeployed on 21 Dec 2026 after an internal audit found a way to over-commit a wallet's balance (a capture and a new hold in one transaction); the fix and its tests are in `docs/threat-model.md` (M7b). The runs below used the earlier deployment (policy `CAU4OLZJ…II3FY`, factory `CCDOAQUI…RH5B`).

Real passkey run on staging, 18 Dec 2026 (by our own account the guest used an iPhone passkey and the merchant a second device; the chain shows the signatures, not the devices):

| Step                                           | Transaction                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Wallet created by the factory, guard installed | [`81cea874…75a8`](https://stellar.expert/explorer/testnet/tx/81cea874e44c40fbb4ab69dd9abcc3132b00971aa85d51184e50dd213c2375a8)  |
| Guest approves a 20 USDC hold (passkey)        | [`f526b817…3b7a`](https://stellar.expert/explorer/testnet/tx/f526b817ae2fce6aed81b12356080efaf29c5966d7236b11940e9b43adee3b7a)  |
| Merchant captures 5 USDC, 15 stay held         | [`84cc6590…23fd`](https://stellar.expert/explorer/testnet/tx/84cc65905e0905269dd8c8035dd633d79b9ca6eea8d9cebb3fc69d08956523fd)  |
| Merchant releases the remaining 15 USDC        | [`9fab8ae0…d823`](https://stellar.expert/explorer/testnet/tx/9fab8ae0e80b63e9c1e16cb3655259d23cdbba41afa429bd0a5d2054c77dd823)  |
| Desk sends 0.5 USDC to the Fystack wallet      | [`2d26be3c…69013`](https://stellar.expert/explorer/testnet/tx/2d26be3cdafc391a545b931295d68fa4293826fa4955f26820799ba242469013) |

An over-capture (16 USDC when 15 are left) is refused by the network; this is covered by the tests and by the testnet run in `docs/testnet.md`.

## Demo

- Live demo: https://arrha.app. If you like, try the beta with this code: `<BYB BETA CODE>` (owner fills it in the form only).
- Hotel stay, step by step: open https://arrha.app, press "Open the app" and enter the beta code. Press "Start at the front desk", then "Set up the front desk" (about 10 seconds), and request a hold (for example 200 USDC for 1 hour). The guest scans the request QR with a phone, or presses "Open the guest wallet beside it" on the same computer, creates a wallet with a passkey (Face ID or Touch ID) and approves the hold. Back on the desk the hold shows "Verified on chain": charge part of it, and the rest is released. Trying to charge more than was approved is refused by the network. With the Fystack panel on, "Send to Fystack wallet" follows a capture.
- On a phone: after unlocking on a computer, the personal "Continue on your phone" QR opens the app on the phone without typing the code again.
- Run it yourself from a clean clone: `pnpm demo` starts the app on testnet at http://localhost:3100 (README, "How to run").
- Demo video: `<VIDEO URL, or remove this line if there is none>`

## Repository

https://github.com/gizdusum/arrha (public by submission; license Apache-2.0). The README explains what it does, how to run it, contract IDs and transaction hashes. Limits: `docs/LIMITATIONS.md`.

## Team

One builder: gizdusum, based in Istanbul, Türkiye. Stellar Passport profile: `<PASSPORT PROFILE LINK>`.

## What is not done (honest limits)

> Kept as written for the form. Three points below no longer match the code: `pnpm dev` uses testnet too (only `pnpm demo:offline` is the mock), the server can keep its rate limits in SQLite (the hosted one does), and a passkey that syncs opens its wallet on another device. Current limits: [`docs/LIMITATIONS.md`](../LIMITATIONS.md).

- **Testnet only.** No mainnet, no real funds, **no audit**.
- **Mock by default.** `pnpm dev` alone runs a mock backend with nothing on chain; `pnpm demo` and the staging site use testnet. Mock screens carry a "Mock" badge.
- The merchant desk key is a testnet key created in the browser tab and kept in its session storage, so closing the tab starts a new desk. Hold requests travel in the link and are unsigned, so the merchant name is not verified.
- The faucet and fee sponsor are testnet helpers. Their rate limits live in memory.
- The guest wallet opens only in the browser that created it. One passkey per wallet.
- A token issuer can claw back or freeze a balance; Arrha cannot prevent that.
- While anything is held, the wallet can only spend through its guarded path, and `approve` is always disabled.
- Expiry is counted in ledgers (about 5 seconds each), not clock time.
- The hotel is a demo. Other uses listed in the README are examples; none is built.

## Ecosystem tools used

Passkey smart wallets (Smart Account Kit account contract with WebAuthn signers), Fystack (sponsored track) and the Reflector FX oracle (display only; the USDC amount is what is signed and captured). We do not use the separate Passkey Kit library. Escrow infrastructure and ZK are not used.

Built on Stellar.
