# Quality report

Re-run every gate with `pnpm check`.

## Current status (`docs/security-evidence`, 25 Dec 2026)

Counted on a Mac on that branch, which holds everything of 25 Dec up to `6e42d22`; not yet a CI run.

- Contracts: 158 tests of the two production contracts pass (147 of `arrha-policy`, 11 of
  `arrha-factory`), and the 30 of the frozen design spike. Clippy is clean.
- The wasm hashes of that build are the ones of the deployed policy and factory
  ([`DEPLOYMENT.md`](../DEPLOYMENT.md)).
- TypeScript unit tests: 1,148 pass (relay 350, web 523, sdk 230, waitlist 21, live check 13,
  holding 11).
- Playwright: 470 tests are **listed** (450 on the mock backend, 12 for the beta gate, 8 for the
  Fystack mock adapter). They were not run for this count.
- Dependencies of the contracts: `cargo audit` and `cargo deny`, triaged in
  [`static-scan.md`](static-scan.md).
- The ESLint baseline holds only the frozen `scripts/spike-e2e` (12). The Prettier baseline is
  empty. No em dashes in tracked files.
- The last CI run whose log was counted: `main` at `5a54bf6`, 24 Dec 2026
  ([run 51648256429](https://github.com/gizdusum/arrha/actions/runs/51648256429)), every job passed,
  with 184 contract, 1,090 unit and 445 Playwright tests.

The sections below are the first run, against `main` at `72976de` (17 Dec 2026, morning),
kept as the record of what the baseline started from. The advisory runs there predate the
merges of the contracts and relay branches.

## Summary (first run)

| Gate           | Command                        | Result on `main`                             | Owner of open items  |
| -------------- | ------------------------------ | -------------------------------------------- | -------------------- |
| Rust format    | `cargo fmt --check`            | 0 (spike reformatted on this branch)         | none                 |
| Clippy         | `pnpm contracts:lint`          | 0 (1 fixed in the spike test on this branch) | none                 |
| Contract tests | `pnpm contracts:test`          | 30 passed                                    | none                 |
| Wasm build     | `pnpm contracts:build`         | `arrha_spike.wasm` 16,931 bytes              | none                 |
| Prettier       | `pnpm exec prettier --check .` | 21 files differ, baselined                   | web 15, docs 6       |
| ESLint         | `pnpm lint`                    | 61 errors, baselined                         | web 49, spike-e2e 12 |
| Typecheck      | `pnpm typecheck`               | 0 (spike-e2e: 3, relaxed, see below)         | none                 |
| Unit tests     | `pnpm test`                    | web 15 passed; sdk has none                  | sdk                  |
| Build          | `pnpm build`                   | passes                                       | none                 |
| E2E            | `pnpm test:e2e`                | 5 passed, 1 skipped (opt-in testnet)         | none                 |

Violations per workstream on `main`:

| Workstream                  | ESLint | Prettier files |                                        Clippy / fmt | Other                               |
| --------------------------- | -----: | -------------: | --------------------------------------------------: | ----------------------------------- |
| web (`apps/web`)            |   49 ¹ |           15 ¹ |                                                 n/a | none                                |
| sdk (`packages/sdk`)        |      0 |              0 |                                                 n/a | no unit tests                       |
| contracts (`contracts/`)    |    n/a |            n/a | 0 on `main`; see the advisory run of `arrha-policy` | none                                |
| relay (`packages/relay`)    |    n/a |            n/a |                                                 n/a | not on `main`; see the advisory run |
| docs (manager, SCF)         |    n/a |              6 |                                                 n/a | none                                |
| spike-e2e (frozen, quality) |     12 |              0 |                                                 n/a | 3 type errors under strict flags    |

¹ Fixed on the web quality branch; see the web section.

## How the baseline works

CI must be green today while the owners fix their own files, so existing violations are
recorded and everything new fails:

- **ESLint:** [`eslint-suppressions.json`](../eslint-suppressions.json) (ESLint bulk
  suppressions) holds the counts per file and rule. A file may not get worse. After fixing,
  run `pnpm exec eslint . --prune-suppressions` and commit the smaller file. Never run
  `--suppress-all` to hide new errors.
- **Prettier:** the block at the end of [`.prettierignore`](../.prettierignore) lists files
  that predate the config. The owner runs `pnpm exec prettier --write <file>` on their own
  branch and deletes the line.
- **Warnings are errors:** every preset rule set to `warn` is promoted to `error`
  (`--max-warnings 0` is the bar anyway).

The goal is an empty suppressions file and an empty baseline block before submission.

## Tuning decisions

| Setting                                                                                   | Why                                                                                                                                          |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-confusing-void-expression` with `ignoreArrowShorthand`                                | All 13 hits on `main` were `onClick={() => setX(…)}`, which is idiomatic React.                                                              |
| `no-floating-promises` allows `node:test` `test`/`describe`/`it`                          | The test runner awaits them; flagging them is noise (5 hits in relay tests).                                                                 |
| `restrict-template-expressions` allows numbers and booleans                               | Amounts and ledgers are interpolated into messages everywhere.                                                                               |
| Clippy `missing_docs` off                                                                 | soroban-sdk macros generate public items that cannot carry docs (spec functions on each `#[contracttype]`); doc comments stay a review gate. |
| Clippy `unsafe_code = "deny"`, not `forbid`                                               | soroban-sdk macros emit `#[allow(unsafe_code)]`; `forbid` would refuse to compile.                                                           |
| Clippy `pedantic` off                                                                     | Its style lints fire on macro output (`must_use_candidate`, `needless_pass_by_value` on `Env`).                                              |
| `contracts/spike` does not opt into the workspace lint set                                | Frozen evidence for `docs/spike-results.md`, superseded by `arrha-policy`. It still passes default clippy with `-D warnings`.                |
| `scripts/spike-e2e` turns off `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` | Frozen spike script; 3 errors under the strict flags (`spike-e2e.ts` lines 68, 209, 212). Shipped packages keep both flags on.               |
| Markdown is Prettier-formatted                                                            | Docs are part of what judges read; the 6 existing docs are baselined, not excluded.                                                          |

## Web (`apps/web`): 49 ESLint errors, 15 unformatted files

**Status: resolved on the web quality branch.** All 49 errors and 15 files are fixed, and
the web entries are removed from `eslint-suppressions.json` and the `.prettierignore` baseline,
so CI enforces them. Every user action (create, cancel, approve, decline, capture, release,
send, copy, sign out) now runs through `runAction`/`useAction` and shows its failure in a
`role="alert"` message; balance refresh failures are shown too. Covered by unit tests
(`src/lib/arrha/action.test.ts`) and e2e tests for a failed approve and a failed capture. The
flaky heading lookup and other substring locators now use `exact: true`. `require-await` is
disabled in `mock-backend.ts` only, with the reason in the file. The table below is the
original finding, kept for reference.

Themes, in order of risk:

1. **Dropped promises in event handlers** (`no-misused-promises`, 7): an async `onClick` or
   `onSubmit` whose rejection nobody handles. In a payments UI a failed approve or capture must
   surface. Wrap as `onClick={() => void run()}` with a `try/catch` inside `run`.
2. **Non-null assertions** (`no-non-null-assertion`, 7): replace `x!` with a narrowing check
   that throws a typed error.
3. **Hooks** (`exhaustive-deps` 3, `set-state-in-effect` 2): stale `run` closure in
   `use-wallet.ts`; synchronous `setState` inside effects.
4. **Deprecated stellar-sdk XDR API** (`no-deprecated`, 7): `toXDR`/`fromXDR` became
   `toXdr`/`fromXdr` in v17; React's `FormEvent` type is deprecated.
5. **Mock backend methods are `async` without `await`** (`require-await`, 8): drop `async`
   and return `Promise.resolve(…)`, or keep `async` and disable the rule for that file with a
   reason.
6. Smaller: `||` instead of `??` on env config (3), unneeded optional chains (4), empty
   arrow functions (3), `import()` type annotations (2), `<img>` instead of `next/image` (1),
   one unnecessary assertion and one unnecessary template literal.

| Location                                                                                        | Rule                                                    | Message                                                                                                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/app/merchant/merchant-console.tsx:89`                                             | `@typescript-eslint/no-non-null-assertion`              | Forbidden non-null assertion                                                                                   |
| `apps/web/src/app/merchant/merchant-console.tsx:93`                                             | `@typescript-eslint/no-deprecated`                      | `FormEvent` is deprecated. FormEvent doesn't actually exist                                                    |
| `apps/web/src/app/merchant/merchant-console.tsx:117`                                            | `@typescript-eslint/no-misused-promises`                | Promise-returning function provided to attribute where a void return was expected                              |
| `apps/web/src/app/merchant/merchant-console.tsx:164`                                            | `react-hooks/set-state-in-effect`                       | Error: Calling setState synchronously within an effect can trigger cascading renders                           |
| `apps/web/src/app/merchant/merchant-console.tsx:174`                                            | `@next/next/no-img-element`                             | Using `<img>` could result in slower LCP and higher bandwidth. Consider using `<Image />` from `next/image` or |
| `apps/web/src/app/merchant/merchant-console.tsx:186`                                            | `@typescript-eslint/no-unnecessary-condition`           | Unnecessary optional chain on a non-nullish value                                                              |
| `apps/web/src/app/merchant/merchant-console.tsx:254`                                            | `@typescript-eslint/no-misused-promises`                | Promise-returning function provided to attribute where a void return was expected                              |
| `apps/web/src/app/merchant/merchant-console.tsx:254`                                            | `@typescript-eslint/no-non-null-assertion`              | Forbidden non-null assertion                                                                                   |
| `apps/web/src/app/merchant/merchant-console.tsx:266`                                            | `@typescript-eslint/no-non-null-assertion`              | Forbidden non-null assertion                                                                                   |
| `apps/web/src/app/merchant/merchant-console.tsx:291`                                            | `@typescript-eslint/no-misused-promises`                | Promise-returning function provided to attribute where a void return was expected                              |
| `apps/web/src/app/merchant/merchant-console.tsx:291`                                            | `@typescript-eslint/no-non-null-assertion`              | Forbidden non-null assertion                                                                                   |
| `apps/web/src/app/wallet/guest-wallet.tsx:47`                                                   | `@typescript-eslint/no-misused-promises`                | Promise-returning function provided to attribute where a void return was expected                              |
| `apps/web/src/app/wallet/guest-wallet.tsx:59`                                                   | `@typescript-eslint/no-misused-promises`                | Promise-returning function provided to attribute where a void return was expected                              |
| `apps/web/src/app/wallet/guest-wallet.tsx:62`                                                   | `@typescript-eslint/no-misused-promises`                | Promise-returning function provided to attribute where a void return was expected                              |
| `apps/web/src/app/wallet/guest-wallet.tsx:231`                                                  | `@typescript-eslint/no-deprecated`                      | `FormEvent` is deprecated. FormEvent doesn't actually exist                                                    |
| `apps/web/src/app/wallet/guest-wallet.tsx:253`                                                  | `@typescript-eslint/no-misused-promises`                | Promise-returning function provided to attribute where a void return was expected                              |
| `apps/web/src/app/wallet/guest-wallet.tsx:305`                                                  | `@typescript-eslint/no-unnecessary-template-expression` | Template literal expression is unnecessary and can be simplified                                               |
| `apps/web/src/components/ui.tsx:38`                                                             | `@typescript-eslint/no-unnecessary-condition`           | Unnecessary optional chain on a non-nullish value                                                              |
| `apps/web/src/lib/arrha/config.ts:41`                                                           | `@typescript-eslint/prefer-nullish-coalescing`          | Prefer using nullish coalescing operator (`??`) instead of a logical or (`\|\|`), as it is a safer operator    |
| `apps/web/src/lib/arrha/config.ts:42`                                                           | `@typescript-eslint/prefer-nullish-coalescing`          | Prefer using nullish coalescing operator (`??`) instead of a logical or (`\|\|`), as it is a safer operator    |
| `apps/web/src/lib/arrha/config.ts:43`                                                           | `@typescript-eslint/prefer-nullish-coalescing`          | Prefer using nullish coalescing operator (`??`) instead of a logical or (`\|\|`), as it is a safer operator    |
| `apps/web/src/lib/arrha/mock-backend.test.ts:129`                                               | `@typescript-eslint/no-unnecessary-condition`           | Unnecessary optional chain on a non-nullish value                                                              |
| `apps/web/src/lib/arrha/mock-backend.test.ts:130`                                               | `@typescript-eslint/no-unnecessary-condition`           | Unnecessary optional chain on a non-nullish value                                                              |
| `apps/web/src/lib/arrha/mock-backend.ts:76`                                                     | `@typescript-eslint/require-await`                      | Async method 'createHoldRequest' has no 'await' expression                                                     |
| `apps/web/src/lib/arrha/mock-backend.ts:104`                                                    | `@typescript-eslint/require-await`                      | Async method 'getHold' has no 'await' expression                                                               |
| `apps/web/src/lib/arrha/mock-backend.ts:110`                                                    | `@typescript-eslint/require-await`                      | Async method 'cancelRequest' has no 'await' expression                                                         |
| `apps/web/src/lib/arrha/mock-backend.ts:139`                                                    | `@typescript-eslint/require-await`                      | Async method 'declineHold' has no 'await' expression                                                           |
| `apps/web/src/lib/arrha/mock-backend.ts:149`                                                    | `@typescript-eslint/require-await`                      | Async method 'capture' has no 'await' expression                                                               |
| `apps/web/src/lib/arrha/mock-backend.ts:176`                                                    | `@typescript-eslint/require-await`                      | Async method 'release' has no 'await' expression                                                               |
| `apps/web/src/lib/arrha/mock-backend.ts:188`                                                    | `@typescript-eslint/require-await`                      | Async method 'listHolds' has no 'await' expression                                                             |
| `apps/web/src/lib/arrha/mock-backend.ts:198`                                                    | `@typescript-eslint/require-await`                      | Async method 'getBalances' has no 'await' expression                                                           |
| `apps/web/src/lib/arrha/mock-backend.ts:312`                                                    | `@typescript-eslint/no-unnecessary-type-assertion`      | This assertion is unnecessary since it does not change the type of the expression                              |
| `apps/web/src/lib/arrha/react.ts:7`                                                             | `@typescript-eslint/no-empty-function`                  | Unexpected empty arrow function                                                                                |
| `apps/web/src/lib/arrha/react.ts:20`                                                            | `@typescript-eslint/no-empty-function`                  | Unexpected empty arrow function                                                                                |
| `apps/web/src/lib/arrha/react.ts:46`                                                            | `@typescript-eslint/no-non-null-assertion`              | Forbidden non-null assertion                                                                                   |
| `apps/web/src/lib/arrha/xdr.test.ts:36`                                                         | `@typescript-eslint/no-deprecated`                      | `toXDR` is deprecated. Use {@link toXdr} instead                                                               |
| `apps/web/src/lib/arrha/xdr.test.ts:50`                                                         | `@typescript-eslint/no-deprecated`                      | `toXDR` is deprecated. Use {@link toXdr} instead                                                               |
| `apps/web/src/lib/arrha/xdr.test.ts:61`                                                         | `@typescript-eslint/no-deprecated`                      | `toXDR` is deprecated. Use {@link toXdr} instead                                                               |
| `apps/web/src/lib/arrha/xdr.test.ts:79`                                                         | `@typescript-eslint/no-deprecated`                      | `toXDR` is deprecated. Use {@link toXdr} instead                                                               |
| `apps/web/src/lib/arrha/xdr.ts:29`                                                              | `@typescript-eslint/no-deprecated`                      | `fromXDR` is deprecated. Use {@link XdrValue.fromXdr} instead                                                  |
| `apps/web/src/lib/passkey/smart-account.ts:24`                                                  | `@typescript-eslint/consistent-type-imports`            | `import()` type annotations are forbidden                                                                      |
| `apps/web/src/lib/passkey/smart-account.ts:72`                                                  | `@typescript-eslint/no-non-null-assertion`              | Forbidden non-null assertion                                                                                   |
| `apps/web/src/lib/passkey/smart-account.ts:72`                                                  | `@typescript-eslint/no-non-null-assertion`              | Forbidden non-null assertion                                                                                   |
| `apps/web/src/lib/passkey/smart-account.ts:92`                                                  | `@typescript-eslint/consistent-type-imports`            | `import()` type annotations are forbidden                                                                      |
| `apps/web/src/lib/passkey/use-wallet.ts:28`                                                     | `react-hooks/set-state-in-effect`                       | Error: Calling setState synchronously within an effect can trigger cascading renders                           |
| `apps/web/src/lib/passkey/use-wallet.ts:63`                                                     | `react-hooks/exhaustive-deps`                           | React Hook useCallback has a missing dependency: 'run'. Either include it or remove the dependency array       |
| `apps/web/src/lib/passkey/use-wallet.ts:73`                                                     | `react-hooks/exhaustive-deps`                           | React Hook useCallback has a missing dependency: 'run'. Either include it or remove the dependency array       |
| `apps/web/src/lib/passkey/use-wallet.ts:84`                                                     | `react-hooks/exhaustive-deps`                           | React Hook useCallback has a missing dependency: 'run'. Either include it or remove the dependency array       |
| `apps/web/src/lib/passkey/use-wallet.ts:90`                                                     | `@typescript-eslint/no-empty-function`                  | Unexpected empty arrow function                                                                                |
| **Flaky e2e:** `apps/web/e2e/smoke.spec.ts:21` looks up                                         |
| `getByRole("heading", { name: "Your wallet" })`, which also matches the `Open your wallet`      |
| heading once it renders; Playwright's strict mode then fails (1 of 3 local runs). Use           |
| `{ name: "Your wallet", exact: true }`. CI retries once, which hides it but should not have to. |

Unformatted (Prettier): `apps/web/README.md`, `apps/web/e2e/smoke.spec.ts`, |
| `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`, |
| `apps/web/src/app/merchant/merchant-console.tsx`, `apps/web/src/app/page.tsx`, |
| `apps/web/src/app/wallet/guest-wallet.tsx`, `apps/web/src/components/ui.tsx`, |
| `apps/web/src/lib/arrha/config.ts`, `apps/web/src/lib/arrha/mock-backend.test.ts`, |
| `apps/web/src/lib/arrha/mock-backend.ts`, `apps/web/src/lib/arrha/types.ts`, |
| `apps/web/src/lib/passkey/smart-account.ts`, `apps/web/src/lib/passkey/use-wallet.ts`, |
| `apps/web/tsconfig.json`. |

## SDK (`packages/sdk`)

Clean under every tool. Open against `ENGINEERING.md`: no unit tests (`test` echoes a
placeholder), no TSDoc examples, no generated API docs yet.

## Docs (manager, SCF)

Six docs were unformatted (Prettier, mostly table alignment). All six were formatted on
20 Dec 2026 and the baseline block in `.prettierignore` is gone.

## Spike e2e (`scripts/spike-e2e`, frozen): 12 ESLint errors

Baselined rather than fixed: the script is the recorded evidence for spike S6 and is not
shipped. If it is deleted before submission, delete its entries too.

| Location                             | Rule                                                | Message                                                                           |
| ------------------------------------ | --------------------------------------------------- | --------------------------------------------------------------------------------- |
| `scripts/spike-e2e/spike-e2e.ts:67`  | `@typescript-eslint/no-unsafe-enum-comparison`      | The two values in this comparison do not have a shared enum type                  |
| `scripts/spike-e2e/spike-e2e.ts:68`  | `@typescript-eslint/no-unnecessary-type-assertion`  | This assertion is unnecessary since it does not change the type of the expression |
| `scripts/spike-e2e/spike-e2e.ts:144` | `@typescript-eslint/no-deprecated`                  | `toXDR` is deprecated. Use {@link toXdr} instead                                  |
| `scripts/spike-e2e/spike-e2e.ts:202` | `@typescript-eslint/no-unsafe-return`               | Unsafe return of a value of type `any`                                            |
| `scripts/spike-e2e/spike-e2e.ts:202` | `@typescript-eslint/no-non-null-assertion`          | Forbidden non-null assertion                                                      |
| `scripts/spike-e2e/spike-e2e.ts:205` | `@typescript-eslint/no-invalid-void-type`           | void is not valid as a constituent in a union type                                |
| `scripts/spike-e2e/spike-e2e.ts:215` | `@typescript-eslint/no-unnecessary-type-conversion` | Passing a string to String() does not change the type or value of the string      |
| `scripts/spike-e2e/spike-e2e.ts:251` | `@typescript-eslint/no-non-null-assertion`          | Forbidden non-null assertion                                                      |
| `scripts/spike-e2e/spike-e2e.ts:267` | `@typescript-eslint/no-non-null-assertion`          | Forbidden non-null assertion                                                      |
| `scripts/spike-e2e/spike-e2e.ts:307` | `@typescript-eslint/no-unsafe-assignment`           | Unsafe assignment of an `any` value                                               |
| `scripts/spike-e2e/spike-e2e.ts:307` | `@typescript-eslint/no-non-null-assertion`          | Forbidden non-null assertion                                                      |
| `scripts/spike-e2e/spike-e2e.ts:307` | `@typescript-eslint/no-unsafe-member-access`        | Unsafe member access .id on an `any` value                                        |

## Advisory: branches not yet on `main`

These ran with this branch's config on the pushed heads of the other workstreams, so their
owners can fix them before merging. They are not baselined: when these branches merge, CI
will fail until they are clean.

### contracts: the `arrha-policy` branch

- **`cargo fmt --check`:** 195 hunks (`arrha-policy/src/**` 151, `spike/**` 44). Run
  `cargo fmt` after rebasing on this branch, which already formats `spike/`.
- **Opt in** with `[lints] workspace = true` in `contracts/arrha-policy/Cargo.toml`. Then
  clippy `-D warnings` reports 13:

| Location                                   | Lint                                            |
| ------------------------------------------ | ----------------------------------------------- |
| `arrha-policy/src/guard.rs:203`            | `needless_return`                               |
| `arrha-policy/src/guard.rs:215`            | `cast_possible_truncation` (`usize` → `u32`)    |
| `arrha-policy/src/hold.rs:39`              | `arithmetic_side_effects`                       |
| `arrha-policy/src/hold.rs:109`             | `arithmetic_side_effects`                       |
| `arrha-policy/src/storage.rs:75`           | `arithmetic_side_effects`                       |
| `arrha-policy/src/test/integration.rs:51`  | `arithmetic_side_effects`, `cast_possible_wrap` |
| `arrha-policy/src/test/integration.rs:260` | `bool_assert_comparison`                        |
| `arrha-policy/src/test/mod.rs:137`, `:154` | `arithmetic_side_effects`                       |
| `arrha-policy/src/test/unit.rs:65`, `:69`  | `arithmetic_side_effects`                       |
| `arrha-policy/src/test/unit.rs:777`        | `assertions_on_constants`                       |

The three in `guard.rs`, `hold.rs` and `storage.rs` are the ones that matter: amounts and
ledger arithmetic must be `checked_*` with a named error. For the test modules, put
`#[allow(clippy::arithmetic_side_effects, clippy::cast_possible_wrap)]` on the
`#[cfg(test)] mod test;` line rather than loosening the workspace. No `unwrap`, `expect` or
bare `panic!` was found in contract code.

### relay: the relay branch

- **ESLint:** 94 errors in `packages/relay`. Largest groups: `no-non-null-assertion` 26,
  `prefer-nullish-coalescing` 14, `require-await` 10, `prefer-optional-chain` 10,
  `no-unnecessary-condition` 10, `prefer-includes` 7, `no-deprecated` 7 (Zod 4 `z.string().url()`
  → `z.url()`, `message` → `error`; stellar-sdk `toXDR`/`fromXDR`). By file: `src/allowlist.ts`
  16, `src/config.ts` 16, `test/fixtures.ts` 14,
  `test/sponsor.test.ts` 13, `test/allowlist.test.ts` 11, `test/testnet.e2e.ts` 10, the rest 1 to 3 each.
- **Prettier:** 14 files (8 in `src/`, 5 in `test/`, and the README).
- **Typecheck:** passes.

The relay fails closed on money movement, so the non-null assertions in `src/allowlist.ts` and
`src/config.ts` deserve review first.

## Gaps the tools do not check yet

- Zod parsing at every boundary and typed errors are review items, not lint rules.
- The SDK has no tests and no TSDoc; `ENGINEERING.md` asks for both.
- Contract tests with real auth (no `mock_all_auths` on the path under test) are a review item.
