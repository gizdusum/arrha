# Testnet deployment

Testnet only. No mainnet deployment, no real funds.

## arrha-policy (production contract)

Deployed 17 Dec 2026 from branch `feat/arrha-policy-ef17fc` with the CLI identity `arrha-deployer` (`GACZXHZ7SC7KXBYWNATLW4BAWXF7WVWBZ3KTKCDAJT76AEKN3D4ZKZZM`).

| Item | Value |
|---|---|
| Contract ID | `CBSNMFRG5GG7GSEWITY3FWRXXHTCZFZU5JP364QLEVWMVLIRFJAYOC3Z` |
| Wasm hash | `c1d2ac24a41fdd89c52c483ac610cea3e136c6e0be623702240c08488b19c411` |
| Release wasm size | 26 269 bytes (optimized by `stellar contract build`; 29 467 before optimization) |
| Upload tx | `4d7cb31f5aa1aaf3e40028ddc10e50265bdb00026da65c9a24becfaa53ef0d3d` |
| Deploy tx | `5c601f3832ef1888b71c53d4676fbe952b275512862158a4f31e0d1bfc540f14` |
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
| Payer `execute` transfer within the free balance | 4 301 722 | 3.86 MB |
| Payer `execute` transfer below the held total (rejected) | 3 984 829 | 3.86 MB |
| Merchant capture | 2 272 385 | 2.57 MB |
| Soroban per-transaction limit | 100 000 000 | 40 MB |

The worst case uses about 4.3 % of the CPU limit. The guard's cost grows linearly with the number of stored holds (one storage read each for the held total).

### Superseded deployments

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
| Test token SAC (ARRT) | `CB7PICEN5NH4ZTUUL7YY3PGSLBG2UE74G3GFT26PHWCVJ7K4W6GAOUF3` |
| ArrhaPolicy | `CBSNMFRG5GG7GSEWITY3FWRXXHTCZFZU5JP364QLEVWMVLIRFJAYOC3Z` |
| Payer smart account | `CA26ARDNTCJL6ULWP2GVGEDWJUAV5OAWYRT667UOB6ZLHKQUOOCW4SU3` |
| Merchant | `GD5YHMDUVVEJ6RDHAZWIHS4UKTTVEQWAKSMCFVVAV2ZAHNJ6ORYN6GHW` |

| Step | Result | Tx hash |
|---|---|---|
| Deploy smart account with guard | ok | `ba4961f280d21f7735a9882bd122a82120dfcdce2fd5ead482aa945a210c64a6` |
| Mint 1000 ARRT to account | ok | `4c8c2cfa75d85eda88d426cc0b95d332569e9af247c278b60a7805a1a030d936` |
| Third party `execute` through payer rule, no signature | rejected | — |
| Payer approves 200 ARRT hold (`add_context_rule`) | ok, held 200 | `5e4fe8b095357e926a79693fd9a8e818b1bcbc860f00888ed37b6e4788cf3070` |
| Merchant captures 140 | ok | `0d58b87fb8285f4621cdebe1f455145792ff4d7e57ffa3517b5907df41bda663` |
| Merchant captures 61 more (60 left) | rejected | — |
| Payer `execute` transfer 800 (free balance) | ok | `51b2accdd2e71764989113e48e47f9aa896fb03202dbaa270022cfb3e48ed54e` |
| Payer `execute` transfer 1 below held | rejected | — |
| Payer direct `transfer` while held | rejected | — |
| Payer removes active hold rule | rejected | — |
| Payer opens a self-hold over held funds | rejected (`InsufficientFunds`) | — |
| Payer removes the guard rule | rejected | — |
| Merchant releases remaining 60 | ok, held 0 | `5211b0eb71acb60cbdda985c18cf2c7280c8bbc7a060b4cdc7db33c29245f6a9` |
| Payer `execute` transfer 60 after release | ok | `1a9bbe58c50623ef3ec3f1b1fa4f2f4b669a341b60a9bb703c095b7fd8a24f4e` |
| Payer removes released hold rule | ok | `625b1e8a1808c494c73648fc155b90dd7b8b73836eb892d27696b2bb1c1312c1` |
| Mint 100 ARRT to account | ok | `178d45f72800f458d28cc95b4f93c9bead88358caa46dd1889386919a6fa411d` |
| Payer approves 50 ARRT hold expiring at ledger 6298200 | ok, held 50 | `3461c94c6fefef3de712a0373e02dce9fee673e7ea974f58a3d7bcfa637585ed` |
| Payer `execute` transfer 51 while short hold active | rejected | — |
| (wait until the hold expires) | held 0 | — |
| Merchant captures after expiry | rejected | — |
| Payer `execute` transfer 100 after expiry | ok | `e877460234239dc0e601cfcb4498b53778f03d8faf18e2cdc3e773fc2dbc2a46` |
| Payer removes expired hold rule | ok, balance 0 | `dd4751ef26d24b2f137a78e6c039abe86c658f61e1c1c50ea07e2bb51fc66b06` |

The script retries only transport errors of the public RPC (for example "preflight queue full; retry later"); a contract rejection is never retried.

Explorer: `https://stellar.expert/explorer/testnet/tx/<hash>`.
