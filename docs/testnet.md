# Testnet deployment

Testnet only. No mainnet deployment, no real funds.

## arrha-policy (production contract)

Deployed 17 Dec 2026 from the `arrha-policy` feature branch with the CLI identity `arrha-deployer` (`GACZXHZ7SC7KXBYWNATLW4BAWXF7WVWBZ3KTKCDAJT76AEKN3D4ZKZZM`).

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

## arrha-factory (wallet factory)

Deployed 17 Dec 2026 from the `arrha-factory` feature branch with `arrha-deployer`. It deploys the kit account wasm with the guard as its only constructor policy and records every wallet; merchants trust a wallet only if `is_arrha_account(wallet)` is true (late-guard finding, `docs/threat-model.md`). Its wasm hash, policy and token are fixed at construction, so each token needs its own factory.

| Item              | Value                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Contract ID       | `CCDOAQUIJYZTAODTW3LU5ZKNOLPXPMQPMSFNJKKG5SGIZAWFZ5GVRH5B`                                                                              |
| Config            | kit wasm `c514d35e…b9e1`, policy `CAU4OLZJ…II3FY`, token Circle testnet USDC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| Wasm hash         | `1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8`                                                                      |
| Release wasm size | 5 696 bytes (6 242 before optimization)                                                                                                 |
| Upload tx         | `573637bd5b7b2df70c1aadc9f264afa29aaf732720923088c4979d8326118eef`                                                                      |
| Deploy tx         | `34ede443ed6af602bc1f8123ed092b77bc35f161d90048e4e230393884e1e644`                                                                      |

```bash
cd contracts && stellar contract build --package arrha-factory
```

The policy wasm did not change in this round (`48bd8427…8cda`), so the policy deployment above stays.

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

## End-to-end run (17 Dec 2026, current deployment, wallet from the factory)

Script: `scripts/testnet-e2e/testnet-e2e.ts`.

```bash
pnpm --filter @arrha/testnet-e2e start
```

Fresh friendbot keys every run. A throwaway test asset `ARRT` (7 decimals, issued by a fresh key) stands in for USDC: Circle's testnet USDC faucet needs a browser. A factory's token is fixed, so each run deploys its own `arrha-factory` for ARRT from the uploaded factory wasm, and the payer's wallet comes from `factory.deploy`. The payer and merchant signers are G-address `Delegated` signers standing in for the passkey. Rejected steps fail in the RPC's enforcing simulation (`Error(Auth, InvalidAction)` for auth-path rejections, `Error(Contract, #16)` = `InsufficientFunds` for the self-hold install); the unit tests pin the exact error per case.

| Contract                 | ID                                                         |
| ------------------------ | ---------------------------------------------------------- |
| Test token SAC (ARRT)    | `CAYTSJVOYYK5G3GDAJYMNOB4GNGXMKIDFGZHR7BO7IHJSZZ73ZHI5STV` |
| ArrhaPolicy              | `CAU4OLZJSSMM2CQ55OTIOE5Z7NS2BEGOFGQUA3WKAD4Z6S4DKAQII3FY` |
| ArrhaFactory (ARRT, run) | `CCLKDUCG52TDBPLL2WYJQNNL23JDYMZKY5R2ZRPGDTINCP4NFWPZGPCS` |
| Payer smart account      | `CCQXULFIZUCAHVN6OEOHSSZTE6UUQU5GIXPT7LJW3DWXMFTOOOXNKHXR` |
| Merchant                 | `GABYTWEWVTDHMWGX27OZQZMYP6SUXB2K5RPIPN2S3MDLUE723AWVVLZH` |

| Step                                                   | Result                         | Tx hash                                                            |
| ------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------ |
| Deploy `arrha-factory` for ARRT                        | ok                             | `2b6fe22fba04d49f4c426f9a3145d991d987497f6ede4dcb8b4d5d38bcccf823` |
| `factory.deploy` smart account with guard              | ok, `is_arrha_account` true    | `6253a2e820cf67db6170f8d94a5f8782b2a62f812c415811d55929708c01f519` |
| Mint 1000 ARRT to account                              | ok                             | `d186bad4f3e09e4fb7efa6809427f216eab690033ece4064d62dcb569f32d03d` |
| Third party `execute` through payer rule, no signature | rejected                       | none                                                               |
| Payer approves 200 ARRT hold (`add_context_rule`)      | ok, held 200                   | `d3baec86feae5fc24b63150b379e0f5bbcafe36e54275abbb0f480ef5102f3be` |
| Merchant captures 140                                  | ok                             | `ddfd6b9001b34f27f5a6eb3a79e3fbb58459797964e81582d70c80ed3c095c9c` |
| Merchant captures 61 more (60 left)                    | rejected                       | none                                                               |
| Payer `execute` transfer 800 (free balance)            | ok                             | `680d841894d5771a64851b30d383463cd92ee856187645b2fe25072812ff02ad` |
| Payer `execute` transfer 1 below held                  | rejected                       | none                                                               |
| Payer direct `transfer` while held                     | rejected                       | none                                                               |
| Payer removes active hold rule                         | rejected                       | none                                                               |
| Payer opens a self-hold over held funds                | rejected (`InsufficientFunds`) | none                                                               |
| Payer removes the guard rule                           | rejected                       | none                                                               |
| Merchant releases remaining 60                         | ok, held 0                     | `07f401e7b5450425ee45e945a04b86c59c11a675a83952f7a02d17f6def48982` |
| Payer `execute` transfer 60 after release              | ok                             | `e247a5453152e49f3cfc5952f0e890df2c0219d559b91a4b6268d4e69a291f62` |
| Payer removes released hold rule                       | ok                             | `3599b6f19a1907bf41cb61ee058df1e1662f083a185117a073770926ac4858f8` |
| Mint 100 ARRT to account                               | ok                             | `cc86c222802240b10026dcf349c4088f29ab8fbb6590624e7357a31d869e7eda` |
| Payer approves 50 ARRT hold expiring at ledger 6299360 | ok, held 50                    | `81c9ef33360ef5cb8a04ad56eae030228d9f30f216f78cad2cf4927d5a0115c1` |
| Payer `execute` transfer 51 while short hold active    | rejected                       | none                                                               |
| (wait until the hold expires)                          | held 0                         | none                                                               |
| Merchant captures after expiry                         | rejected                       | none                                                               |
| Payer `execute` transfer 100 after expiry              | ok                             | `574f87e32de281b6456d108ed80d18453a7f8f9fdc33dcd5e1abe43ba992f972` |
| Payer removes expired hold rule                        | ok, balance 0                  | `825fb04c1e6f148fa5011c12ca286e5a40e319601bc30669c68df329665bb0b1` |

The previous run (same policy, wallet deployed directly with the guard, before the factory) passed the same steps; its hashes are in git history.

The script retries only transport errors of the public RPC (for example "preflight queue full; retry later"); a contract rejection is never retried.

## Real passkey run (18 Dec 2026, staging.arrha.app)

A manual run of the web app on staging.arrha.app (smart-account backend, relay mounted in the
app, current policy and factory, Circle testnet USDC), between 00:12 and 00:25 Istanbul time on
18 Dec 2026 (21:12 to 21:25 UTC on 17 Dec). The guest created the wallet and approved the hold
with a real passkey on an iPhone. The merchant captured and released from the merchant console
on a different device. The devices come from our own record of the run; the chain shows only
the signatures and addresses below.

- Guest passkey wallet: `CAE2DW24M4YWFGA5Q6F44SQT63VLS5VWKMZ6KZVELJZ57EWPOJYGCPTW`
- Demo merchant: `GAI2MVH2BJY7QXJUDS3475LVPXQZKEGX3E2NQ4C4BTWE4FRTH4OE5L34`
- Fee payer of the five Arrha transactions (relay's fee sponsor and test faucet): `GAEVWSXKHOPGTNRFDXFBSTRB7IZOIO7KNZHVXWQ4HHRDN44I3TSR5PHG`

| Step                                    | Ledger  | Fee (XLM) | Transaction                                                        | On chain                                                                                                                                                                                                                                                                                         |
| --------------------------------------- | ------- | --------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Merchant account created                | 6303628 | none      | `db2f3bf4aa0afd867180e09f064f349319913de823308fdbcf328baac94ab7ea` | `create_account` with 10 000 testnet XLM.                                                                                                                                                                                                                                                        |
| Merchant adds the USDC trustline        | 6303629 | none      | `efe43988d3c3e50a6e00cc43cc24c3e93f62d6a92519fdbcc55efeadbcfbd925` | `change_trust` for USDC, sent by the merchant.                                                                                                                                                                                                                                                   |
| Wallet deployed: `factory.deploy`       | 6303656 | 0.328     | `81cea874e44c40fbb4ab69dd9abcc3132b00971aa85d51184e50dd213c2375a8` | Factory event `account_deployed` (wallet, 1 signer); policy event `guard_installed` (wallet, rule 0, token USDC SAC).                                                                                                                                                                            |
| Faucet drips 50 USDC                    | 6303658 | 0.055     | `1b00abb87501284f36962a58933e5e0a846c8b23a524530ba0fa29639150d85c` | USDC `transfer` of 50 from the faucet account to the wallet.                                                                                                                                                                                                                                     |
| Guest approves a 20 USDC hold (passkey) | 6303662 | 0.365     | `f526b817ae2fce6aed81b12356080efaf29c5966d7236b11940e9b43adee3b7a` | `add_context_rule` on the wallet, authorized by the wallet's `External` WebAuthn signer: `webauthn.get` from origin `https://staging.arrha.app`, user-present and user-verified flags set. Policy event `hold_created`: rule 1, 20 USDC, merchant `GAI2MVH2…5L34`, `valid_until` ledger 6304215. |
| Merchant captures 5                     | 6303803 | 0.109     | `84cc65905e0905269dd8c8035dd633d79b9ca6eea8d9cebb3fc69d08956523fd` | USDC `transfer` of 5 from the wallet to the merchant, with the merchant's signature on the wallet's auth. Policy event `hold_captured`: rule 1, amount 5, captured total 5, remaining 15.                                                                                                        |
| Merchant releases the rest              | 6303808 | 0.0009    | `9fab8ae0e80b63e9c1e16cb3655259d23cdbba41afa429bd0a5d2054c77dd823` | Policy `release`, authorized by the merchant. Policy event `hold_released`: rule 1, released 15.                                                                                                                                                                                                 |

After the run, Horizon shows the merchant with 5 USDC. The five Arrha transactions are all
`SUCCESS`; their fees came to 0.858 XLM in total, paid by the fee sponsor.

How this was checked (18 Dec 2026): the hashes were found with Soroban RPC `getEvents` on the
policy, the factory and the USDC SAC from ledger 6303300, filtered on the wallet and the
merchant; each transaction was then read with `getTransaction` (status, fee payer, auth entries)
and on stellar.expert, which shows the same events. The testnet RPC keeps events for about seven
days, so this check can be repeated with `getEvents` only until about 24 Dec 2026; the
transactions themselves stay on stellar.expert and Horizon.

The chain does not show which device signed. It shows that the hold was approved by a WebAuthn
passkey assertion for staging.arrha.app, and that capture and release were authorized by the
merchant's key. This run did not try a refused case (over-capture, send above the free
balance); those are in the automated runs below and in the contract tests.

## Web app run (17 Dec 2026, wallet from the factory)

`pnpm --filter @arrha/web test:e2e:testnet`: the web app on its smart-account backend, a passkey wallet from Chromium's virtual authenticator deployed through the Arrha factory (`CCDOAQUI…RH5B`), the relay mounted in the app (`/api/relay`, `/api/faucet`, its default per-action fee ceilings, no override), the current policy (`CAU4OLZJ…II3FY`) and Circle testnet USDC. Calls are built with `@arrha/sdk` and holds are checked with its `verifyHold`. Passed in 1.7 min, on main 85df8de (relay with `IN_FLIGHT` answers) plus this branch.

- Merchant (demo key in the browser): `GBRWFJ2S3LCFG3HV3LG7WIK6OI36TFEEN4DHDMZBUQEUOCRXZYO3J5PB`
- Guest passkey wallet: `CCOE3NLC7V7X762RKXRQ7HQQLM4EDNMN3XUT2KSNZY5J6YVCECPQ3SA2` (`factory.is_arrha_account` = true, checked after the run)

| Step                                                                 | Result                                      | Fee (XLM) | Transaction                                                        |
| -------------------------------------------------------------------- | ------------------------------------------- | --------- | ------------------------------------------------------------------ |
| Merchant funded by friendbot                                         | ok                                          | none      | `021a7a9d69797757c0a70145816e54015ff6cf8ef1a5bd3cb7e9faec50b61662` |
| Merchant adds the USDC trustline                                     | ok                                          | none      | `f7bcc77e207345f9986c700596bd315c5deb940ce8a910f8681c3959e283b1bb` |
| Wallet deployed: `factory.deploy(salt, [passkey])` through the relay | ok, guard on rule 0 (installed by factory)  | 0.320     | `8e1999567aacd84776e636ac116ad7df08bb735a9e735c8c45c4302137bd2c06` |
| Faucet drips 50 USDC to the wallet                                   | ok                                          | 0.054     | `c1272cd0ea05f6f3f04d4985e7293b6a2171ecd50f22d352159ec914a8475372` |
| Guest approves a 20 USDC hold (passkey, `add_context_rule`)          | ok, held 20                                 | 0.357     | `9dad866cf4c7ff24327c233ed8b8f7c324770ac6b3403414b1e6ef8776297656` |
| Guest sends 31 (more than the free 30)                               | refused in the app                          | none      | none                                                               |
| Guest sends 1 USDC to the merchant via `execute` (passkey)           | ok                                          | 0.002     | `1ba213730d5e1b9a3124e9ebcaf37968d42cfae2aaddb85615348e424d930580` |
| Merchant verifies the hold (`verifyHold`), captures 5                | ok, 15 left held                            | 0.106     | `49b15bb2fa16e2999338367e8a527287b2c1877007aef7a0425506ff9043eef6` |
| Merchant captures 16 (over the 15 left)                              | refused in the relay's simulation, no retry | none      | none                                                               |
| Merchant releases the rest                                           | ok, held 0, guest total 44                  | 0.0009    | `531e7b8bc42a450cb93610f138e3e55557f381b6ab94523183cb9d807b56a1a1` |

Max fees offered: deployment 0.369 XLM (relay cap 0.45), approval 0.411 XLM (cap 0.5). The faucet had USDC in stock, so no DEX refill ran.

### Earlier web app run (superseded: wallet from the kit's shared deployer)

Same flow before the factory switch, with the relay's fee ceiling raised by `ARRHA_FEE_CEILING_STROOPS=5000000`. Wallets made this way are no longer Arrha wallets (`verifyHold` gives `NOT_FACTORY_ACCOUNT`). Passed in 1.4 min.

- Merchant (demo key in the browser): `GBDCUQJUSFRI5L42O2IZFJSTORCZVJKTLSTN32DK75CH6LOKGJ5ERHWC`
- Guest passkey wallet: `CAEQAS6CEGEFP2OXE5ETMTOANEQPDH7D4G65GY5WTHA2OT353IET4D2F`

| Step                                                        | Result                                         | Fee (XLM) | Transaction                                                        |
| ----------------------------------------------------------- | ---------------------------------------------- | --------- | ------------------------------------------------------------------ |
| Merchant funded by friendbot                                | ok                                             | none      | `d47b2fecd23c57908e71d2f4a2b0794bf64ce1ac532de00940bd76c7d981698b` |
| Merchant adds the USDC trustline                            | ok                                             | none      | `f6677839b84aa7ae4dda9c278dbd1805c6d683afa396c8e647f13222faa26b67` |
| Wallet deployed through the relay, guard on rule 0          | ok                                             | 0.127     | `ac4a78d1b41631f50f0480e84251a3201bbd9971514ce6b67b4a01e8bc48b388` |
| Faucet buys testnet USDC on the DEX (refill)                | ok                                             | 0.00001   | `35fe0132f8b19e8f6abc146e5d84085365dec6b952c7abd80995bb904a3087f6` |
| Faucet drips 50 USDC to the wallet                          | ok                                             | 0.052     | `4debbfe563366befd44666b5f236d4ffdae0ffd2bbb6ca9d7cbde2d4b35303dd` |
| Guest approves a 20 USDC hold (passkey, `add_context_rule`) | ok, held 20                                    | 0.342     | `73ed2eb82ab41d401e53111901637bd794efa21dcbf434501c2acd2becf7a1a0` |
| Guest sends 31 (more than the free 30)                      | refused in the app                             | none      | none                                                               |
| Guest sends 1 USDC to the merchant via `execute` (passkey)  | ok                                             | 0.002     | `eea43121572e4f815aeeb5ccdbc641d438837bbb3e3c91a44358f644ae99bddc` |
| Merchant verifies the hold (4 checks), captures 5           | ok, 15 left held                               | 0.102     | `2476feef99abedc63eefecfdfee89ec5e9e5cadb85faf905a415578ba1cc7c74` |
| Merchant captures 16 (over the 15 left)                     | rejected in simulation, retried once, rejected | none      | none                                                               |
| Merchant releases the rest                                  | ok, held 0, guest total 44                     | 0.0009    | `dbe65bea56cc5f05f8218a2f0a2ef7399e5a52ce3adfc779984c97f64665e95b` |

The approval's max fee was 0.393 XLM, above the relay's 0.25 XLM default ceiling (`docs/LIMITATIONS.md`).

Explorer: `https://stellar.expert/explorer/testnet/tx/<hash>`.
