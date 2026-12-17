# Testnet deployment

Testnet only. No mainnet deployment, no real funds.

## arrha-policy (production contract)

Deployed 17 Dec 2026 from branch `feat/arrha-policy-ef17fc` with the CLI identity `arrha-deployer` (`GACZXHZ7SC7KXBYWNATLW4BAWXF7WVWBZ3KTKCDAJT76AEKN3D4ZKZZM`).

| Item               | Value                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Contract ID        | `CAU4OLZJSSMM2CQ55OTIOE5Z7NS2BEGOFGQUA3WKAD4Z6S4DKAQII3FY`                                                             |
| Wasm hash          | `48bd842781e83b6dc3432f0023dbbaf02b4b8ec8f0167de95c9aac441ad08cda`                                                     |
| Release wasm size  | 27 254 bytes (optimized by `stellar contract build`; 30 593 before optimization)                                       |
| Upload tx          | `21d335faa04c2e08acf0bbfca73cb322db6c82a133bcac7e6f104fd4eb9b6d94`                                                     |
| Deploy tx          | `6b1c666139862371279f08e4afe0533efa3e728996749304fe725299a748ea86`                                                     |
| Smart account wasm | Smart Account Kit 0.11.1, hash `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` (already on testnet) |
| Toolchain          | Rust 1.100.1, `wasm32v1-none`, Stellar CLI 30.0.1, soroban-sdk 28.0.0, stellar-accounts 0.8.0                          |

Rebuild and check the hash:

```bash
cd contracts && stellar contract build --package arrha-policy
```

The policy keeps every entry per account (keyed by account address), so one deployment serves all Arrha wallets.

## Worst-case budget (14 holds)

Measured by the integration test `fourteen_holds_budget_with_release_wasm`, which loads the release wasm above into the test host together with the real kit account wasm and a real Stellar Asset Contract, with 14 active holds on one account (the maximum, `MAX_HOLDS_PER_ACCOUNT`).

| Call                                                     | CPU instructions | Memory  |
| -------------------------------------------------------- | ---------------- | ------- |
| Payer `execute` transfer within the free balance         | 4 397 533        | 3.87 MB |
| Payer `execute` transfer below the held total (rejected) | 4 037 994        | 3.86 MB |
| Merchant capture                                         | 2 286 805        | 2.57 MB |
| Soroban per-transaction limit                            | 100 000 000      | 40 MB   |

The worst case uses about 4.4 % of the CPU limit. The guard's cost grows linearly with the number of stored holds (one storage read each for the held total); the per-ledger outflow entry adds one temporary read and write per spend.

### Superseded deployments

- `CAT7WEREWP7OL25FVLIK45AGGTQ4BAZ6PGDAXAQI5JQOVCP4KWDQBKHV` (wasm `811253f6…102b`, 17 Dec): same behaviour; replaced because the workspace lint fixes changed the wasm. Its e2e run passed as well.
- `CBSNMFRG5GG7GSEWITY3FWRXXHTCZFZU5JP364QLEVWMVLIRFJAYOC3Z` (wasm `c1d2ac24…c411`, 17 Dec) must not be used: several spends under one auth entry (or a hold and a spend together) were each checked against the same balance, so they could dip into held funds (`docs/threat-model.md`, M6). Found in independent review.
- `CDAH5MCI4JF4QAQT7VYX46DYXFZKZ7DQQKWKD2XSVJ3EPLPMVLUMROAN` (wasm `430330…ab3a`, 17 Dec): same behaviour, before the code-quality pass (checked arithmetic, no `get_unchecked`, doc comments). Its e2e run passed as well; replaced so the deployed wasm matches the branch.
- Spike policies `CBDVO25CHL5RUQEBRYVBP27GIQBHDUACXDOW5CNODIU6G3ZRZ6TNULKZ` and `CAGMDNFE…6REW` must not be used: their guard does not check the payer's signature, so anyone can move an account's free balance through the payer's rule (`docs/threat-model.md`, P1).

## End-to-end run (17 Dec 2026, current deployment)

Script: `scripts/testnet-e2e/testnet-e2e.ts`.

```bash
pnpm --filter @arrha/testnet-e2e start
```

Fresh friendbot keys every run. A throwaway test asset `ARRT` (7 decimals, issued by a fresh key) stands in for USDC: Circle's testnet USDC faucet needs a browser. The payer and merchant signers are G-address `Delegated` signers standing in for the passkey. Rejected steps fail in the RPC's enforcing simulation (`Error(Auth, InvalidAction)` for auth-path rejections, `Error(Contract, #16)` = `InsufficientFunds` for the self-hold install); the unit tests pin the exact error per case.

| Contract              | ID                                                         |
| --------------------- | ---------------------------------------------------------- |
| Test token SAC (ARRT) | `CAHVHX7TC2NMJBCZ6UHMPZDPCFIRG2OIA2NWXBEMZZAWCKXBVU57M54G` |
| ArrhaPolicy           | `CAU4OLZJSSMM2CQ55OTIOE5Z7NS2BEGOFGQUA3WKAD4Z6S4DKAQII3FY` |
| Payer smart account   | `CAN236N4ZPHU4P34QZJ3S7UKEXTJJRQM4Z4V25OMV66U2FSLP322UMYU` |
| Merchant              | `GD4BVKSEUKL2AINU6ENPUJZ3Q5DCMPABUF2WTSBZVC33CBWJZBWYCA2L` |

| Step                                                   | Result                         | Tx hash                                                            |
| ------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------ |
| Deploy smart account with guard                        | ok                             | `c44b2b2e5e0d777ebe7a961a9ab622f1e97468811f60720a5c2fb9156fba3d9c` |
| Mint 1000 ARRT to account                              | ok                             | `52da814741ae23bfa31cd779a60b795e4c26e5312fcae00a0880582398622d4d` |
| Third party `execute` through payer rule, no signature | rejected                       | —                                                                  |
| Payer approves 200 ARRT hold (`add_context_rule`)      | ok, held 200                   | `fe318724a95463024307ca4ea26ea6b0b74651326418604c303096b31670d1c1` |
| Merchant captures 140                                  | ok                             | `34339b0a3ef87daa77681b336fb9d79cf5d3988f837a48b00ebe4976c0a9ba14` |
| Merchant captures 61 more (60 left)                    | rejected                       | —                                                                  |
| Payer `execute` transfer 800 (free balance)            | ok                             | `e2440ba3a86a7f037fe48e38397a05c1149157c7bddede0cfb61bdb63ce3ffd4` |
| Payer `execute` transfer 1 below held                  | rejected                       | —                                                                  |
| Payer direct `transfer` while held                     | rejected                       | —                                                                  |
| Payer removes active hold rule                         | rejected                       | —                                                                  |
| Payer opens a self-hold over held funds                | rejected (`InsufficientFunds`) | —                                                                  |
| Payer removes the guard rule                           | rejected                       | —                                                                  |
| Merchant releases remaining 60                         | ok, held 0                     | `6204be4942885937943041341597f184dd6ee7e64dd9273d70b7360c28dcef77` |
| Payer `execute` transfer 60 after release              | ok                             | `a1f58fc36be34c022da6a5445db13ba463e1dc5581ee3088722144b598f05e67` |
| Payer removes released hold rule                       | ok                             | `7118b60f81189fbe721a78de7830318238778b96b76df4fef5ec2fa99d864643` |
| Mint 100 ARRT to account                               | ok                             | `fb962f8419c03678b9223a24980f5f179f8c4ef16833a1253ff07e32ee730cd1` |
| Payer approves 50 ARRT hold expiring at ledger 6298626 | ok, held 50                    | `8ace65abbf78f66bd14543b75bea3b1a52024396f010b27f30e1818023e233dc` |
| Payer `execute` transfer 51 while short hold active    | rejected                       | —                                                                  |
| (wait until the hold expires)                          | held 0                         | —                                                                  |
| Merchant captures after expiry                         | rejected                       | —                                                                  |
| Payer `execute` transfer 100 after expiry              | ok                             | `70fb757448486020ccb97239a3ddc51ec7ad306caa7a138f6b6da49ae6eba46a` |
| Payer removes expired hold rule                        | ok, balance 0                  | `77f486352778c19edce24b27e5735cd487c9ecfe93f0bcf6c3f9f353ebdeae48` |

The script retries only transport errors of the public RPC (for example "preflight queue full; retry later"); a contract rejection is never retried.

Explorer: `https://stellar.expert/explorer/testnet/tx/<hash>`.
