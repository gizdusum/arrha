# Testnet deploy data

What is needed to bring the Arrha contracts back at the same addresses after a Stellar testnet
reset. `pnpm testnet:recover` reads it; [`docs/RUNBOOK.md`](../../docs/RUNBOOK.md) says when to run
it. Everything here is public: no keys.

`deployment.json` holds the network, the deployer's public address, the salts, the constructor
arguments, the wasm hashes and the deploy transactions. On 25 Dec 2026 the salts, wasm hashes and
arguments were read out of the deploy transactions on Horizon, and all three addresses were
recomputed from them and matched. `packages/relay/test/testnet-recover.test.ts` recomputes them on
every test run.

`wasm/` holds the code that runs on testnet, fetched on 25 Dec 2026 with
`stellar contract fetch --wasm-hash <hash> --network testnet`. The sha256 of each file is its hash
on chain.

| File                     | What                                   | Bytes  | sha256            |
| ------------------------ | -------------------------------------- | ------ | ----------------- |
| `arrha-policy.wasm`      | `contracts/arrha-policy`, ours         | 27 423 | `356f3302…70d48f` |
| `arrha-factory.wasm`     | `contracts/arrha-factory`, ours        | 5 696  | `1179ee0f…904ca8` |
| `webauthn-verifier.wasm` | Third party, checks passkey signatures | 12 105 | `e63a030d…d72b76` |

The wallet code (`c514d35e…04b9e1`) is already in `contracts/fixtures/`.

**Reproducible.** Both Arrha files were built again from source on 25 Dec 2026, in a clean checkout
on an Apple silicon Mac (Rust 1.100.1, Stellar CLI 30.0.1, `stellar contract build --locked`), and
came out byte for byte the same. Not tried on another kind of machine.

**The verifier is not Arrha's work.** It is `multisig-webauthn-verifier-example` from
[OpenZeppelin Stellar Contracts](https://github.com/OpenZeppelin/stellar-contracts), MIT licence
(text in [`NOTICE`](../../NOTICE)), which allows this copy. stellar.expert lists the build as
verified from commit `1e513890ecf79833c9d6e7ef38a9358001c0b111`; we did not repeat that build.

It was deployed by the shared deployer of Smart Account Kit, whose key is public by design: it is
the sha256 of the text `openzeppelin-smart-account-kit`. So anyone can bring the verifier back at
the same address, and after a reset anyone could also put other code there first. That is why
`testnet:recover` accepts the address only with the wasm hash above.
