# contracts

Soroban contracts for Arrha. Built on Stellar. Testnet only.

- `arrha-policy`: the production contract. One OpenZeppelin smart-account policy with two roles: **hold** (on a `CallContract(token)` rule signed only by the merchant) and **guard** (on the payer's default rule). Deployed on testnet: `docs/testnet.md`. Attack cases and the tests that cover them: `docs/threat-model.md`. Known limits: `docs/LIMITATIONS.md`.
- `arrha-factory`: deploys guest wallets (the Smart Account Kit account with the guard on rule 0) at an address bound to the passkey, and records each one, so a merchant can ask `is_arrha_account`. Its wallet wasm, policy and token are fixed when it is deployed. Deployed on testnet: `docs/testnet.md`.
- `spike`: throwaway prototype from the design spike (`docs/spike-results.md`), kept as evidence. Do not deploy.
- `fixtures/sak-0.11.1-account.wasm`: the Smart Account Kit 0.11.1 account wasm, used by the tests.

```bash
pnpm contracts:build                              # from the repository root; wasm in target/wasm32v1-none/release/
cargo test -p arrha-policy -p arrha-factory       # here; two tests run that wasm and fail without it
pnpm contracts:test                               # from the repository root: both of the above
```

Versions are pinned on purpose: soroban-sdk 28.0.0 and stellar-accounts =0.8.0 match the kit account wasm.
