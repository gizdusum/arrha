# Arrha

Card-style holds for stablecoin payments. Built on Stellar.

A merchant asks for a hold (authorize), later takes the real amount (capture) and the rest is released (void), or the hold simply expires. Example: a hotel holds 200 USDC from a guest's passkey wallet at check-in, captures 140 USDC at check-out, and the remaining 60 USDC becomes free again.

> **Status: work in progress.** Built during Stellar Hacks: Full Orbit (14–29 Dec 2026). Testnet only, no real funds.

## What works today

Nothing runs yet. This repository currently holds the project skeleton and the plan for the first technical spike (`docs/spike-results.md`). This section is updated as parts start working.

## Repository layout

```
contracts/      Soroban contracts (arrha-hold, arrha-guard; fallback arrha-escrow)
packages/sdk/   TypeScript merchant SDK (types only for now)
apps/web/       Next.js app: merchant console + guest wallet (not scaffolded yet)
docs/           Design hand-off, spike results, threat model, limitations
docs/scf/       Stellar Community Fund 2027 preparation
```

## How to run

Not available yet. Planned: one command that starts the demo from a clean clone.

Prerequisites (current skeleton): Node.js ≥ 22, pnpm 10, Rust with the `wasm32v1-none` target, Stellar CLI 30.

```bash
pnpm install
pnpm typecheck
```

## Testnet deployments

None yet. Contract IDs and sample transaction hashes will be listed here.

## Limitations

See [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## License

Apache-2.0. See [`LICENSE`](LICENSE).
