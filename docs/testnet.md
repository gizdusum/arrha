# Testnet deployment

Testnet only. No mainnet deployment, no real funds.

## arrha-policy (production contract)

Deployed 24 Dec 2026 (Istanbul time) with the CLI identity `arrha-deployer` (`GACZXHZ7SC7KXBYWNATLW4BAWXF7WVWBZ3KTKCDAJT76AEKN3D4ZKZZM`), after the audit 4 fix: the guard refuses every rule change that names a rule id, policy id or signer id it does not know, so one signature can no longer add a hold and strip the policy from its rule (F1, `docs/threat-model.md` M11b).

| Item               | Value                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Contract ID        | `CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V`                                                             |
| Wasm hash          | `356f330280768deff5765fecad3775b27e6323b421d3b583e78e893c7770d48f`                                                     |
| Release wasm size  | 27 423 bytes (optimized by `stellar contract build`)                                                                   |
| Upload tx          | `9c4f9f1da494f026624eb081a5e0b164080ff125185a3edc0bb43300b903a32f`                                                     |
| Deploy tx          | `b77e452af22ac595fc4b24da7bb9c84536e5f771041f1402d50f7072045d0d88`                                                     |
| Smart account wasm | Smart Account Kit 0.11.1, hash `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` (already on testnet) |
| Toolchain          | Rust 1.100.1, `wasm32v1-none`, Stellar CLI 30.0.1, soroban-sdk 28.0.0, stellar-accounts 0.8.0                          |

Rebuild and check the hash:

```bash
cd contracts && stellar contract build --package arrha-policy
```

The policy keeps every entry per account (keyed by account address), so one deployment serves all Arrha wallets.

## arrha-factory (wallet factory)

Wasm uploaded 17 Dec 2026; this instance was deployed 24 Dec 2026 with `arrha-deployer` for the new policy. It deploys the kit account wasm with the guard as its only constructor policy and records every wallet; merchants trust a wallet only if `is_arrha_account(wallet)` is true (late-guard finding, `docs/threat-model.md`). Its wasm hash, policy and token are fixed at construction, so each token needs its own factory.

| Item              | Value                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Contract ID       | `CAZIOK6IKD7X6CAIHIDUGI5DLCW44ZKKRNIRI2Q3UVRCC7O4M54UPJID`                                                                              |
| Config            | kit wasm `c514d35e…b9e1`, policy `CDO56TTN…HST3V`, token Circle testnet USDC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| Wasm hash         | `1179ee0f17667be798cb00841c3a04a1e4ae9a647638edf5ac2370b5c7904ca8`                                                                      |
| Release wasm size | 5 696 bytes (6 242 before optimization)                                                                                                 |
| Upload tx         | `573637bd5b7b2df70c1aadc9f264afa29aaf732720923088c4979d8326118eef`                                                                      |
| Deploy tx         | `04befd3ee45f87edf3a24b8e13ab10f048f6f88e4869522eaabf909a90c47a47` (24 Dec; read back with `config`: the three values above)            |

```bash
cd contracts && stellar contract build --package arrha-factory
```

The factory wasm did not change (`1179ee0f…4ca8`); only a new instance was needed, because the policy address is fixed at construction.

## Worst-case budget (14 holds)

Measured by the integration test `fourteen_holds_budget_with_release_wasm`, which loads the release wasm above into the test host together with the real kit account wasm and a real Stellar Asset Contract, with 14 active holds on one account (the maximum, `MAX_HOLDS_PER_ACCOUNT`).

| Call                                                     | CPU instructions | Memory  |
| -------------------------------------------------------- | ---------------- | ------- |
| Payer `execute` transfer within the free balance         | 4 397 533        | 3.87 MB |
| Payer `execute` transfer below the held total (rejected) | 4 037 994        | 3.86 MB |
| Merchant capture                                         | 2 286 805        | 2.57 MB |
| Soroban per-transaction limit (testnet, 22 Dec 2026)     | 400 000 000      | 40 MB   |

The worst case uses about 1.1 % of the CPU limit and 10 % of the memory limit. The limits are network settings read from testnet (`configSettingContractComputeV0`); the CPU limit was 100 000 000 when this was first measured. The guard's cost grows linearly with the number of stored holds (one storage read each for the held total); the per-ledger outflow entry adds one temporary read and write per spend.

### Superseded deployments

- Policy `CAZ3BY4SDRJSNDXB6N3RRL2UDPB4RGPHUIIEI3PYFZRGE644IMMKTPCO` (wasm `e0005409cf59363c6811cd585ef5471b07ed4076a63d94213acacb3451c8db50`, upload tx `6224e2e705bffc4eb1901108e09d6cf5fc87b0fc2ffa713695a93b4483325008`, deploy tx `064bf1384a74503a26bc49b746d8b5a684c4ab0b5f441292bb6a69667dcdcba9`, 21 Dec) and its factory `CAAXCL6R3ITX4MZ7DQAWI3PVWENQVUVROGBJ2OSXA2VJWAALHC7LAEA4` (deploy tx `210126db8ffcc8da7cd943a9d537d3883d737a5b235935f38f3ab4b0396241cd`, 21 Dec) must not be used: with one signature a payer could add a hold and strip the policy from its rule, which left an unguarded rule on a genuine wallet, and then spend money held for another merchant, even after that merchant had verified the hold (audit 4, F1, Critical). Replaced 24 Dec 2026. Wallets from that factory keep the flaw for good and are not Arrha wallets for the new factory (`verifyHold` gives `NOT_FACTORY_ACCOUNT`).
- Policy `CAU4OLZJSSMM2CQ55OTIOE5Z7NS2BEGOFGQUA3WKAD4Z6S4DKAQII3FY` (wasm `48bd8427…8cda`, upload tx `21d335fa…6d94`, deploy tx `6b1c6661…ea86`, 17 Dec) and its factory `CCDOAQUIJYZTAODTW3LU5ZKNOLPXPMQPMSFNJKKG5SGIZAWFZ5GVRH5B` (deploy tx `34ede443…e644`, 17 Dec) must not be used: a capture booked in `__check_auth` was not counted as an outflow, so a payer with an accomplice merchant could put a capture and a new hold in one auth entry and leave the new hold unfunded (audit 3, F1, Critical). Replaced 21 Dec 2026. Wallets from that factory keep the old policy on rule 0 and are not Arrha wallets for the new factory. The runs further down that name these IDs are kept as history.
- `CAT7WEREWP7OL25FVLIK45AGGTQ4BAZ6PGDAXAQI5JQOVCP4KWDQBKHV` (wasm `811253f6…102b`, 17 Dec): same behaviour; replaced because the workspace lint fixes changed the wasm. Its e2e run passed as well.
- `CBSNMFRG5GG7GSEWITY3FWRXXHTCZFZU5JP364QLEVWMVLIRFJAYOC3Z` (wasm `c1d2ac24…c411`, 17 Dec) must not be used: several spends under one auth entry (or a hold and a spend together) were each checked against the same balance, so they could dip into held funds (`docs/threat-model.md`, M6). Found in independent review.
- `CDAH5MCI4JF4QAQT7VYX46DYXFZKZ7DQQKWKD2XSVJ3EPLPMVLUMROAN` (wasm `430330…ab3a`, 17 Dec): same behaviour, before the code-quality pass (checked arithmetic, no `get_unchecked`, doc comments). Its e2e run passed as well; replaced so the deployed wasm matches the branch.
- Spike policies `CBDVO25CHL5RUQEBRYVBP27GIQBHDUACXDOW5CNODIU6G3ZRZ6TNULKZ` and `CAGMDNFE…6REW` must not be used: their guard does not check the payer's signature, so anyone can move an account's free balance through the payer's rule (`docs/threat-model.md`, P1).

## End-to-end run (24 Dec 2026, current deployment, wallet from the factory)

Script: `scripts/testnet-e2e/testnet-e2e.ts`.

```bash
pnpm --filter @arrha/testnet-e2e start
```

Fresh friendbot keys every run. A throwaway test asset `ARRT` (7 decimals, issued by a fresh key) stands in for USDC: Circle's testnet USDC faucet needs a browser. A factory's token is fixed, so each run deploys its own `arrha-factory` for ARRT from the uploaded factory wasm, and the payer's wallet comes from `factory.deploy`. The payer and merchant signers are G-address `Delegated` signers standing in for the passkey. Rejected steps fail in the RPC's enforcing simulation (`Error(Auth, InvalidAction)` for auth-path rejections, `Error(Contract, #16)` = `InsufficientFunds` for the self-hold install); the unit tests pin the exact error per case.

| Contract                 | ID                                                         |
| ------------------------ | ---------------------------------------------------------- |
| Test token SAC (ARRT)    | `CB6BPSY5LNKJSAYBMOJW266DGY43HSQCAWSSMCHBCXMG5PE7QWORFLEW` |
| ArrhaPolicy              | `CDO56TTNYVURFM4VZB2ASQHKHXYGGVUC7LNPSCNRNFPZMLH54XTHST3V` |
| ArrhaFactory (ARRT, run) | `CD525OKZBI225CTCJ7MC3IOOF6WHB6KTXYDJLUOEQN3RBTHOKOK77NNJ` |
| Payer smart account      | `CDNJI3HT4G4ECDYW5ELGP45PL5JGD533F2YUMFJU3KFPYPRTX2NWAD23` |
| Merchant                 | `GDWNFO7E6DZIEOMRCKAMQNZDRTTZOH7HPFTMF3UH7NGQGFQM7VLRTI4R` |

| Step                                                                                          | Result                                    | Tx hash                                                            |
| --------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| Deploy `arrha-factory` for ARRT                                                               | ok                                        | `be5fff593cc69c7f53ca865a59d0975c189e61b3b4273bfe5bbb89f95db3500c` |
| `factory.deploy` smart account with guard                                                     | ok, `is_arrha_account` true               | `8fa623c4452a22d65ec79f648c2f4ace0f271d010f9a374082fdd959fab688f9` |
| Mint 1000 ARRT to account                                                                     | ok                                        | `2eb040ca863bfed1b1097b7cf33b82e5265ced2e3a63d59006489cf14b3ae85d` |
| Third party `execute` through payer rule, no signature                                        | rejected                                  | none                                                               |
| Payer approves 200 ARRT hold (`add_context_rule`)                                             | ok, held 200                              | `d2599028d75c11f580ab08ba38c99cde6165015a2504a06dbf5d3d435efa54c1` |
| **One entry: add a hold and `remove_policy` on the rule id it is about to get** (audit 4, F1) | rejected by the policy, `Forbidden` (#12) | none (simulated)                                                   |
| Control: one entry, add a hold and rename the payer's rule                                    | accepted                                  | none (simulated)                                                   |
| Control: the same attack on a wallet with the 21 Dec policy                                   | accepted: the flaw                        | none (simulated)                                                   |
| Merchant captures 140                                                                         | ok                                        | `215001e5c1aea031f7d100d880ec08462dfd286a81f29a13e19887399f802b27` |
| Merchant captures 61 more (60 left)                                                           | rejected                                  | none                                                               |
| (wait one ledger: the capture counts as an outflow in its ledger)                             | none                                      | none                                                               |
| Payer `execute` transfer 800 (free balance)                                                   | ok                                        | `79a143f8f31275e9bfc9069e8cbc3a204caf303d17a5ffce1db223c69cf72636` |
| Payer `execute` transfer 1 below held                                                         | rejected                                  | none                                                               |
| Payer direct `transfer` while held                                                            | rejected                                  | none                                                               |
| Payer removes active hold rule                                                                | rejected                                  | none                                                               |
| Payer opens a self-hold over held funds                                                       | rejected (`InsufficientFunds`)            | none                                                               |
| Payer removes the guard rule                                                                  | rejected                                  | none                                                               |
| Merchant releases remaining 60                                                                | ok, held 0                                | `8bc4cc3e140cfcde94e7df2ee0c7c0f3cab0c7d23e50a5f23b64dea22318912f` |
| Payer `execute` transfer 60 after release                                                     | ok                                        | `edeb4732f690292b07cc3b95e2830a39ae01df8ffee2b359f18874ce35cbb17b` |
| Payer removes released hold rule                                                              | ok                                        | `e5ded149d4a4781a36321bbfa4ab7907aad296c1c46bca385dcc4783cb24be39` |
| Mint 100 ARRT to account                                                                      | ok                                        | `75b01e0220d85bf42af4c83d6de743e93408db709206f53c31548a4da87f2e7f` |
| Payer approves 50 ARRT hold expiring at ledger 6408458                                        | ok, held 50                               | `4be81fb03d4cfd2eb9abde68b084acae855080818ea1c508e75f51da57d8e826` |
| Payer `execute` transfer 51 while short hold active                                           | rejected                                  | none                                                               |
| (wait until the hold expires)                                                                 | held 0                                    | none                                                               |
| Merchant captures after expiry                                                                | rejected                                  | none                                                               |
| Payer `execute` transfer 100 after expiry                                                     | ok                                        | `c5965320eef00b894dfc73cf54af120c978bb386e99e5140b573453af195ac25` |
| Payer removes expired hold rule                                                               | ok, balance 0                             | `4e683b99d69d24dfc028ec7a0668ccd5dff6de7c6aff250a45f6f1c8f1b825c0` |

Every hash was read back from Horizon as successful.

**The attack.** The three calls marked as simulated ran in the RPC's enforcing mode with real signatures and were never sent. One auth entry of the wallet covers two calls, `add_context_rule` and a second one, and the wallet checks both before the first runs. The refusal's diagnostic event comes from the policy contract with code 12. The two controls show that the call itself is well formed: the current policy accepts a harmless second call, and the 21 Dec policy accepts the attack. That the attack then really strips the policy from the rule was shown locally, by running the contract tests on the old guard (`docs/test-coverage.md`), not on testnet.

A first run on 24 Dec had the attack's call wrong (one rule id for two calls), so the wallet itself refused all three; the controls showed it, the script was corrected and the whole run above repeated. The other steps passed both times.

Runs on the superseded policies passed the ordinary steps; their hashes are in git history.

The script retries only transport errors of the public RPC (for example "preflight queue full; retry later"); a contract rejection is never retried.

## Merchant client run (24 Dec 2026, `ArrhaMerchant` in `packages/sdk`)

```bash
pnpm --filter @arrha/sdk example:hotel:testnet
```

The hotel example on the current policy, with fresh friendbot keys, a test asset and a factory made for it. The guest signs with a plain key (`Delegated`) in place of a passkey and approves from the request link; the hotel finds the approval through `createHoldFeed` and pays its own fees through `createRpcSubmitter`. Not covered: the relay submitter, a passkey, USDC and a durable store. Every hash was read back from Horizon as successful.

- Guest wallet: `CD7MM5FBH5Y6KWJMQE3WEO6PCPKANSESMPGSO5GP344RA3J76JGC6CTA`
- Hotel: `GDGPKQ2RTVOZWGOF5LYYJJCATHCHFJFTTL2S6QPFCEUBAOXJHKODF6NJ`

| Step                                                                    | Result                      | Tx hash                                                            |
| ----------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------ |
| Factory for the test asset                                              | ok                          | `06e9c79c4ef8e3893abb874fe1889f092786ac16f0baa688d15f1e2513016704` |
| Guest wallet deployed                                                   | ok                          | `68164bb23a2655dad18ee378ec2bc8f2abc52d5e0f12f92b69dc33e62e40cbaa` |
| Hotel asks for 200, the guest approves                                  | ok                          | `cc20b6f41be8a9de226eb0392dd14a9fa6b7b57d4af394abdaac26a038086e6b` |
| Hotel accepts it from the feed, `verifyHold` passes                     | ok                          | none                                                               |
| Hotel captures 120 as `room`; the answer is thrown away after it landed | ok, found on chain          | `c36aa117807e03df2daa6272c157713ab8a2ada8ed0da2cc2da9e27688f21219` |
| A new client on the same store captures `room` again                    | `alreadyDone`, nothing sent | none                                                               |
| Hotel captures 20 as `minibar`                                          | ok, 140 in total            | `2595b161491c6c6ea63dab46aa6ac1a0f2372baed5a3cb03cd97a8c6f5a52267` |
| Hotel releases the other 60                                             | ok                          | `53569a81dd7e15a45dacdf7c33e818f4561841c90a702290d466403d7ff43dfc` |

At the end the token contract shows 140 for the hotel and 360 of 500 for the guest.

## Web app run (24 Dec 2026, current contracts)

`pnpm --filter @arrha/web test:e2e:testnet`: the web app on its smart-account backend, a passkey wallet from Chromium's virtual authenticator deployed through the current factory, the relay mounted in the app with its default fee ceilings, and Circle testnet USDC. Fees and faucet USDC came from a throwaway sponsor account funded by friendbot for this run, not from the project's sponsor. Each hash was read back on Horizon (all successful) and the policy events were read from the RPC on `CDO56TTN…HST3V`.

- Merchant (demo key in the browser): `GDBTU3M5CFAVJ752VOMFB2E3TS4XNTLCLDLC5S2JSMSGJ3EV4H3BFTY7`
- Guest passkey wallet: `CDOTA2EYUL6MD3HR2E2QIZB4ROGMI5D5CIE3QLQCTMPVS6EB4IOBJPWT`

| Step                                                                 | Result                               | Fee (XLM) | Transaction                                                        |
| -------------------------------------------------------------------- | ------------------------------------ | --------- | ------------------------------------------------------------------ |
| Wallet deployed: `factory.deploy(salt, [passkey])` through the relay | ok, `guard_installed` (rule 0, USDC) | 0.059     | `7f4133c75dfddaa93af8ed55a11ea427ea97064151fa04b1afc7eb17ec1c69e1` |
| Faucet drips 250 USDC to the wallet                                  | ok                                   | 0.010     | `fc09e7fe7f59dda7c163b043ae1d9929a65b88893453feef884009310f28c8bd` |
| Guest approves a 20 USDC hold (passkey, `add_context_rule`)          | ok, `hold_created` rule 1, 20 USDC   | 0.066     | `9757ec232d8b760907553e9a5863ec0c24c4140e081938a7a0250f253572489d` |
| Guest sends 231 (more than the free 230)                             | refused in the app                   | none      | none                                                               |
| Guest sends 1 USDC to the merchant via `execute` (passkey)           | ok                                   | 0.002     | `bac7f812123023020c71c611fbf7f508fd9aaffcdffaf96039f5561505664b6d` |
| Merchant verifies the hold (`verifyHold`), captures 5                | ok, `hold_captured` 5, 15 left       | 0.021     | `c145a6ef1b0062808f4f47f5b2dd021d1a159dfdc0d066e1d219d24ca15cd7ff` |
| Merchant captures 16 (over the 15 left)                              | refused in the relay's simulation    | none      | none                                                               |
| Merchant releases the rest                                           | ok, `hold_released` 15               | 0.0009    | `07597168fc4c4f381cd7c15635dc03cff6e1baaa344150a77adeb3d0399f2900` |

The other testnet specs passed on the same day: a send to the demo recipient (`d54e0fbc9149be8509e3759399277bf177bb856dafc8032c6253c31afec5169f`, 3 USDC), a 200 USDC hold with 140 captured and 60 released on an iPhone and an Android viewport, the demo desk, desk reload, guests at once, and wallets of both retired factories, which the app reports as old. They did not all pass in one run: together they need more faucet drips than the daily limits allow, so the four specs that ran out were run again by themselves.

## Web app run (21 Dec 2026, superseded contracts)

`pnpm --filter @arrha/web test:e2e:testnet` with `ARRHA_POLICY_ID` / `NEXT_PUBLIC_ARRHA_POLICY_ID` and `ARRHA_FACTORY_ID` / `NEXT_PUBLIC_ARRHA_FACTORY_ID` set to the contracts of 21 Dec: the web app on its smart-account backend, a passkey wallet from Chromium's virtual authenticator deployed through their factory (`CAAXCL6R…AEA4`), the relay mounted in the app with its default fee ceilings, and Circle testnet USDC. Passed in 1.4 min. Each hash was read back on Horizon (all successful) and the policy events with `stellar events` on `CAZ3BY4S…KTPCO`.

- Merchant (demo key in the browser): `GA4BDXLLIAN3LNMX4JKC635GATSYUC6NWXDPNPRVRENSQ6AUTYVTBRUW`
- Guest passkey wallet: `CCZCVYWSXRSOIDA4LSUZBQHCTXDRFNKAMCZF5JKVPP4W6U6CPIYPVXNP`

| Step                                                                 | Result                               | Fee (XLM) | Transaction                                                        |
| -------------------------------------------------------------------- | ------------------------------------ | --------- | ------------------------------------------------------------------ |
| Wallet deployed: `factory.deploy(salt, [passkey])` through the relay | ok, `guard_installed` (rule 0, USDC) | 0.448     | `a0fe773e17a1cf66b9c524193e70c562740052bb70d9dac23250b55e8d20c3a9` |
| Faucet drips 50 USDC to the wallet                                   | ok                                   | 0.075     | `49c0c8afa341c3a8c761347fa17f0cf082c45d36099633f9d7a92ecbac8cfdf4` |
| Guest approves a 20 USDC hold (passkey, `add_context_rule`)          | ok, `hold_created` rule 1, 20 USDC   | 0.499     | `73dc5e34ee988bcb3883dc7670c8f68af7a93e8cdbb00935a73533059d6e74fa` |
| Guest sends 31 (more than the free 30)                               | refused in the app                   | none      | none                                                               |
| Guest sends 1 USDC to the merchant via `execute` (passkey)           | ok                                   | 0.002     | `8d0a97e826206963987a12c4e14df93d3cc1311d22c808c565cf73548afe7e06` |
| Merchant verifies the hold (`verifyHold`), captures 5                | ok, `hold_captured` 5, 15 left       | 0.148     | `c11ca04b9f3a936639c631abd01b4bc975a4271dfd5aa6eb652b587c445b28d5` |
| Merchant captures 16 (over the 15 left)                              | refused in the relay's simulation    | none      | none                                                               |
| Merchant releases the rest                                           | ok, `hold_released` 15               | 0.0009    | `940feed95f0ca4d1c91ff8c2bd9c0df814008610c63ee5bc17a79c46409da684` |

This run used the policy `CAZ3BY4S…KTPCO` and factory `CAAXCL6R…AEA4`, superseded on 24 Dec 2026. The runs below used the still older policy `CAU4OLZJ…II3FY` and factory `CCDOAQUI…RH5B`. They are kept as history; the flows are unchanged.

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

## Web app run (17 Dec 2026, superseded contracts, wallet from the factory)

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
