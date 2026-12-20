# Engineering standards

This is the bar every change must clear before it lands on `main`. It exists because Arrha
asks people to trust it with held money: a reviewer should be able to read any file and
believe it.

## Project rules

These hold for every part of Arrha, and the merge gates below check them.

- **Testnet only.** No mainnet deployment and no real funds until an independent audit.
- **Human-signed money movement.** No automatic payments. Every hold is approved by the
  payer's own signature (passkey). A capture can never exceed what the payer approved, and it
  stops at the hold's expiry.
- **Adversarial tests ship with the contracts**: over-capture, capture after expiry, replay,
  wrong merchant, the payer draining funds during a hold, the payer removing a hold rule or the
  guard, and many concurrent holds. `docs/test-coverage.md` maps each case to its tests.
- **Fee sponsorship is fail-closed**: it signs only expected Arrha calls, has a fee ceiling
  and is rate limited.
- **Honest history.** Only work done from 14 Dec 2026 onward; no code from before the
  hackathon, no backdated commits.
- **No secrets in git**: no secret keys, seed phrases, tokens, personal emails or server IPs.
- **Honest docs.** Every unfinished or mocked part is stated plainly in the README and in
  `docs/LIMITATIONS.md`.

## Merge gates

A branch is merged into `main` only when all of these hold:

1. **CI is green**: formatting, lints, type checks, unit, integration and e2e tests, wasm build.
2. **Independent review** found no open correctness or security issue. The reviewer is not
   the author.
3. **Docs match the code**: README "How to run", `docs/LIMITATIONS.md`, `docs/threat-model.md`
   and `docs/testnet.md` are updated in the same branch when behaviour changes.
4. **History is clean**: small, focused commits with imperative subjects, authored as
   `gizdusum`, no secrets, no generated noise.

## Contracts (Rust, Soroban)

- `cargo fmt --check` and `cargo clippy --all-targets -- -D warnings` pass.
- No `unwrap`, `expect` or bare `panic!` in contract code. Every failure is a named
  `ArrhaError` raised with `panic_with_error!`, and every error variant has a test that
  triggers it.
- Arithmetic on amounts is checked; amounts are `i128` in the token's smallest unit and
  must be positive.
- Every public function, type, error variant and event has a doc comment that says what it
  guarantees, not how it is written.
- Storage keys, TTL policy and limits (`MAX_HOLD_LEDGERS`, `MAX_HOLDS_PER_ACCOUNT`) are
  named constants with a one-line reason.
- Two test layers: unit tests that call the policy directly and assert exact error codes,
  and integration tests against the real Smart Account Kit account wasm, a real Stellar
  Asset Contract and real auth entries (no `mock_all_auths` on the path under test).
- Every invariant in `docs/threat-model.md` names the test(s) that prove it.
- Release wasm size and CPU budget of the worst case (14 holds) are reported in
  `docs/testnet.md`.

## TypeScript (SDK, relay, web)

- `strict` TypeScript with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- ESLint (`typescript-eslint` strict, type-checked) and Prettier pass with zero warnings.
- No `any`. Data crossing a boundary (HTTP body, env, storage, contract return values) is
  parsed with Zod before use.
- XDR crosses module boundaries as base64 strings and is parsed inside the receiving
  package. Parsers handle ADDRESS and ADDRESS_V2 credentials.
- Errors are typed (a discriminated union or an error class with a `code`), never bare
  strings; user-facing messages are separate from codes.
- Public SDK functions have TSDoc with an example; the SDK ships generated API docs.
- Unit tests for every allow/deny path; Playwright e2e with a virtual WebAuthn
  authenticator for the full hold flow.

## Security habits

- Fail closed: the relay signs only allowlisted Arrha calls, with a fee ceiling, an
  auth-expiry cap and rate limits.
- Secrets live outside the repo (`~/.arrha/testnet.env`, Stellar CLI identities) and are
  never logged. `.env.example` holds names only.
- Anything mocked or unfinished is visible in the UI and listed in `docs/LIMITATIONS.md`.

## Wording

- Say "Built on Stellar". No Stellar logo, nothing that implies SDF affiliation, and no
  "earn", "yield" or "interest" framing.
- No em dash (U+2014) anywhere in tracked files: code, UI text, docs and commit messages.
  Use a comma, a colon, parentheses, a period or a new sentence instead, never "--" or an en
  dash. `pnpm lint:dashes` (part of `pnpm check` and CI) enforces it for files; only the
  generated `apps/web/AGENTS.md` (written by `next dev`) is exempt.

## What "done" looks like for a reviewer

A stranger can clone the repo, run one command, see the demo work on testnet, open
`docs/threat-model.md`, pick any invariant, and jump to the test that proves it.
