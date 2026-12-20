## What and why

<!-- One or two sentences. Link the issue if there is one. -->

## How it was checked

- [ ] `pnpm lint:dashes`, `pnpm format:check`, `pnpm lint` and `pnpm typecheck`
- [ ] Unit tests for every allow and deny path touched
- [ ] Contract changes: `pnpm contracts:lint` and `pnpm contracts:test`, with an adversarial test
      for any new rule, asserting the exact error code
- [ ] E2E specs touched, if any
- [ ] Opt-in testnet run, if the change touches the chain path (paste the transaction hashes)

## Docs

- [ ] README "How to run", `docs/LIMITATIONS.md`, `docs/threat-model.md` and `docs/testnet.md`
      match the change (or nothing in them changed)
- [ ] Anything unfinished or mocked is stated in `docs/LIMITATIONS.md`

## Rules

- [ ] Testnet only; no secrets, keys, beta codes, personal emails or server addresses in the diff
- [ ] No automatic payments: every hold is still approved by the payer's passkey, and a capture
      still cannot exceed the approval or pass the expiry
- [ ] Wording: "Built on Stellar", no Stellar logo, no "earn", "yield" or "interest"
