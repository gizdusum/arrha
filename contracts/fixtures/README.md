# fixtures

`sak-0.11.1-account.wasm`: the smart-account contract that Smart Account Kit 0.11.1
deploys (OpenZeppelin stellar-accounts 0.8.0, soroban-sdk 28). Third-party, not
written for Arrha. Fetched from testnet with:

```bash
stellar contract fetch --wasm-hash c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1 --network testnet -o sak-0.11.1-account.wasm
```

sha256: `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1`.
Tests run Arrha's policy against this exact wasm so they match what real wallets run.

Licenses: Smart Account Kit (Apache-2.0) and OpenZeppelin Stellar Contracts (MIT); see
[`NOTICE`](../../NOTICE) in the repository root.
