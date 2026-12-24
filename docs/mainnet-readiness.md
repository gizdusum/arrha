# Mainnet readiness

**Arrha is not ready for mainnet.** It runs on Stellar testnet with test money, no external party
has audited it, and nobody with legal training has looked at whether it may be offered. This page
is a list of what stands between here and there. It is not a plan with dates, and nothing in the
repository can switch mainnet on: `apps/web/src/lib/testnet-only.test.ts` fails if another
network is written into the code, the scripts or the deploy files, or if the fee sponsor or the
chain reader accepts one.

State of 24 Dec 2026, with the policy `CDO56TTN…HST3V` that fixes audit 4's Critical flaw (F1).

## How to read it

Each gate has a state, its evidence, what done means, what it waits for and who decides.

- **Open**: not started, or no decision taken.
- **Partly**: something exists and is named, but it does not meet "done".
- **Done for testnet**: works today; the mainnet version still needs the listed step.

"Owner" is the project owner. No gate may be closed by the person or tool that did the work alone:
each needs its evidence linked here first.

## The gates in order

| #   | Gate                                                        | State            | Blocks                 |
| --- | ----------------------------------------------------------- | ---------------- | ---------------------- |
| 1   | [Legal and licensing](#1-legal-and-licensing)               | Open             | everything after it    |
| 2   | [External audit](#2-external-audit)                         | Open             | any mainnet deployment |
| 3   | [Immutability and migration](#3-immutability-and-migration) | Open             | deployment             |
| 4   | [Key custody](#4-key-custody)                               | Open             | deployment             |
| 5   | [USDC on mainnet](#5-usdc-on-mainnet)                       | Partly           | deployment             |
| 6   | [Testnet assumptions](#6-testnet-assumptions-in-the-code)   | Partly           | deployment             |
| 7   | [Fee sponsorship cost](#7-fee-sponsorship-cost)             | Partly           | first user             |
| 8   | [Rent and TTL upkeep](#8-rent-and-ttl-upkeep)               | Partly           | first user             |
| 9   | [Passkey recovery](#9-passkey-recovery-and-domain-loss)     | Open             | first user             |
| 10  | [Monitoring and incidents](#10-monitoring-and-incidents)    | Partly           | first user             |
| 11  | [Backups](#11-backups)                                      | Open             | first user             |
| 12  | [Supply chain](#12-dependency-supply-chain)                 | Partly           | deployment             |
| 13  | [Data protection](#13-data-protection)                      | Partly           | first user             |
| 14  | [Staged rollout](#14-staged-rollout-with-limits)            | Open             | more than a pilot      |
| 15  | [Rollback](#15-rollback)                                    | Done for testnet | first user             |

## 1. Legal and licensing

- **State:** open. No legal advice has been taken. This section only names questions; it gives no
  answer and no opinion.
- **Evidence:** the privacy notice is a draft nobody with legal training has reviewed
  (`docs/LIMITATIONS.md`, "Holding page and waitlist").
- **Known fact to start from:** Türkiye's central bank published the "Regulation on the Disuse of
  Crypto Assets in Payments" in the
  [Official Gazette of 16 April 2021, no. 31456](https://resmigazete.gov.tr/eskiler/2021/04/20210416-4.htm).
  It says crypto assets may not be used in payments, directly or indirectly, and bars services
  built for that. The team is in Istanbul.
- **Questions for a lawyer:**
  1. Does that regulation, or any later rule, reach Arrha when the merchant is in Türkiye, when
     only the guest is, or when only the team is?
  2. Is writing and hosting this software a regulated service (payment service, e-money, custody
     or crypto-asset service) in Türkiye, the EU (MiCA, PSD2 and what follows it), the UK or the US?
     Does the answer change because the payer's own contract holds the funds and Arrha has no key?
  3. Does paying a user's network fees, or running the only fee sponsor, change that answer?
  4. Who must identify customers and screen for sanctions, and at what point?
  5. Which consumer rules apply to a hold: disclosure, cancellation, refunds, disputes?
  6. Do Circle's terms, and the licences of the dependencies and the `NOTICE` file, allow
     commercial use as planned? The project itself is Apache-2.0.
  7. Which entity signs contracts and carries liability?
- **Done means:** a written opinion for each launch country, with the countries that are out named.
- **Depends on:** the choice of launch countries and of a legal entity.
- **Decides:** the owner, on a lawyer's written advice.

## 2. External audit

- **State:** open. There were internal reviews only; they found three Critical flaws: two in the hold
  accounting and one in the guard's rule changes (M6, M7b and M11b in `docs/threat-model.md`), which is a reason to expect more, not fewer.
- **Evidence:** `SECURITY.md` ("Not audited"), `ROADMAP.md`. Contract tests, including the seeded
  model tests: `pnpm contracts:test`.
- **Done means:** an independent Soroban audit of `arrha-policy` and `arrha-factory` with the exact
  Smart Account Kit wasm they run on; a review of `packages/relay` and `verifyHold` in
  `packages/sdk`; every finding fixed or accepted in writing; the audited wasm hash equal to the
  deployed one; the report public.
- **Depends on:** a contract freeze (gate 3) and a budget.
- **Decides:** the owner chooses the auditor; the auditor decides what is resolved.

## 3. Immutability and migration

- **State:** open. Both contracts are immutable on purpose: no admin, no upgrade entry point, no
  pause (`grep -rnE "update_current_contract|fn (upgrade|admin|pause)" contracts/arrha-*/src`
  finds nothing). A flaw therefore cannot be patched in place. A guarded wallet cannot change its
  policy either.
- **Evidence:** on 21 and on 24 Dec 2026 a Critical fix needed a new policy and a new factory, and every wallet
  of the old factory was left behind: "a guest makes a new wallet" (`DEPLOYMENT.md`,
  "Superseded on 24 Dec 2026"). On testnet that cost nothing. On mainnet the money is in it.
- **Done means:**
  - a written decision: stay immutable, or accept a time-locked upgrade and the trust it asks for;
  - a tested way for a payer to move free funds to a wallet of a new factory, and to let running
    holds finish on the old one;
  - relay, app and SDK able to serve the old and new factory together during a move;
  - a deployment that anyone can rebuild to the same wasm hash.
- **Depends on:** the audit scope, since the upgrade choice changes what is audited.
- **Decides:** the owner, with the auditor's view.

## 4. Key custody

- **State:** open.
- **Evidence:** there is no contract admin key to lose. The keys that exist: the fee sponsor secret,
  a hot key in one root-owned file on one server (`DEPLOYMENT.md`, "The hosted app"); the beta
  gate's signing key in the same file; the deployer identity on a personal machine; and the demo
  merchant key, which the desk keeps in the browser tab's `sessionStorage`
  (`docs/LIMITATIONS.md`).
- **Done means:**
  - the sponsor key in a key service or behind a separate signer, holding only a few days of fees,
    refilled by hand from an account whose key is offline;
  - a rehearsed rotation of the sponsor key;
  - merchant keys in the merchant's own wallet or custody. The demo key must not exist on mainnet:
    whoever has it can capture every open hold of that hotel, and receives the money;
  - more than one person able to act, and none able to act alone, for the refill account and for
    the domain.
- **Depends on:** a merchant wallet integration, which is not built.
- **Decides:** the owner.

## 5. USDC on mainnet

- **State:** partly. The asset is known; its issuer's powers are not handled by the app.
- **Evidence:** Circle lists the
  [Stellar mainnet issuer](https://developers.circle.com/stablecoins/usdc-contract-addresses)
  (`GA5ZSEJY…4KZVN`). Read from public Horizon on 24 Dec 2026, that account and the testnet issuer
  have the same flags: `auth_required: false`, `auth_revocable: true`,
  `auth_clawback_enabled: false`, `auth_immutable: false`.
- **What that means for a hold**, by the
  [Stellar Asset Contract rules](https://developers.stellar.org/docs/tokens/stellar-asset-contract):
  - **Authorization:** none is needed to receive USDC today. A merchant with a classic `G…` account
    still needs a USDC trustline, or the capture fails.
  - **Freeze:** the issuer can take away an address's authorization. A frozen wallet keeps its
    balance, `held_total` stays the same and `verifyHold` still passes, because it does not ask the
    token whether the account is authorized (`packages/sdk/src/verify.ts`). The capture then fails.
    A frozen merchant cannot be paid either.
  - **Clawback:** off today, and it is recorded per balance when the balance is created. The flags
    are not immutable, so Circle could turn it on for balances created later.
- **Done means:** `verifyHold` (or the desk) reads the token's `authorized` for the wallet and the
  merchant and says so; a contract test captures from a frozen wallet and shows the failure is
  clean and the hold survives an unfreeze; the merchant terms say a hold is not a guarantee against
  the issuer; the issuer's flags are watched (gate 10).
- **Depends on:** gates 1 and 2.
- **Decides:** the owner; Circle decides about any freeze.

## 6. Testnet assumptions in the code

- **State:** partly. The network is locked to testnet in the fee sponsor, in the web app's settings
  and chain reader, and in the SDK's merchant client. None of the rest should be made
  configurable before the gates above are closed.
- **Done means:** each row is replaced by a reviewed mainnet value or removed, in one change that
  also removes the guard test on purpose.
- **Depends on:** gates 1 to 5. **Decides:** the owner.

| Where                                                                                    | What it assumes                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/lib/arrha/config.ts:16`                                                    | Testnet passphrase, as a literal                                                                                                                                                                                                |
| `packages/sdk/src/network.ts:12`, `packages/sdk/src/client.ts:347`                       | The client and the feed accept testnet only. The low-level reader and signer refuse the public network but allow others, for a local network. `packages/sdk/src/wallet.ts:45` only computes an address and takes any passphrase |
| `packages/relay/src/config.ts:95`, `:342`                                                | Testnet passphrase, as a literal                                                                                                                                                                                                |
| `packages/relay/src/config.ts:12`, `:14`, `:20`, `:25`, `:247`                           | Testnet verifier, USDC issuer, factory, policy, asset contract                                                                                                                                                                  |
| `packages/relay/src/config.ts:340`, `:341`                                               | Default RPC and Horizon. Any URL is accepted; a wrong one cannot sign for another network                                                                                                                                       |
| `packages/relay/src/faucet.ts`                                                           | A test-USDC faucet that buys on the testnet DEX. Must not exist on mainnet                                                                                                                                                      |
| `apps/web/src/lib/arrha/config.ts:13`, `:67`, `:68`, `:83`, `:85`                        | Network name, policy, USDC, RPC and passphrase defaults                                                                                                                                                                         |
| `apps/web/src/lib/arrha/chain/reader.ts:121`, `:130`                                     | Refuses any other passphrase                                                                                                                                                                                                    |
| `apps/web/src/lib/arrha/chain/merchant.ts:206`                                           | Friendbot funds the merchant's account                                                                                                                                                                                          |
| `apps/web/src/lib/csp.ts:20` to `:22`                                                    | The browser may only reach testnet RPC, friendbot and a testnet indexer                                                                                                                                                         |
| `apps/web/src/lib/passkey/smart-account.ts:118`                                          | Passkeys are named "Arrha (testnet)"                                                                                                                                                                                            |
| `apps/web/src/lib/fx/reflector.ts:27`                                                    | Testnet price oracle                                                                                                                                                                                                            |
| `apps/web/src/lib/testnet-proof.ts:10`, `apps/web/src/app/(site)/developers/page.tsx:29` | Explorer links and sample code                                                                                                                                                                                                  |
| `packages/sdk/src/constants.ts:11`, `:14`, `:20`                                         | Testnet policy, USDC and factory                                                                                                                                                                                                |
| `deploy/app/build.env:5` to `:7`, `apps/web/.env.example:6`, `.env.example:5`            | Testnet settings                                                                                                                                                                                                                |
| `deploy/app/sponsor-refill.mjs:17` to `:19`                                              | Refills the sponsor from friendbot, and refuses another network                                                                                                                                                                 |
| `packages/relay/scripts/init-sponsor.ts:19`, `packages/relay/scripts/demo.ts:23`         | Friendbot-funded sponsor for the local demo                                                                                                                                                                                     |
| `contracts/arrha-policy/src/storage.rs:8`, `contracts/arrha-factory/src/storage.rs:43`   | A day is 17,280 ledgers (5 s each). Same in `packages/relay/src/config.ts:73`, `packages/sdk/src/constants.ts:26`, `apps/web/src/lib/arrha/chain/ledger-time.ts:20`                                                             |

## 7. Fee sponsorship cost

- **State:** partly. The sponsor has an allowlist, a ceiling per action, a daily budget and rate
  limits, all fail-closed. What it would cost on mainnet has not been measured.
- **Evidence:** ceilings of 2 XLM for a wallet, 1.5 XLM for a hold and 0.6 XLM for other calls
  (`packages/relay/src/config.ts:38`, `:48`, `:55`) and 50 XLM a day by default. On 22 Dec 2026
  testnet rent rose about 200 times in a day: 169 XLM for a wallet and 55 XLM for a capture that
  evening (`docs/LIMITATIONS.md`, "Fee sponsor and faucet"). The same mechanism exists on mainnet.
- **Fail closed:** a send with no answer keeps its fee in the daily budget, as it may have landed.
  An RPC that simulates but never answers a send can therefore stop sponsorship for the rest of
  the 24-hour window (`docs/LIMITATIONS.md`).
- **Done means:** the cost of one full stay (wallet, hold, capture, release) measured by read-only
  simulation on mainnet; a price model that says who pays; a decision on what happens when fees
  spike. A merchant must be able to capture and release **without** the sponsor, paying its own fee,
  or a sponsor outage near expiry costs the merchant the hold.
- **Depends on:** gate 3 (final wasm) and gate 4 (sponsor key).
- **Decides:** the owner.

## 8. Rent and TTL upkeep

- **State:** partly. Shared contracts are extended by a daily timer; users' wallets are not.
- **Evidence:** `deploy/app/arrha-ttl-extend.timer`, with a cap of 100 XLM a run, about 180 days
  ahead. `pnpm check:fees`
  fails under 14 days of TTL, but a person has to run it. On 22 Dec the policy was found 6 days
  from archival (`docs/sealed-fixes.md`). A wallet's own instance and a new hold's rule get only
  7 days and nothing extends them, so a longer hold can run on archived entries; what the capture
  then costs has not been measured (`docs/LIMITATIONS.md`, "Storage TTL").
- **Done means:** a hold's entries live at least as long as the hold, paid for at approval; a
  capture from an archived wallet measured and under the ceiling; the upkeep runs from two places;
  a missed run alerts someone; the cap is set for mainnet rent.
- **Depends on:** gate 7 for the money, gate 10 for the alert.
- **Decides:** the owner.

## 9. Passkey recovery and domain loss

- **State:** open. This is the gate where a user can lose money with nobody at fault.
- **Evidence:** a passkey belongs to the host name `arrha.app` (`deploy/app/build.env`,
  `NEXT_PUBLIC_WEBAUTHN_RP_ID`). It comes back only if the user's phone or password manager synced
  it. Every signer of the wallet's main rule must sign, so a second passkey is not a spare: both
  are then needed (`docs/LIMITATIONS.md`).
- **What is not solved:** a user who loses an unsynced passkey loses the free balance for good. If
  the domain lapses or is taken, no wallet can sign, and whoever holds the domain can show users a
  page that asks their real passkey to sign. A merchant can still capture until expiry: it needs
  neither the domain nor the passkey.
- **Done means:** a recovery design (a threshold rule, a recovery key or a waiting period) that is
  audited and cannot be used to escape a hold; the domain registered for years ahead with a lock,
  two owners and an expiry alarm; a documented way to sign without the website; users told all of
  this before their first deposit.
- **Depends on:** gates 2 and 3, because recovery changes the wallet's rules.
- **Decides:** the owner, with the auditor.

## 10. Monitoring and incidents

- **State:** partly, for testnet only. A public check of the service runs every 3 hours and a watch
  over the holds themselves every 6 hours; both mail one person ([`OPERATIONS.md`](OPERATIONS.md)).
  Nobody is on call. The watch sees events of about the last 7 days.
- **Evidence:** `.github/workflows/live-check.yml`, `.github/workflows/hold-watch.yml`; what is watched, what is not and in which order to
  build it: [`monitoring-plan.md`](monitoring-plan.md). `SECURITY.md` promises an answer to a report
  "within a few days".
- **Done means:** alerts that reach a phone for: site and relay down, sponsor balance, budget at
  80 %, TTL, refusals by reason, RPC lag, a hold whose wallet balance is under its held total, a
  change of the USDC issuer's flags. A written runbook for a contract flaw, a leaked sponsor key, a
  hijacked domain, an RPC outage and a fee spike, each tried once. A named person on duty, and a
  way to reach merchants with open holds.
- **Depends on:** at least two people. **Decides:** the owner.

## 11. Backups

- **State:** open.
- **Evidence:** holds and money are on chain and need no backup from Arrha. Off chain, the relay's
  limits, budgets and wallet record are one SQLite file, copied daily since 25 Dec 2026 onto the same
  disk ([`OPERATIONS.md`](OPERATIONS.md), "Backups"); the merchant's list of requests lives in
  one browser; the waitlist has no backups on purpose (`deploy/README.md`).
- **Done means:** a decision per store, written down: what is copied, how often, encrypted where,
  for how long, and how a deletion request reaches the copies. A timed restore on a clean server.
  The desk able to rebuild its open holds from the chain alone: event history at an RPC lasts about
  a week, so that needs an indexer or its own store.
- **Depends on:** gate 13. **Decides:** the owner.

## 12. Dependency supply chain

- **State:** partly.
- **Evidence:** both lockfiles are committed and CI installs with `--frozen-lockfile` and
  `--locked`; every GitHub Action is pinned to a commit; only `better-sqlite3` may run an install
  script (`pnpm-workspace.yaml`). A workflow of its own runs `cargo deny` and `pnpm audit` (production,
  high or worse) every week and when a lockfile changes; it does not block a merge. `pnpm audit` on 25 Dec 2026 reports
  nothing. `@stellar/stellar-sdk` pins `axios@1.20.0` and `typedoc` (SDK docs only) asks for
  `minimatch` 10, both with known advisories, so `pnpm-workspace.yaml` overrides them with
  `axios` 1.22.0 and `minimatch` 11.0.13, and a test keeps older ones out of the lockfile. The
  `axios` faults could not be reached here: the SDK's default build uses `feaxios` (fetch), and no
  file imports its `./axios` entry points.
  `cargo audit` and `cargo deny` ran on the contracts on 25 Dec 2026: two advisories, both in the test
  host only ([`static-scan.md`](static-scan.md)).
- **Done means:** both audits blocking a release on a high advisory without a written exception; signed
  or attested releases; the Smart Account Kit, OpenZeppelin and WebAuthn verifier code in the audit
  scope, as wallets trust them fully; the mainnet verifier contract checked against its source.
- **Depends on:** nothing. The rest can start now. **Decides:** the owner.

## 13. Data protection

- **State:** partly.
- **Evidence:** the waitlist stores only the email, the time and the notice version. Request links
  carry the merchant's name, the amount and a reference, unsigned and readable by anyone who has the
  link. On chain, a wallet's holds, merchants and amounts are public and cannot be erased.
- **Questions for a lawyer:** how KVKK and GDPR apply; who is controller and who is processor
  between Arrha and a hotel; whether a wallet address tied to a stay is personal data and what that
  means for the right to erasure; where the server may be and what a transfer abroad needs; how
  long records must, and may, be kept.
- **Done means:** a reviewed notice and processing record, agreements with processors, no personal
  data in on-chain fields (the hold's rule name included), and a tested deletion process.
- **Depends on:** gate 1. **Decides:** the owner, on a lawyer's advice.

## 14. Staged rollout with limits

- **State:** open. The contract has no limit on the size of a hold beyond the wallet's balance, and
  the factory deploys a wallet for anyone.
- **Evidence:** `contracts/arrha-policy/src/hold.rs`; the only limits are 14 holds a wallet and
  31 days a hold.
- **Done means:** each stage has a written limit, an exit test and a stop rule. The amounts are the
  owner's to set. Suggested order:
  1. the final wasm on testnet, unchanged, for some weeks;
  2. mainnet with the team's own small sums;
  3. one or two merchants who signed up knowingly, a low cap per hold and in total;
  4. a wider group, only after a quiet period and a second look by the auditor.

  Someone has to enforce the caps. The app and the relay can refuse larger holds, but a user can go
  around both. A cap in the contract is binding and must be decided before the audit.

- **Depends on:** gates 1 to 13. **Decides:** the owner, at each stage.

## 15. Rollback

- **State:** done for testnet as far as the app goes. The contracts cannot be rolled back.
- **Evidence:** each release is its own folder and a symlink picks one; the last stays on disk
  (`DEPLOYMENT.md`). No timed rollback drill is recorded.
- **Done means:** the app rolled back in a drill, with the time written down; database changes that
  the previous release can still read; a switch that stops **new** holds while captures and
  releases go on, tried in a drill (stopping the relay today stops all of them); for a contract
  flaw, the migration of gate 3 with messages prepared.
- **Depends on:** gates 3 and 10. **Decides:** the owner.

## What can start now

These need no lawyer, auditor or money: vulnerability checks in CI (12), the frozen-wallet test and check (5), the cost of a
capture from an archived wallet (8), alerts for the jobs that already fail with exit code 1 (10),
and a rollback drill (15).
