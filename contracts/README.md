# contracts

Soroban contracts for Arrha. Built on Stellar. Testnet only.

- `arrha-policy`: the production contract. One OpenZeppelin smart-account policy with two roles: **hold** (on a `CallContract(token)` rule signed only by the merchant) and **guard** (on the payer's default rule). Deployed on testnet: `docs/testnet.md`. Attack cases and the tests that cover them: `docs/threat-model.md`. Known limits: `docs/LIMITATIONS.md`.
- `spike`: throwaway prototype from the design spike (`docs/spike-results.md`), kept as evidence. Do not deploy.
- `fixtures/sak-0.11.1-account.wasm`: the Smart Account Kit 0.11.1 account wasm, used by the tests.

```bash
cargo test -p arrha-policy                        # unit + integration tests
stellar contract build --package arrha-policy     # wasm in target/wasm32v1-none/release/
```

Versions are pinned on purpose: soroban-sdk 28.0.0 and stellar-accounts =0.8.0 match the kit account wasm.
