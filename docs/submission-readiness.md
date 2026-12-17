# Submission readiness: first pass (17 Dec 2026)

An early check of what a judge meets: a clean clone, the docs, and the repository's history.
Run against `main` at `6196161`. Re-run before submission.

## Clean-clone run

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
4. **The testnet path was one long command.** Added `pnpm dev:testnet` with the four public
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

- **Contract IDs and wasm hashes:** the policy (`CAU4OLZJ…II3FY`) and factory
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

| Check                                    | Tree                                               | History                                                                                                                                  |
| ---------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Stellar secret keys (`S…`, 56 chars)     | none                                               | none                                                                                                                                     |
| Private keys, PEM, tokens, `.env` files  | none                                               | none ever added (only `.env.example` files)                                                                                              |
| Server IP (the `arrha.app` A record)     | none                                               | none                                                                                                                                     |
| Other IPs                                | test values only (`1.1.1.1`, documentation ranges) | same                                                                                                                                     |
| Personal emails                          | none                                               | none; only the noreply author, `hello@` and `security@arrha.app`, and `example.com` test addresses                                       |
| Em dashes outside the three exempt files | none                                               | 33 commits added lines with one before the rule (all on 17 Dec); no commit message has one                                               |
| "earn", "yield", "interest" wording      | only the rules that forbid them                    | one line in an early `docs/scf/traction-plan.md` ("measure interest, not demand"), removed in "Avoid the word interest in traction plan" |
| Author and committer not `gizdusum`      | n/a                                                | none (121 of 121 are `gizdusum <gizdusum@users.noreply.github.com>`)                                                                     |
| `Co-Authored-By` trailers                | n/a                                                | none (the phrase appears only in the rule text of `the project rules` and `docs/HANDOFF.md`)                                                     |
| Commit dates                             | n/a                                                | all on 17 Dec 2026, inside the hackathon window                                                                                          |

History was not rewritten. The only historic findings are the em dashes and the one
"interest" line, both already gone from the tree; rewriting history for them is the owner's
call.
