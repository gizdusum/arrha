# Arrha

[![CI](https://github.com/gizdusum/arrha/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/gizdusum/arrha/actions/workflows/ci.yml)

Card-style holds for stablecoin payments. Built on Stellar.

A merchant asks for a hold (authorize), later takes the real amount (capture) and the rest is released (void), or the hold simply expires. Example: a hotel holds 200 USDC from a guest's passkey wallet at check-in, captures 140 USDC at check-out, and the remaining 60 USDC becomes free again.

> **Status: work in progress.** Built during Stellar Hacks: Full Orbit (14–29 Dec 2026). Testnet only, no real funds.

## What works today

Nothing runs yet. This repository currently holds the project skeleton and the plan for the first technical spike (`docs/spike-results.md`). This section is updated as parts start working.

## Repository layout

```
contracts/      Soroban contracts (arrha-hold, arrha-guard; fallback arrha-escrow)
packages/sdk/   TypeScript merchant SDK: verifyHold, call builders, auth, errors
apps/web/       Next.js app: merchant console + guest wallet (not scaffolded yet)
docs/           Design hand-off, spike results, threat model, limitations
docs/scf/       Stellar Community Fund 2027 preparation
```

## How to run

Prerequisites: Node.js ≥ 22, pnpm 10. For contracts: Rust with the `wasm32v1-none` target, Stellar CLI 30.

```bash
pnpm install
pnpm dev        # web app on http://localhost:3100 (merchant console + guest wallet, mock backend for now)
```

Checks:

```bash
pnpm typecheck
pnpm test
pnpm test:e2e   # first run: pnpm --filter @arrha/web exec playwright install chromium
```

The web app currently runs on a mock hold backend; see Limitations.

## Quality

Every change to `main` passes the merge gates in [`docs/ENGINEERING.md`](docs/ENGINEERING.md).
CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs them on every push and pull
request; run the same set locally with one command:

```bash
pnpm check   # Prettier + rustfmt, ESLint, clippy -D warnings, typecheck, unit tests, contract tests, wasm build, web build, e2e
```

- TypeScript: `typescript-eslint` strict and type-checked rules plus Next.js rules, zero
  warnings, Prettier ([`eslint.config.mjs`](eslint.config.mjs)).
- Rust: `rustfmt`, and a clippy lint set that bans `unwrap`, `expect`, `panic!` and unchecked
  arithmetic in contract code ([`contracts/Cargo.toml`](contracts/Cargo.toml)).
- Current findings and who owns them: [`docs/quality-report.md`](docs/quality-report.md).

## Testnet deployments

None yet. Contract IDs and sample transaction hashes will be listed here.

## Limitations

See [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## License

Apache-2.0. See [`LICENSE`](LICENSE).
