# Arrha

[![CI](https://github.com/gizdusum/arrha/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/gizdusum/arrha/actions/workflows/ci.yml)

Card-style holds for stablecoin payments. Built on Stellar.

A merchant asks for a hold (authorize), later takes the real amount (capture) and the rest is released (void), or the hold simply expires. Example: a hotel holds 200 USDC from a guest's passkey wallet at check-in, captures 140 USDC at check-out, and the remaining 60 USDC becomes free again.

> **Status: work in progress.** Built during Stellar Hacks: Full Orbit (14–29 Dec 2026). Testnet only, no real funds.

## What works today

On Stellar testnet, in one opt-in end-to-end run of the web app on 17 Dec 2026 (`pnpm --filter @arrha/web test:e2e:testnet`; all hashes in [`docs/testnet.md`](docs/testnet.md), "Web app run"):

- A guest creates a passkey wallet in the browser. The fee sponsor deploys it through the Arrha wallet factory, which puts the Arrha guard on it ([tx](https://stellar.expert/explorer/testnet/tx/8e1999567aacd84776e636ac116ad7df08bb735a9e735c8c45c4302137bd2c06)), and the test faucet sends it 50 testnet USDC ([tx](https://stellar.expert/explorer/testnet/tx/c1272cd0ea05f6f3f04d4985e7293b6a2171ecd50f22d352159ec914a8475372)).
- The guest approves a 20 USDC hold with the passkey. The funds stay in the guest's own wallet, held by a rule on it ([tx](https://stellar.expert/explorer/testnet/tx/9dad866cf4c7ff24327c233ed8b8f7c324770ac6b3403414b1e6ef8776297656)).
- While the hold is active, the app refuses a send larger than the free balance, and a 1 USDC send through the wallet goes through ([tx](https://stellar.expert/explorer/testnet/tx/1ba213730d5e1b9a3124e9ebcaf37968d42cfae2aaddb85615348e424d930580)).
- The merchant console checks the hold with `@arrha/sdk` `verifyHold` and captures 5 USDC ([tx](https://stellar.expert/explorer/testnet/tx/49b15bb2fa16e2999338367e8a527287b2c1877007aef7a0425506ff9043eef6)). A capture of 16 USDC, more than the 15 left, is refused by the network.
- The merchant releases the remaining 15 USDC ([tx](https://stellar.expert/explorer/testnet/tx/531e7b8bc42a450cb93610f138e3e55557f381b6ab94523183cb9d807b56a1a1)); the guest ends with 44 USDC and nothing held.
- The fee sponsor pays the fees of the wallet, faucet, hold, send, capture and release transactions. The merchant pays only its own one-time trustline setup, with friendbot testnet XLM.

This is one run on testnet with a virtual passkey, not a product: see Limitations for what is mocked, missing or weak. `pnpm dev` alone runs the app on a mock backend with nothing on chain.

## Repository layout

```
contracts/      Soroban contracts (arrha-hold, arrha-guard; fallback arrha-escrow)
packages/sdk/   TypeScript merchant SDK: verifyHold, call builders, auth, errors
apps/web/       Next.js app: merchant console + guest wallet (not scaffolded yet)
apps/holding/   Static holding page for arrha.app: early-access form and privacy notice, no JS
apps/waitlist/  Early-access waitlist service (Node 24, SQLite) behind nginx on arrha.app
deploy/         systemd unit, nginx snippet and steps for the waitlist on the server
docs/           Design hand-off, spike results, threat model, limitations
docs/scf/       Stellar Community Fund 2027 preparation
```

## How to run

Prerequisites: Node.js ≥ 22, pnpm 10. For contracts: Rust with the `wasm32v1-none` target, Stellar CLI 30.

```bash
pnpm install
pnpm dev        # web app on http://localhost:3100 (merchant console + guest wallet, mock backend)
```

Checks:

```bash
pnpm typecheck
pnpm test
pnpm test:e2e   # first run: pnpm --filter @arrha/web exec playwright install chromium
```

`pnpm dev` runs the web app on a mock hold backend (nothing on chain). To run it on Stellar testnet with real passkey wallets, the deployed Arrha policy and Circle testnet USDC, put the fee sponsor key in `~/.arrha/testnet.env` (`pnpm --filter @arrha/relay sponsor:init`, see `packages/relay/README.md`) and start:

```bash
NEXT_PUBLIC_ARRHA_BACKEND=smart-account NEXT_PUBLIC_RELAYER_URL=/api/relay \
NEXT_PUBLIC_ARRHA_POLICY_ID=CAU4OLZJSSMM2CQ55OTIOE5Z7NS2BEGOFGQUA3WKAD4Z6S4DKAQII3FY \
NEXT_PUBLIC_USDC_SAC_ID=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA pnpm dev
```

(or copy `apps/web/.env.example` to `apps/web/.env.local` and fill in the smart-account values its comments give). The whole flow on testnet, with a virtual passkey: `pnpm --filter @arrha/web test:e2e:testnet`. See Limitations for what is still mocked or weak.

The arrha.app holding page and its early-access waitlist: `pnpm --filter @arrha/holding build:site` builds the static site into `apps/holding/dist/` (privacy contact `hello@arrha.app`, overridable with `ARRHA_PRIVACY_CONTACT`); `ARRHA_WAITLIST_DB=./waitlist.db ARRHA_WAITLIST_PORT=8790 pnpm --filter @arrha/waitlist start` runs the service on `127.0.0.1`. Server setup is in `deploy/README.md`.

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
