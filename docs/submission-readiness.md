# Submission readiness: first pass (17 Dec 2026)

An early check of what a judge meets: a clean clone, the docs, and the repository's history.
Run against `main` at `6196161`. Re-run before submission. The testnet clean-clone run below is
from 18 Dec.

> **A record of 17 and 18 Dec 2026, not today's state.** The run below used the first deployment
> (policy `CAU4OLZJ…II3FY`, factory `CCDOAQUI…RH5B`), which was replaced on 21 Dec and again on 24 Dec
> and must not be used; current IDs are in [`DEPLOYMENT.md`](../DEPLOYMENT.md). The faucet then gave
> 50 test USDC and gives 250 today, the desk's setup button now reads "Set up the front desk", and the
> repository has been public since 20 Dec 2026. A run on today's contracts is in
> [`docs/testnet.md`](testnet.md).

## Clean-clone run on Stellar testnet (18 Dec 2026)

`pnpm demo` now starts the app on Stellar testnet; the mock is `pnpm demo:offline`. Proof that
the README's "How to run" works as written, from nothing:

- `git clone` of the branch that made testnet the default into an empty temp directory. Every
  later step ran with `HOME` pointed at another empty directory, so there was no
  `~/.arrha/testnet.env` and no pnpm store, as on a judge's machine (the clone itself used the
  normal `HOME`, because the repository is still private). macOS (Apple silicon), Node 25.6.1,
  pnpm 10.22; Playwright used the machine's cached Chromium.
- `pnpm demo`: install 30 s (455 packages, empty store). The script found the testnet RPC
  healthy, had no sponsor key, ran `sponsor:init` (new key
  `GBSIIOL62NJKVKOQ3XSMCG4NW77SDE7OAXYH3DVJXBFQASPDJN5VIOO5`, funded by friendbot, written to
  `$HOME/.arrha/testnet.env` with mode 600) and started the app. The log printed the public
  key only: the secret appears 0 times in it. `git status` in the clone stayed clean.
- The app opened in testnet mode: `/merchant` shows "Set up testnet merchant account" and no
  Mock badge, and `/api/relay` answers a bad body with `INVALID_PARAMS`, not
  `503 NOT_CONFIGURED`.
- The README's testnet test, pointed at that running server:
  `E2E_BASE_URL=http://localhost:3100 pnpm --filter @arrha/web test:e2e:testnet`. One test,
  passed in 1.3 min: a guest wallet created with a passkey (Playwright virtual authenticator),
  faucet, a 20 USDC hold, a 1 USDC send, a 5 USDC capture, a 16 USDC over-capture refused by
  the network, and release of the rest.
- A second `pnpm demo` reused the key ("Using testnet fee sponsor GBSIIOL6…"), still one
  secret line in the file. `pnpm demo:offline` in the same clone showed the Mock badge, and the
  next `pnpm demo` was back on testnet. With `STELLAR_RPC_URL` pointed at a closed port,
  `pnpm demo` stopped with "Stellar testnet RPC … is unreachable" and pointed to
  `pnpm demo:offline` (exit 1).

Transactions of that run. Each was checked on stellar.expert and decoded from the network's
own record (contract call and events):

| Step                       | Transaction                                                                                                                    | What the chain shows                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Sponsor funded (friendbot) | [`8dc254f9…d596`](https://stellar.expert/explorer/testnet/tx/8dc254f9cca8901d059bfd91d83038911d0f52bf051bbd2ebcd8e8e48551d596) | `create_account` for the new sponsor.                                                                                            |
| Guest wallet created       | [`5c1a8822…3fc7`](https://stellar.expert/explorer/testnet/tx/5c1a8822c93665bc5f2a4507df167d2aed7a949d0b3a6014a6f0ce9deb6d3fc7) | `factory.deploy` (`CCDOAQUI…RH5B`) made wallet `CD5IXV4L…US3X` with one passkey signer; `guard_installed` (rule 0, Circle USDC). |
| Faucet refill              | [`55a45331…787f`](https://stellar.expert/explorer/testnet/tx/55a453318e9b25bd5fd6af6ec2ebbe4e6771106ba66f9d4f5ed087b703ba787f) | The new sponsor's USDC trustline and a path payment from testnet XLM.                                                            |
| Faucet drip                | [`d90562aa…e908`](https://stellar.expert/explorer/testnet/tx/d90562aa49794cb6dbebb3a99cf97a015dc2afac320351a94fe497c354f3e908) | USDC `transfer` of 50 to the wallet.                                                                                             |
| Merchant set up            | [`c8e35839…7795`](https://stellar.expert/explorer/testnet/tx/c8e3583946c509633e9249756943bee4f19f3bdcba829523bf1a1366b49b7795) | Merchant `GAXPT6AH…U5DJ` (friendbot-funded) adds its USDC trustline.                                                             |
| Hold approved (passkey)    | [`666e265d…69d6`](https://stellar.expert/explorer/testnet/tx/666e265d9c76499a22f93933f2103436be2dbca8760d63513f5562e088cd69d6) | `add_context_rule` signed by the passkey; `hold_created`: 20 USDC, rule 1, valid until ledger 6304794.                           |
| Send while held            | [`08681d09…5187`](https://stellar.expert/explorer/testnet/tx/08681d09052ec22bfc4bdbfb7a2cbedb4841df3aa587bc62124384e5d09a5187) | Wallet `execute` of a 1 USDC `transfer` from the free balance.                                                                   |
| Capture                    | [`e391ee6a…4780`](https://stellar.expert/explorer/testnet/tx/e391ee6a617490d14eb1721911f3c8fde8b507b1b86bfbd4e43b94a52b704780) | `hold_captured`: 5 USDC, 15 left; a 5 USDC `transfer` to the merchant.                                                           |
| Release                    | [`53b13f05…bbb5`](https://stellar.expert/explorer/testnet/tx/53b13f058291a5b8be2397450ad0e5761cd125d18e3e8d480e0c5ba9ba84bbb5) | `policy.release`; `hold_released`: 15 USDC free again.                                                                           |

The merchant account ends with 6 USDC (the 1 USDC send and the 5 USDC capture). The sponsor
paid the fees of every transaction except the merchant's own trustline.

What runs where: CI runs the contract tests in the Soroban test environment, the TypeScript
unit tests against fakes and the Playwright e2e on the mock backend; it has no sponsor key, so
it never touches testnet. The testnet runs are manual: `e2e/hold-flow.testnet.spec.ts` above,
`scripts/testnet-e2e` (the deployed arrha-policy, or a fresh deploy of the built wasm) and
`packages/relay/test/testnet.e2e.ts` (README, "Tests").

## Clean-clone run (mock, 17 Dec 2026)

`git clone` of `gizdusum/arrha` into an empty temp directory, then the README's "How to run"
as written, on macOS (Apple silicon), Node 25.6.1, pnpm 10.22. Not re-timed on Node 24 (not installed on
the test machine); the install is dominated by downloads, so the version should matter little.

| Step                                           |     Time | Result                                 |
| ---------------------------------------------- | -------: | -------------------------------------- |
| `git clone`                                    |      4 s | ok                                     |
| `pnpm install`, empty pnpm store               |     33 s | ok (sharp and better-sqlite3 prebuilt) |
| `pnpm install`, warm pnpm store                |      3 s | ok                                     |
| `pnpm dev` until `/` answers 200               |      4 s | ok; `/wallet` and `/merchant` 200      |
| `pnpm typecheck`, `pnpm test`, `pnpm test:e2e` | 10 s e2e | all pass (443 unit, 7 e2e)             |

The mock demo needs no secrets: it was also started with `HOME` pointed at an empty directory
(so `~/.arrha/testnet.env` could not be read). Pages load, and `/api/relay` answers `503
NOT_CONFIGURED` instead of failing, which the mock never calls.

Friction found, and what changed:

1. **Two commands, not one.** The README said `pnpm install` then `pnpm dev`. Added
   `pnpm demo` (`pnpm install --frozen-lockfile && pnpm dev`), which works on a clone with no
   `node_modules`.
2. **Node version.** The README said Node 22 while CI runs 24. Root `engines` is now
   `>=22.18` (the production VPS runs Node 22, and a stricter workspace `engines` can fail
   `pnpm install` there), the README says "Node 22.18+ (24 recommended)" and a new `.nvmrc`
   pins 24 for development.
3. **pnpm itself.** Node 25 no longer ships corepack, so `corepack enable` does not exist
   there. The README now gives `npm install -g pnpm@10` as the fallback.
4. **The testnet path was one long command.** (Superseded on 18 Dec: testnet is now the default
   of `pnpm demo`, and `pnpm dev:testnet` is gone.) Added `pnpm dev:testnet` with the four public
   values, and a separate README section that says which variables it sets, where the one
   secret lives (`~/.arrha/testnet.env`, written by `sponsor:init`) and that it never enters
   git.
5. **Root `.env.example` was stale.** It told readers to copy it to `.env.local`, which nothing
   loads, and listed `ARRHA_HOLD_POLICY_ID`, `ARRHA_GUARD_POLICY_ID` and `STELLAR_NETWORK`,
   which no code reads. It now says where the relay reads settings from and lists only names
   the code uses.
6. Not fixed, harmless: Next.js prints its telemetry notice on the first `pnpm dev`; Playwright
   needs `playwright install chromium` once (the README says so).

## Docs audit

Checked against the code and the chain on `main`:

- **Contract IDs and wasm hashes (superseded 21 Dec 2026 and again 24 Dec, see `DEPLOYMENT.md`; current policy
  `CDO56TTN…HST3V`, wasm `356f3302…d48f`, factory `CAZIOK6I…PJID`):** the policy (`CAU4OLZJ…II3FY`) and factory
  (`CCDOAQUI…RH5B`) were fetched from testnet; their wasm sha256 equals a fresh
  `pnpm contracts:build` of `main` (`48bd8427…8cda`, `1179ee0f…4ca8`). Wasm sizes in
  `docs/testnet.md` match (27 254 and 5 696 bytes).
- **Test names:** every test function named in `docs/threat-model.md`, `docs/testnet.md` and
  `docs/LIMITATIONS.md` exists.

Fixed:

| File                                        | Was                                                                                               | Now                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `README.md`                                 | layout lists `arrha-hold`, `arrha-guard`, `arrha-escrow`; web "not scaffolded yet"; relay missing | the real crates and packages                           |
| `README.md`                                 | holding page "no JS"                                                                              | one small script (`river.js`, CSP `script-src 'self'`) |
| `README.md`                                 | "Testnet deployments: None yet"                                                                   | policy and factory IDs, wasm hashes, test counts       |
| `docs/LIMITATIONS.md`                       | 107 policy tests (57, 42, 8)                                                                      | 110 (57, 42, 8, 3 factory), factory 11 more            |
| `docs/LIMITATIONS.md`, `apps/web/README.md` | "purple" Mock badge                                                                               | orchid, as in `docs/brand.md`                          |
| `docs/threat-model.md`                      | test files `unit.rs`, `integration.rs`, `batch.rs`                                                | also `factory.rs` and the factory crate's tests        |
| `docs/quality-report.md`                    | numbers from the first run only                                                                   | a current-status section on top                        |

Nothing describing the violet brand or `script-src 'none'` is left in the checked docs;
`deploy/README.md` mentions `'none'` only as the header it replaces. `docs/brand.md` matches
`globals.css` tokens (Bosphorus night).

## Hygiene scan (working tree and all 121 commits)

| Check                                    | Tree                                               | History                                                                                                                        |
| ---------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Stellar secret keys (`S…`, 56 chars)     | none                                               | none                                                                                                                           |
| Private keys, PEM, tokens, `.env` files  | none                                               | none ever added (only `.env.example` files)                                                                                    |
| Server IP (the `arrha.app` A record)     | none                                               | none                                                                                                                           |
| Other IPs                                | test values only (`1.1.1.1`, documentation ranges) | same                                                                                                                           |
| Personal emails                          | none                                               | none; only the noreply author, `hello@` and `security@arrha.app`, and `example.com` test addresses                             |
| Em dashes outside the three exempt files | none                                               | 33 commits added lines with one before the rule (all on 17 Dec); no commit message has one                                     |
| "earn", "yield", "interest" wording      | only the rules that forbid them                    | one line in an early SCF planning note ("measure interest, not demand"), removed in "Avoid the word interest in traction plan" |
| Author and committer not `gizdusum`      | n/a                                                | none (121 of 121 are `gizdusum <gizdusum@users.noreply.github.com>`)                                                           |
| `Co-Authored-By` trailers                | n/a                                                | none (the phrase appeared only in the text of the rule that forbids it)                                                        |
| Commit dates                             | n/a                                                | all on 17 Dec 2026, inside the hackathon window                                                                                |

History was not rewritten. The only historic findings are the em dashes and the one
"interest" line, both already gone from the tree; rewriting history for them is the owner's
call.

## Pre-public sweep (18 Dec 2026, before the repository goes public)

Scope: every blob reachable from any ref (156 commits, 766 file versions, all remote branches
included), every commit message, and the working tree at `e1e97ef`. Neither gitleaks nor
trufflehog is installed on this machine, so the scan used regular expressions over every
version of every file, listed below. Nothing sensitive was found, so history was not touched.

| Check                         | Method                                                                                                                                 | Result                                                                                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stellar secret keys           | `S[A-Z2-7]{55}` on every file version and every commit message                                                                         | none                                                                                                                                                                |
| Seed phrases                  | "mnemonic", "seed phrase", "recovery phrase", "bip39"                                                                                  | only the project rule and a wallet UI line telling users there is no seed phrase                                                                                    |
| Tokens and private keys       | GitHub (`ghp_`, `github_pat_`), `sk-`, Slack, AWS, Google, Resend prefixes; `BEGIN … PRIVATE KEY`; `secret=`/`token=` with long values | none (three `token` matches are test variable names for contract IDs)                                                                                               |
| `.env` and key files          | every path ever added                                                                                                                  | only `.env.example` and `apps/web/.env.example`; `.env` and `.env.*` are git-ignored                                                                                |
| Server IP                     | the current A and AAAA records of `arrha.app`, `www` and `staging` looked up and searched for                                          | not present                                                                                                                                                         |
| Other IPs                     | IPv4 pattern                                                                                                                           | test values only: documentation ranges (`192.0.2.x`, `198.51.100.x`, `203.0.113.x`), private test addresses, `127.0.0.1`, well-known resolvers used as fake clients |
| Personal email and name       | email pattern; the owner's personal address and surname                                                                                | not present. Emails: the noreply author, `hello@` and `security@`, and `example.com` / `example.org` tests                                                          |
| Internal paths and hosts      | `/Users/…`, `/home/…`, `C:\Users\…`; other hosted sites on the same server; provider name                                              | none                                                                                                                                                                |
| Em dashes                     | `pnpm lint:dashes`                                                                                                                     | none in the tree outside the three exempt files; the early ones in history stay (owner's decision)                                                                  |
| Stellar logo, SDF affiliation | "SDF", "Stellar Development Foundation", "official", "partner", "powered by"; the two SVG icons opened                                 | only the rules that forbid them; both icons are Arrha's own "A" mark                                                                                                |
| "earn", "yield", "interest"   | whole-word search, tree and history                                                                                                    | only the rules that forbid them and this report; the one early "interest" line stays in history (owner's decision)                                                  |
| Authors, dates, trailers      | `git log --all`                                                                                                                        | 156 of 156 authored and committed by `gizdusum <gizdusum@users.noreply.github.com>`, dated 17 or 18 Dec 2026, no `Co-Authored-By` trailer                           |
| License                       | `LICENSE`, package manifests                                                                                                           | Apache-2.0 text with "Copyright 2026 gizdusum"; every workspace package and crate says Apache-2.0                                                                   |
| Third-party code              | files not written for Arrha                                                                                                            | one: `contracts/fixtures/sak-0.11.1-account.wasm` (test fixture). There was no `NOTICE`; this pass adds one with its sources and the OpenZeppelin MIT text          |
| Code from `gizdusum/stelink`  | every Stelink blob hash compared with every Arrha blob; every source line of 45+ characters compared                                   | no shared file; 24 shared lines, all stock stellar-sdk calls, CSS grid rules or Playwright config (see below)                                                       |

Stelink: the closest match is the lazy loading of the passkey kit (`getKit` with a cached
`kitPromise`) in `apps/web/src/lib/passkey/smart-account.ts`. Both files pass the kit's own
constructor options, but the code differs (errors, configuration, loading). That is reused
knowledge, which the owner's rule allows, not copied code. The other Stelink mentions are in
docs that name it as prior experience.
