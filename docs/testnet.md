# Testnet deployment

Testnet only. No mainnet deployment, no real funds.

## arrha-policy (production contract)

Deployed 17 Dec 2026 from branch `feat/arrha-policy-ef17fc` with the CLI identity `arrha-deployer` (`GACZXHZ7SC7KXBYWNATLW4BAWXF7WVWBZ3KTKCDAJT76AEKN3D4ZKZZM`).

| Item | Value |
|---|---|
| Contract ID | `CDAH5MCI4JF4QAQT7VYX46DYXFZKZ7DQQKWKD2XSVJ3EPLPMVLUMROAN` |
| Wasm hash | `430330131ec3f558ec845f75616da2246d25a6093d6eaddc216fedccb461ab3a` (23 302 bytes) |
| Deploy tx | `59feae4b629fde35bd03c67e79f7e567186f30bb2f9e9a0eec0d26d5905c5766` |
| Smart account wasm | Smart Account Kit 0.11.1, hash `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` (already on testnet) |
| Toolchain | Rust 1.100.1, `wasm32v1-none`, Stellar CLI 30.0.1, soroban-sdk 28.0.0, stellar-accounts 0.8.0 |

Rebuild and check the hash:

```bash
cd contracts && stellar contract build --package arrha-policy
```

The policy is stateless per deployment: every account keeps its own entries (keyed by account address), so one deployment serves all Arrha wallets.

### Superseded

The spike policy `CBDVO25CHL5RUQEBRYVBP27GIQBHDUACXDOW5CNODIU6G3ZRZ6TNULKZ` (and `CAGMDNFE…6REW`) must not be used. Its guard does not check the payer's signature, so anyone can move an account's free balance through the payer's rule (see `docs/threat-model.md`, T1).

## End-to-end run (17 Dec 2026)

Script: `scripts/testnet-e2e/testnet-e2e.ts`.

```bash
pnpm --filter @arrha/testnet-e2e start
```

Fresh friendbot keys every run. A throwaway test asset `ARRT` (7 decimals, issued by a fresh key) stands in for USDC: Circle's testnet USDC faucet needs a browser. The payer and merchant signers are G-address `Delegated` signers standing in for the passkey. Rejected steps fail in the RPC's enforcing simulation (`Error(Auth, InvalidAction)` for auth-path rejections, `Error(Contract, #16)` = `InsufficientFunds` for the self-hold install); the unit tests pin the exact error per case.

| Contract | ID |
|---|---|
| Test token SAC (ARRT) | `CAHDVSEORRAIJNPZIGR7BCO7REVRVSXYPST27JP64NM5ZEBXCEZYUHUL` |
| ArrhaPolicy | `CDAH5MCI4JF4QAQT7VYX46DYXFZKZ7DQQKWKD2XSVJ3EPLPMVLUMROAN` |
| Payer smart account | `CDSCVSUXXPLTWHWGAWKMUQKH66QT3SY5D33VYG6FLJNEAU4T4S5Q66HK` |
| Merchant | `GC2DMKWJ6I3YGFWPOZ45MZ4PU3KZQX3CPZZGNRIAIBLQGYHU6GEZKDJ6` |

| Step | Result | Tx hash |
|---|---|---|
| Deploy smart account with guard | ok | `3c719fe502bb6bb2c5cb3e108081a3b6e5e78a6a03a027345128884e1ccebdbf` |
| Mint 1000 ARRT to account | ok | `e5e2df00939db9ed602885454768060d395c61eb3d42109e483f2559c63da11b` |
| Third party `execute` through payer rule, no signature | rejected | — |
| Payer approves 200 ARRT hold (`add_context_rule`) | ok, held 200 | `dbbd1744f22a417f3361e0ca20050989e36985c36a07c51cdbd50b8f8b8ae760` |
| Merchant captures 140 | ok | `9fd6d456042d195983a229fa78e1c271b933168e5a90058a30ead9a44056a606` |
| Merchant captures 61 more (60 left) | rejected | — |
| Payer `execute` transfer 800 (free balance) | ok | `53651b45494f0e3051f1383128882660d08a9835dcc83a05f5274814af48f1c3` |
| Payer `execute` transfer 1 below held | rejected | — |
| Payer direct `transfer` while held | rejected | — |
| Payer removes active hold rule | rejected | — |
| Payer opens a self-hold over held funds | rejected (`InsufficientFunds`) | — |
| Payer removes the guard rule | rejected | — |
| Merchant releases remaining 60 | ok, held 0 | `0b2819f72db2418504cb9bb04cd115754f70b14b14372195c74523f65a3db18c` |
| Payer `execute` transfer 60 after release | ok | `c1777d5c8d7cefcb00c257ce587f71004eac29d6d94497321d1a1e3346fdd1f0` |
| Payer removes released hold rule | ok | `31082ac5a28ca42719992e241a4d283e5d6b8b569865463f7086cbf1d69cc530` |
| Mint 100 ARRT to account | ok | `455a20a0ac0a7d1b452681a32e1f81fee7f8b8c04a01c0406f2eb4c56a0b7c47` |
| Payer approves 50 ARRT hold expiring at ledger 6298080 | ok, held 50 | `3823cf203cb76e166dbccc01526141e085707918e70c59fe1f1afcedcb43959e` |
| Payer `execute` transfer 51 while short hold active | rejected | — |
| (wait until the hold expires) | held 0 | — |
| Merchant captures after expiry | rejected | — |
| Payer `execute` transfer 100 after expiry | ok | `6a32326accea2ec38de7dc29bd0b3068d1e06825f7f02f7a156089aa477b65fe` |
| Payer removes expired hold rule | ok, balance 0 | `e6d34669dd4c357e67eedbd78aac80437b0d90583f2e0ae456e64fd360af8bdd` |

Explorer: `https://stellar.expert/explorer/testnet/tx/<hash>`.
