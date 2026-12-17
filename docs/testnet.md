# Testnet deployment

Testnet only. No mainnet deployment, no real funds.

## arrha-policy (production contract)

Deployed 17 Dec 2026 from branch `feat/arrha-policy-ef17fc` with the CLI identity `arrha-deployer` (`GACZXHZ7SC7KXBYWNATLW4BAWXF7WVWBZ3KTKCDAJT76AEKN3D4ZKZZM`).

| Item | Value |
|---|---|
| Contract ID | `CAT7WEREWP7OL25FVLIK45AGGTQ4BAZ6PGDAXAQI5JQOVCP4KWDQBKHV` |
| Wasm hash | `811253f60ca3e5c42a98eac98cea7c271881f25b7b1fb13b08991fdcc787102b` |
| Release wasm size | 27 243 bytes (optimized by `stellar contract build`; 30 587 before optimization) |
| Upload tx | `4447f2863ece011392f35cff61b187c5156fb3edfdcf6de6e65a2cd7cbbd7c60` |
| Deploy tx | `1d6f7b03b5e083d0a72e84f071490f9da0936ae2ad14a6b876c7d95c3b238849` |
| Smart account wasm | Smart Account Kit 0.11.1, hash `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` (already on testnet) |
| Toolchain | Rust 1.100.1, `wasm32v1-none`, Stellar CLI 30.0.1, soroban-sdk 28.0.0, stellar-accounts 0.8.0 |

Rebuild and check the hash:

```bash
cd contracts && stellar contract build --package arrha-policy
```

The policy keeps every entry per account (keyed by account address), so one deployment serves all Arrha wallets.

## Worst-case budget (14 holds)

Measured by the integration test `fourteen_holds_budget_with_release_wasm`, which loads the release wasm above into the test host together with the real kit account wasm and a real Stellar Asset Contract, with 14 active holds on one account (the maximum, `MAX_HOLDS_PER_ACCOUNT`).

| Call | CPU instructions | Memory |
|---|---|---|
| Payer `execute` transfer within the free balance | 4 398 539 | 3.87 MB |
| Payer `execute` transfer below the held total (rejected) | 4 039 000 | 3.86 MB |
| Merchant capture | 2 286 611 | 2.57 MB |
| Soroban per-transaction limit | 100 000 000 | 40 MB |

The worst case uses about 4.4 % of the CPU limit. The guard's cost grows linearly with the number of stored holds (one storage read each for the held total); the per-ledger outflow entry adds one temporary read and write per spend.

### Superseded deployments

- `CBSNMFRG5GG7GSEWITY3FWRXXHTCZFZU5JP364QLEVWMVLIRFJAYOC3Z` (wasm `c1d2ac24…c411`, 17 Dec) must not be used: several spends under one auth entry (or a hold and a spend together) were each checked against the same balance, so they could dip into held funds (`docs/threat-model.md`, M6). Found in independent review.
- `CDAH5MCI4JF4QAQT7VYX46DYXFZKZ7DQQKWKD2XSVJ3EPLPMVLUMROAN` (wasm `430330…ab3a`, 17 Dec): same behaviour, before the code-quality pass (checked arithmetic, no `get_unchecked`, doc comments). Its e2e run passed as well; replaced so the deployed wasm matches the branch.
- Spike policies `CBDVO25CHL5RUQEBRYVBP27GIQBHDUACXDOW5CNODIU6G3ZRZ6TNULKZ` and `CAGMDNFE…6REW` must not be used: their guard does not check the payer's signature, so anyone can move an account's free balance through the payer's rule (`docs/threat-model.md`, P1).

## End-to-end run (17 Dec 2026, current deployment)

Script: `scripts/testnet-e2e/testnet-e2e.ts`.

```bash
pnpm --filter @arrha/testnet-e2e start
```

Fresh friendbot keys every run. A throwaway test asset `ARRT` (7 decimals, issued by a fresh key) stands in for USDC: Circle's testnet USDC faucet needs a browser. The payer and merchant signers are G-address `Delegated` signers standing in for the passkey. Rejected steps fail in the RPC's enforcing simulation (`Error(Auth, InvalidAction)` for auth-path rejections, `Error(Contract, #16)` = `InsufficientFunds` for the self-hold install); the unit tests pin the exact error per case.

| Contract | ID |
|---|---|
| Test token SAC (ARRT) | `CAV4AOW5QBFZC3YL27P3TSL6K6JXDEMXQH2LOL5HKAMHM3ZJYBZGF5BN` |
| ArrhaPolicy | `CAT7WEREWP7OL25FVLIK45AGGTQ4BAZ6PGDAXAQI5JQOVCP4KWDQBKHV` |
| Payer smart account | `CDLXO443ZXWUADRYBZAQSDZPOSVIOUTP5GF6CQE7GAFH3QNTDBVVUJOM` |
| Merchant | `GCSNCTXOX2K2FPL4PKAPT54FIYERBJHJZPWDOT3YILQUH7WYOWVVB2DH` |

| Step | Result | Tx hash |
|---|---|---|
| Deploy smart account with guard | ok | `15a5281fef22a188c5ff05c4965741da04d1d3a9cac75b45b7cdc3325f7945c0` |
| Mint 1000 ARRT to account | ok | `165249b17972afdcb968b4aefacc0653a7ef3d5f54dcfc1c1d2ff4f6c3cb08dc` |
| Third party `execute` through payer rule, no signature | rejected | — |
| Payer approves 200 ARRT hold (`add_context_rule`) | ok, held 200 | `0dd4ff6fc0c3ae9233b39984bd7ecf2e6cb6aa7ea1b13ba689b82c8541935ff3` |
| Merchant captures 140 | ok | `107ee10d5eec9b34053ef643deb5ae00e5ef6947871b85f143b27c6ff6d10a22` |
| Merchant captures 61 more (60 left) | rejected | — |
| Payer `execute` transfer 800 (free balance) | ok | `96de50d10c30bb4b042db1b8de0235244744b529b5a09cf17c655533e9dd2f26` |
| Payer `execute` transfer 1 below held | rejected | — |
| Payer direct `transfer` while held | rejected | — |
| Payer removes active hold rule | rejected | — |
| Payer opens a self-hold over held funds | rejected (`InsufficientFunds`) | — |
| Payer removes the guard rule | rejected | — |
| Merchant releases remaining 60 | ok, held 0 | `695d946176349e4a9b154fc17f5a687122186ff93563958c862c368d4cc71100` |
| Payer `execute` transfer 60 after release | ok | `aa51696c18e4602dbf7d24f92585d1f7afd165891589b925036225d7d11c06fd` |
| Payer removes released hold rule | ok | `658eda513c595a4824949e343a7ab20e85fc13ae7fd5c0999b90a962dac9317d` |
| Mint 100 ARRT to account | ok | `63a3e93925b60400babaf91a0930ac1f9c394603a7dad87a54cebacb1995da16` |
| Payer approves 50 ARRT hold expiring at ledger 6298374 | ok, held 50 | `23b82e9586fa792aa05919d9ecfb9c29641a1953e2912fe0492c5688eba343a4` |
| Payer `execute` transfer 51 while short hold active | rejected | — |
| (wait until the hold expires) | held 0 | — |
| Merchant captures after expiry | rejected | — |
| Payer `execute` transfer 100 after expiry | ok | `f3f1ae05aa8d4eebd68b965b39b1249f67850dd28f8eb4f4c311c395adcd7641` |
| Payer removes expired hold rule | ok, balance 0 | `8097af641425f6a20c77a18334a0256f991985a73e05492574b53ee05f7cf338` |

The script retries only transport errors of the public RPC (for example "preflight queue full; retry later"); a contract rejection is never retried.

Explorer: `https://stellar.expert/explorer/testnet/tx/<hash>`.
