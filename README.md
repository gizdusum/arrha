<div align="center">

<img src="apps/web/src/app/icon.svg" alt="Arrha" width="72" />

# Arrha

### Secure the promise, not the money.

**Approve a limit once. Pay only for what you use.**

Card-style holds (authorize, capture, release, expiry) for USDC on Stellar. The payer approves a
limit once with a passkey, the merchant captures only what was used, and the rest is released.
The money never leaves the payer's wallet until it is captured, and a Soroban policy contract
refuses every capture outside the limit.

[![CI](https://github.com/gizdusum/arrha/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/gizdusum/arrha/actions/workflows/ci.yml)
![Stellar testnet](https://img.shields.io/badge/Stellar-testnet-ffc629?style=flat-square&labelColor=0a0a0a)
![Soroban, Rust](https://img.shields.io/badge/Soroban-Rust-ffc629?style=flat-square&labelColor=0a0a0a)
![Passkeys](https://img.shields.io/badge/signing-passkeys-ffc629?style=flat-square&labelColor=0a0a0a)
![Audit](https://img.shields.io/badge/audit-not_yet-a3a3a3?style=flat-square&labelColor=0a0a0a)
[![License](https://img.shields.io/badge/license-Apache--2.0-ffc629?style=flat-square&labelColor=0a0a0a)](LICENSE)

**[Live app](https://arrha.app) · [How it works](#how-it-works) · [For judges](#for-judges) · [Developers](packages/sdk/README.md) · [Safety](SECURITY.md) · [Limitations](docs/LIMITATIONS.md) · [Roadmap](ROADMAP.md) · [Demo video](#demo-video)**

<br/>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/arrha-dark.png" />
  <img src="docs/screenshots/arrha-light.png" width="920" alt="Three screens of Arrha. Top: the landing page, with the Arrha wordmark over the sea, the slogan 'Secure the promise, not the money.', the line 'Approve a limit once. Pay only for what you use.' and Arri, a yellow glass star character. Bottom left: the merchant front desk showing a large QR code for a $200 hold request for Room 204, waiting for the guest. Bottom right, in a phone frame: the guest's approval sheet from Hotel Galata, front desk, for up to $200 in test USDC, with an Approve with Face ID button." />
</picture>

<sub>The real app, run locally on Stellar testnet on 23 Dec 2026: a $200 hold request from the front desk and the guest's approval screen before Face ID. Test USDC only, no real funds. The ≈ € line is an indicative Reflector estimate.</sub>

</div>

---

> **Testnet only, not audited.** Arrha runs on Stellar testnet with Circle's testnet USDC. The
> contracts have unit, integration and adversarial tests but no independent audit yet, and there
> is no mainnet deployment. Built during Stellar Hacks: Full Orbit (from 14 Dec 2026). What is
> mocked, missing or weak: [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## The problem

Many payments only know their final amount at the end: a hotel stay, a car rental, a charging
session, an hour of consulting, an AI agent's job. Cards solve this with a hold: authorize a
limit now, capture the real amount later, release the rest.

A plain stablecoin payment has no such step. The merchant either takes the full amount up front
and refunds the difference later, or trusts the customer to pay at the end. Escrow works too, but
the money leaves the customer's wallet for the whole stay.

Arrha adds that step without moving the money. The funds stay in the payer's own wallet, reserved
for one merchant, up to one amount, until one deadline. The merchant can take any part of it,
never more, never later.

Where this fits (only the hotel stay is built; the rest are examples):

- **Stays and rentals:** hotels, cars, equipment, homes, deposits.
- **Pay as you go:** EV charging, parking, scooters, coworking.
- **AI agents and APIs:** "at most 5 USDC for this job"; the service captures what it used. An
  example scenario runs on testnet: [`scripts/agent-budget`](scripts/agent-budget)
  (`pnpm agent-budget`).
- **Orders and services:** goods sold by weight, partial shipments, hourly work, repairs.
- **Reservations:** a restaurant or event no-show guarantee.

## How it works

1. **Request.** The front desk asks for a hold: 200 USDC for Room 204, until check-out. It shows
   a QR code and a link.
2. **Approve once.** The guest opens it on a phone, creates a wallet with a passkey (Face ID
   on iPhone, fingerprint or screen lock on Android, Touch ID or a PIN elsewhere; no wallet app, no
   seed phrase) and approves. The approval adds a rule
   to the guest's own smart wallet: this merchant, this token, at most this amount, until this
   ledger. No money moves.
3. **Capture the real amount.** At check-out the desk captures what the stay cost, for example
   140 USDC, in one or several partial captures. The policy contract checks every capture.
4. **Release the rest.** The desk releases the remaining 60 USDC, or the hold simply ends at its
   expiry. Until then the guest can spend everything that is not held, and nothing that is.

The guest needs no XLM: a fee sponsor pays network fees, and on testnet a faucet sends test USDC
to each new wallet (`ARRHA_FAUCET_AMOUNT`, default 250, enough for the 200 demo deposit).

## The rules the contract enforces

Every rule below is checked on chain by [`contracts/arrha-policy`](contracts/arrha-policy), on
every call, and has tests that assert its exact error code
([`docs/test-coverage.md`](docs/test-coverage.md)). Codes are stable
([`error.rs`](contracts/arrha-policy/src/error.rs)).

| Rule                                                                                | Refused with                                       |
| ----------------------------------------------------------------------------------- | -------------------------------------------------- |
| A capture never exceeds what is left of the approved amount, summed over partials   | `#8 OverCapture`                                   |
| No capture after expiry, after a release, or once the hold is fully captured        | `#9 HoldClosed`                                    |
| Only the hold's merchant can capture                                                | `#7 MerchantNotSigned`                             |
| A capture is exactly `token.transfer(payer wallet, merchant, amount)`, nothing else | `#6 WrongCall`                                     |
| Amounts are positive                                                                | `#5 InvalidAmount`                                 |
| While anything is held, the payer cannot spend below the held total                 | `#10 BelowHeld`                                    |
| The payer cannot edit or remove an active hold rule                                 | `#11 BlockedWhileHeld`                             |
| The guard is permanent: no removing it, no upgrading the wallet, no token `approve` | `#12 Forbidden`                                    |
| A new hold only reserves free funds, never funds already held for another merchant  | `#16 InsufficientFunds`                            |
| A hold lasts at most 31 days, and at most 14 holds are stored per wallet            | `#4 InvalidDuration`, `#17 TooManyHolds`           |
| A hold needs the guard on the payer's main rule, and every payer signer must sign   | `#3 GuardMissing`, `#15 Unauthorized`              |
| Only the merchant can release a hold                                                | host authorization error (`merchant.require_auth`) |

Inside `__check_auth` the host reports a policy refusal as `Error(Auth, InvalidAction)`; the
code is in the diagnostic events, and `decodeArrhaError` in the SDK reads it.

### The order of checks on a capture

The merchant signs `token.transfer(wallet, merchant, amount)` under the hold rule. The policy
runs the same gate on every capture ([`hold.rs`](contracts/arrha-policy/src/hold.rs)):

```
 1. the merchant signed                      else  MerchantNotSigned  (#7)
 2. the hold is active                       else  HoldClosed         (#9)
    (not released, not fully captured, current ledger <= valid_until)
 3. the call is token.transfer, 3 arguments  else  WrongCall          (#6)
 4. from = the wallet, to = the merchant     else  WrongCall          (#6)
 5. amount > 0                               else  InvalidAmount      (#5)
 6. amount <= authorized - captured          else  OverCapture        (#8)
 ─────────────────────────────────────────────────────────────────────
    record the capture → emit hold_captured → the token moves wallet → merchant
```

A refusal is the product working: an over-capture stops at step 6 and nothing moves.

## On-chain evidence (Stellar testnet)

**The current contracts, 24 Dec 2026** (policy `CDO56TTN…HST3V`, factory `CAZIOK6I…PJID`).
An automated run of the web app (`pnpm --filter @arrha/web test:e2e:testnet`, Chromium's virtual
passkey, the relay paying fees, Circle testnet USDC):

| Step            | Transaction                                                                                                                    | What the chain shows                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Wallet created  | [`7f4133c7…69e1`](https://stellar.expert/explorer/testnet/tx/7f4133c75dfddaa93af8ed55a11ea427ea97064151fa04b1afc7eb17ec1c69e1) | `factory.deploy` on `CAZIOK6I…PJID`: wallet `CDOTA2EY…JPWT` with the guard on rule 0 |
| Faucet          | [`fc09e7fe…c8bd`](https://stellar.expert/explorer/testnet/tx/fc09e7fe7f59dda7c163b043ae1d9929a65b88893453feef884009310f28c8bd) | 250 USDC `transfer` to the wallet                                                    |
| Hold approved   | [`9757ec23…489d`](https://stellar.expert/explorer/testnet/tx/9757ec232d8b760907553e9a5863ec0c24c4140e081938a7a0250f253572489d) | `add_context_rule` signed by the passkey; `hold_created`: 20 USDC                    |
| Send while held | [`bac7f812…4b6d`](https://stellar.expert/explorer/testnet/tx/bac7f812123023020c71c611fbf7f508fd9aaffcdffaf96039f5561505664b6d) | 1 USDC from the free balance through `execute`                                       |
| Capture         | [`c145a6ef…d7ff`](https://stellar.expert/explorer/testnet/tx/c145a6ef1b0062808f4f47f5b2dd021d1a159dfdc0d066e1d219d24ca15cd7ff) | `hold_captured`: 5 USDC to merchant `GDBTU3M5…FTY7`, 15 left; 16 more was refused    |
| Release         | [`07597168…2900`](https://stellar.expert/explorer/testnet/tx/07597168fc4c4f381cd7c15635dc03cff6e1baaa344150a77adeb3d0399f2900) | `hold_released`: the remaining 15 USDC are free again                                |

The runs below used the first deployment (policy `CAU4OLZJ…II3FY`, factory `CCDOAQUI…RH5B`). It
was replaced on 21 Dec 2026 because of an audit finding, and that second deployment was replaced
on 24 Dec 2026 because of another ([`DEPLOYMENT.md`](DEPLOYMENT.md)). They show the same flow with
a real phone.

**A real passkey on an iPhone, 20 Dec 2026 (16:18 to 16:20 Istanbul).** The guest approved a
20 USDC hold on staging.arrha.app with Face ID; the desk captured 14 and released 6. The approval
carries the wallet's own WebAuthn signature with origin `https://staging.arrha.app`. The device
is our own account of the run: the chain shows the signature, not which phone made it.

| Step          | Transaction                                                                                                                    | What the chain shows                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Hold approved | [`b56f9cb4…a534`](https://stellar.expert/explorer/testnet/tx/b56f9cb480b262e3f3b743707483159fdce8509770dbe01c070165f56e08a534) | `hold_created`: 20 USDC from wallet `CAE2DW24…CPTW` for merchant `GAOAKYP3…MX4R`, rule 2 |
| Capture       | [`7de811fa…c7ea`](https://stellar.expert/explorer/testnet/tx/7de811fa9e9e2073b2b2d311c4de37da392462d8a40c892eecf7971a7907c7ea) | `hold_captured`: 14 USDC, 6 left; a 14 USDC `transfer` from the wallet to the merchant   |
| Release       | [`a64c0a70…6e55`](https://stellar.expert/explorer/testnet/tx/a64c0a70106f93137695d1eb268df480e6480332c593e91e3576d1fe4b896e55) | `hold_released`: the remaining 6 USDC are free again in the guest's wallet               |

**The first real passkey run, 18 Dec 2026**, same wallet: created by the factory
([`81cea874…75a8`](https://stellar.expert/explorer/testnet/tx/81cea874e44c40fbb4ab69dd9abcc3132b00971aa85d51184e50dd213c2375a8)),
funded by the faucet
([`1b00abb8…d85c`](https://stellar.expert/explorer/testnet/tx/1b00abb87501284f36962a58933e5e0a846c8b23a524530ba0fa29639150d85c)),
a 20 USDC hold approved with the passkey
([`f526b817…3b7a`](https://stellar.expert/explorer/testnet/tx/f526b817ae2fce6aed81b12356080efaf29c5966d7236b11940e9b43adee3b7a)),
5 captured
([`84cc6590…23fd`](https://stellar.expert/explorer/testnet/tx/84cc65905e0905269dd8c8035dd633d79b9ca6eea8d9cebb3fc69d08956523fd))
and 15 released
([`9fab8ae0…d823`](https://stellar.expert/explorer/testnet/tx/9fab8ae0e80b63e9c1e16cb3655259d23cdbba41afa429bd0a5d2054c77dd823)).
The fee sponsor paid all five fees.

**An automated run of the web app, 17 Dec 2026** (`pnpm --filter @arrha/web test:e2e:testnet`,
virtual passkey): wallet
([`8e199956…2c06`](https://stellar.expert/explorer/testnet/tx/8e1999567aacd84776e636ac116ad7df08bb735a9e735c8c45c4302137bd2c06)),
faucet
([`c1272cd0…5372`](https://stellar.expert/explorer/testnet/tx/c1272cd0ea05f6f3f04d4985e7293b6a2171ecd50f22d352159ec914a8475372)),
20 USDC hold
([`9dad866c…6656`](https://stellar.expert/explorer/testnet/tx/9dad866cf4c7ff24327c233ed8b8f7c324770ac6b3403414b1e6ef8776297656)),
a 1 USDC send from free funds while held
([`1ba21373…0580`](https://stellar.expert/explorer/testnet/tx/1ba213730d5e1b9a3124e9ebcaf37968d42cfae2aaddb85615348e424d930580)),
a 5 USDC capture
([`49b15bb2…eef6`](https://stellar.expert/explorer/testnet/tx/49b15bb2fa16e2999338367e8a527287b2c1877007aef7a0425506ff9043eef6))
after which a 16 USDC capture (1 more than the 15 left) was refused by the network, and the
release of 15
([`531e7b8b…a1a1`](https://stellar.expert/explorer/testnet/tx/531e7b8bc42a450cb93610f138e3e55557f381b6ab94523183cb9d807b56a1a1)).

Every transaction above was checked on Horizon testnet as successful (the 24 Dec run on 24 Dec,
the others on 20 Dec 2026). Contract
IDs and wasm hashes: [`DEPLOYMENT.md`](DEPLOYMENT.md). Every run, step by step:
[`docs/testnet.md`](docs/testnet.md).

## Architecture

```mermaid
flowchart LR
  guest["Guest phone<br/>passkey wallet"] -- "approve hold<br/>(passkey signature)" --> relay
  desk["Merchant front desk<br/>@arrha/sdk"] -- "capture / release<br/>(merchant key)" --> relay
  relay["Relay<br/>fail-closed fee sponsor"] -- "sponsor as source, sign, submit" --> chain
  subgraph chain["Stellar testnet (Soroban)"]
    wallet["Smart wallet<br/>guard on rule 0, one rule per hold"]
    policy["arrha-policy<br/>holds and guard"]
    factory["arrha-factory<br/>deploys guarded wallets"]
    usdc["USDC (Stellar Asset Contract)"]
    wallet -- "__check_auth" --> policy
    factory -- "deploy with guard" --> wallet
    wallet -- "transfer" --> usdc
  end
  desk -. "verifyHold (read)" .-> chain
  desk -. "send on, optional" .-> fystack["Fystack custody wallet"]
  reflector["Reflector FX oracle"] -. "display estimate" .-> desk
```

- **Contracts** ([`contracts/`](contracts)). `arrha-policy` is one policy contract shared by every
  wallet. Installed on the payer's main rule it is the **guard** (the payer cannot spend held
  funds or weaken the wallet); installed on a hold rule it is the **hold** (only the merchant,
  only up to the amount, only until expiry). `arrha-factory` deploys wallets with the guard
  already in place and answers `is_arrha_account`, so a merchant can tell an Arrha wallet from
  any other. Wallets run the Smart Account Kit 0.11.1 account contract (OpenZeppelin
  `stellar-accounts`). No admin, no upgrade path.
- **Relay** ([`packages/relay`](packages/relay)). The fee sponsor and test faucet, mounted in the
  web app at `/api/relay` and `/api/faucet`. Fail-closed: it signs only allowlisted Arrha calls,
  with a fee ceiling, an auth-expiry cap and rate limits. It holds no funds of anyone and has no
  authority over a hold.
- **Passkey wallet** ([`apps/web`](apps/web)). The guest wallet creates a passkey (WebAuthn), has
  the factory deploy a wallet for it, and signs only the exact call the SDK built. "I already
  have a wallet" finds the wallet again from the passkey alone.
- **Merchant SDK** ([`packages/sdk`](packages/sdk)). `verifyHold` checks on chain, fail-closed,
  that a hold is real before a merchant relies on it; `buildCapture`, `buildRelease` and
  `authorizeForRule` build the merchant's calls; `decodeArrhaError` turns a refusal into a code.
- **Fystack settlement** ([`docs/fystack.md`](docs/fystack.md)). After a capture the desk can send
  the captured USDC on to a [Fystack](https://fystack.io) custody wallet; Fystack's signed
  `deposit.confirmed` webhook marks it received. A second, ordinary payment from the desk's own
  balance: guest funds are never touched. Testnet and the Fystack sandbox only, off by default.
- **Reflector display** ([`apps/web/src/lib/fx`](apps/web/src/lib/fx)). Under each USDC amount a
  quiet "≈ €186.85 (Reflector, indicative)" read from the [Reflector](https://reflector.network)
  FX oracle on testnet. Display only: the USDC amount is what is signed and captured.

The protocol in detail: [`docs/scf/hold-protocol-spec.md`](docs/scf/hold-protocol-spec.md).
Threats and the tests that close them: [`docs/threat-model.md`](docs/threat-model.md).

## For judges

Testnet only, no real funds, not audited.

- **Live app:** https://arrha.app. The front desk and the guest wallet ask for a beta code. The
  code is in the description of the submission you are reviewing; no code is ever written in
  this repository.
- **The hotel stay in about three minutes:** on `/merchant` press **Set up the front desk**,
  then **Create hold request** (it starts at the demo's $200). Scan the QR with a phone (or press
  **Open as guest on this device**), press **Create wallet with Face ID** (on Android: **with fingerprint or screen lock**) and
  **Approve hold**. Back on the desk the hold shows **Approved by the guest**: charge part of it
  ($140), then the rest ($60) goes back. The app shows amounts as "$" with a "test USDC" note;
  the exact USDC, addresses and the stellar.expert link of every step are under **Details** and
  **Proof**.
- **Fystack (Build Your Bridge sponsored track):** after a capture, the desk's
  **Settlement (Fystack)** link opens `/merchant/settlement`, where **Send to Fystack wallet**
  pays the captured USDC on to a Fystack sandbox wallet
  ([`docs/fystack.md`](docs/fystack.md)).
- **Run it yourself:** `pnpm demo` from a clean clone ([How to run](#how-to-run)); no beta code
  locally.
- **Proof without running anything:** [On-chain evidence](#on-chain-evidence-stellar-testnet).
- **What is not done:** [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## How to run

Prerequisites: Node.js 22.18+ (24 recommended, see `.nvmrc`), pnpm 10 (`corepack enable`, or
`npm install -g pnpm@10`) and internet access. No accounts and no keys to bring. The install
needs the network: packages come from the npm registry, and `better-sqlite3` may download a
prebuilt binary or, failing that, compile one with node-gyp (which then needs Python and a C++
toolchain).

From a clean clone, one command installs and starts the app on **Stellar testnet**:

```bash
pnpm demo
```

Then open http://localhost:3100 (use `localhost`, not `127.0.0.1`: a passkey needs a host name).
The front desk is at `/merchant` and the guest wallet at `/wallet`. They use the deployed
contracts ([`DEPLOYMENT.md`](DEPLOYMENT.md)), Circle testnet USDC and real passkey wallets, and
the app serves its own fee sponsor and test-USDC faucet.

What `pnpm demo` does (`pnpm install --frozen-lockfile`, then
[`packages/relay/scripts/demo.ts`](packages/relay/scripts/demo.ts)):

1. Checks that the testnet RPC answers. If it does not, it stops with a clear message and points
   to the offline demo below.
2. Makes sure a testnet fee sponsor key exists. On the first run it creates one, funds it with
   friendbot and writes it to `~/.arrha/testnet.env` (mode 600, outside the repository). Only the
   public key is printed, never the secret. Later runs reuse it, fund it again after a
   testnet reset, and top it up with friendbot when it runs low.
3. Starts the app (`pnpm dev`, port 3100).

Every other value is public and has a code default: RPC URL, network passphrase, contract IDs,
the smart account wasm hash and the WebAuthn verifier
([`apps/web/src/lib/arrha/config.ts`](apps/web/src/lib/arrha/config.ts),
[`packages/relay/src/config.ts`](packages/relay/src/config.ts)). They are listed in
[`apps/web/.env.example`](apps/web/.env.example); copy it to `apps/web/.env.local` only to change
one. Relay limits and fee ceilings are listed, names only, in [`.env.example`](.env.example).

The local demo is not gated: `/merchant` and `/wallet` open directly, with no beta code. The
hosted beta's gate (labelled codes, per-label usage counts, revocation) is described in
[`deploy/app/README.md`](deploy/app/README.md); it is access control for a testnet beta, not
what protects funds. Whoever unlocks the hosted beta gets their own phone QR (on the beta home,
and as "Continue on your phone" on the door, the beta panel and, folded, the desk): it carries a
15-minute hand-off token signed for their code, never the code itself, and renews itself while
the page is open, so their phone opens the wallet with its own 30-day pass and is never asked
for the code.

### Offline demo (mock backend)

```bash
pnpm demo:offline
```

The same pages on a **mock hold backend**: holds, balances and signatures are simulated in the
browser, nothing touches a chain, no key is needed, and every mocked element carries a **Mock**
badge. The install itself still needs the npm registry.

### Merchant integration

`ArrhaMerchant` in `@arrha/sdk` requests, checks, captures and releases holds by the merchant's own
booking or payment id, with retries that do not capture twice after a timeout. Two offline examples
show a hotel stay and a payment provider, and a third runs the hotel stay on testnet
([SDK README](packages/sdk/README.md#merchant-client)).

A server that builds the flow by hand needs four calls: `verifyHold` before trusting a hold,
`buildCapture` and `buildRelease` with `authorizeForRule` for the merchant's key, and
`decodeArrhaError` for failures. The [low-level guide](packages/sdk/README.md#low-level-calls) walks
through them with the testnet IDs. Its code is a typechecked file,
[`packages/sdk/examples/merchant-quickstart.ts`](packages/sdk/examples/merchant-quickstart.ts),
that CI compares with the page.

## Tests and quality

Each command prints its own count:

| Suite                 | Command                              | Runs on                                                                                     |
| --------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| Contract tests        | `pnpm contracts:test`                | Soroban test environment: arrha-policy, arrha-factory and the frozen spike                  |
| TypeScript unit tests | `pnpm test`                          | fakes, no network: web, relay, sdk, waitlist, holding page                                  |
| Playwright end-to-end | `pnpm test:e2e`                      | mock backend in Chromium: the app, the beta gate, the Fystack mock adapter                  |
| Testnet runs (opt-in) | [`docs/testnet.md`](docs/testnet.md) | the web flow, the contracts with factory-made wallets, the relay against deployed contracts |

The contract tests include the adversarial cases: over-capture and the sum of partials, capture
on the last valid ledger and one ledger later, replayed captures, the wrong merchant, the payer
draining funds during a hold (directly, through `execute`, through a third-party contract), the
payer removing a hold rule or the guard, and 14 concurrent holds with interleaved captures. The
integration layer runs against the real Smart Account Kit account wasm, a real Stellar Asset
Contract and real auth entries.

One command runs every merge gate, as CI does:

```bash
pnpm check   # em dash check, Prettier + rustfmt, ESLint, clippy -D warnings, typecheck, unit tests, contract tests, wasm build, web build, e2e
```

- TypeScript: `strict`, `typescript-eslint` strict and type-checked rules, zero warnings.
- Rust: `rustfmt`, and clippy rules that ban `unwrap`, `expect`, `panic!` and unchecked
  arithmetic in contract code.
- The deployed wasm matches a fresh `pnpm contracts:build` byte for byte
  ([`DEPLOYMENT.md`](DEPLOYMENT.md)).
- Standards and merge gates: [`docs/ENGINEERING.md`](docs/ENGINEERING.md). Which tests touch
  testnet and how to run them: [`docs/test-coverage.md`](docs/test-coverage.md) and
  [`docs/submission-readiness.md`](docs/submission-readiness.md).

## Repository layout

```
contracts/       Soroban contracts: arrha-policy (holds and guard), arrha-factory (wallets), spike (frozen)
packages/sdk/    TypeScript merchant SDK: verifyHold, call builders, auth, errors
packages/relay/  Fee sponsor and test faucet, mounted in the web app
apps/web/        Next.js app: landing, front desk, guest wallet, public pages
apps/holding/    Static holding page for arrha.app
apps/waitlist/   Early-access waitlist service (Node, SQLite)
scripts/         Testnet end-to-end scripts, the agent budget example, the em dash check
deploy/          systemd units, nginx config and steps for the staging app and the waitlist
docs/            Threat model, limitations, testnet record, protocol spec, brand
```

All documentation: [`docs/README.md`](docs/README.md).

## Demo video

Coming with the Full Orbit submission (planned for 28 Dec 2026). The plan and tooling are in
[`docs/demo-video.md`](docs/demo-video.md).

## Limitations

Arrha is a hackathon build on testnet. The main gaps: no audit; a hold request travels in the
link and the merchant name in it is not verified (the guest sees and signs the merchant's full
address); the demo merchant key lives in the browser tab and is gone when the tab closes; every signer of the wallet's main rule must
sign (no one-of-several devices yet); one real-device passkey platform tried (iPhone). The full,
honest list: [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## Security

Testnet only and not audited. Please report a vulnerability privately, not in a public issue:
see [`SECURITY.md`](SECURITY.md). The threat model is
[`docs/threat-model.md`](docs/threat-model.md).

## License

Apache-2.0. See [`LICENSE`](LICENSE). Third-party material and its licenses:
[`NOTICE`](NOTICE).

Built on Stellar. Arrha is an independent project, not affiliated with or endorsed by the Stellar
Development Foundation.
