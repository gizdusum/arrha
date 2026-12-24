# STRIDE threat model

The system as a whole, sorted by [STRIDE](https://en.wikipedia.org/wiki/STRIDE_model). The
contract's invariants (M1 to M16, P1 to P6), the code that enforces each and the tests that prove it
are in [threat-model.md](threat-model.md); this page points there and does not repeat them. State of
25 Dec 2026: Stellar testnet, test money, **no external audit**.

## Data flow and trust boundaries

```mermaid
flowchart LR
  subgraph guest["Guest's device"]
    payer(["Payer"])
    wallet["Wallet page"]
    passkey[("Passkey, in the phone or password manager")]
  end
  subgraph merchant["Merchant's device"]
    clerk(["Merchant"])
    desk["Front desk, or a backend with the SDK"]
    mkey[("Merchant key")]
  end
  subgraph server["Arrha server"]
    app["Web app, beta gate"]
    relay["Fee sponsor and test faucet"]
    skey[("Sponsor key, limits, budgets")]
  end
  subgraph network["Stellar testnet"]
    rpc["RPC and Horizon, run by others"]
    subgraph chain["Ledger"]
      account["Payer's smart account"]
      policy["arrha-policy"]
      factory["arrha-factory"]
      usdc["USDC contract, run by its issuer"]
    end
  end

  payer --> wallet
  clerk --> desk
  passkey -- "1 signature" --> wallet
  mkey -- "2 signature" --> desk
  desk -- "3 hold request in a link or QR" --> wallet
  app -- "4 pages and scripts" --> wallet
  app -- "4 pages and scripts" --> desk
  wallet -- "5 signed call" --> relay
  desk -- "5 signed call" --> relay
  skey --- relay
  relay -- "6 transaction, fee paid" --> rpc
  wallet -- "7 reads" --> rpc
  desk -- "7 reads, verifyHold" --> rpc
  rpc --> account
  factory -- "8 deploys with the guard" --> account
  account -- "9 every call is checked" --> policy
  account -- "10 transfer" --> usdc
```

| Boundary                            | What crosses it              | Why the other side is not simply believed                                                                                                                                                                                                  |
| ----------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B1. Merchant to guest (3)           | An unsigned request link     | Anyone can write one, with any name. The wallet says "Name not verified" and shows the address that will be paid                                                                                                                           |
| B2. Server to browsers (4)          | Pages and scripts            | **Believed.** A changed page could ask for a signature on something else                                                                                                                                                                   |
| B3. Browsers to the relay (5)       | A call and its authorization | The relay takes it apart and pays only for the listed Arrha calls. It cannot sign for a payer or a merchant                                                                                                                                |
| B4. Anyone to the network (6, 7)    | Transactions and reads       | The chain checks each signature. A **read** is believed: `verifyHold` is as honest as the RPC behind it                                                                                                                                    |
| B5. Account to policy (9)           | A call to allow or refuse    | The policy acts only on the account's own authorization, but any contract can report holds of its own. A merchant needs the factory's word as well ([the seven checks](threat-model.md#what-a-merchant-must-check-before-trusting-a-hold)) |
| B6. Account to the USDC issuer (10) | A transfer                   | The issuer can freeze an address. Arrha cannot prevent it                                                                                                                                                                                  |

What crosses no boundary: the passkey's private key never leaves the guest's device or password
manager, and Arrha has no key that can move a payer's money or change a contract.

## The threats

**Closed** means that code refuses it and a test proves it. **Reduced** means that something limits it
and the rest is accepted on testnet. **Open** means that nothing stops it yet.

### Spoofing: pretending to be someone

| #   | Threat                                                     | Answer                                                                                                       | State                        |
| --- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| S1  | A stranger spends from a wallet or approves a hold in it   | The guard asks for every signer of the payer's rule (P1); wrong signatures fail in the account               | Closed                       |
| S2  | Another merchant captures or releases a hold               | M3, M5                                                                                                       | Closed                       |
| S3  | A contract that is no Arrha wallet shows a merchant a hold | `verifyHold`: factory, wallet code, rules, record and balance. Fail-closed, one test per reason              | Closed for who runs it       |
| S4  | A request link uses a known hotel's name                   | "Name not verified" and the paid address in the wallet. No register of merchants exists                      | Reduced                      |
| S5  | A copy of the site asks for signatures                     | A passkey works only on the site's own host name. Whoever takes over the domain can ask for real signatures  | Reduced; the domain is open  |
| S6  | Somebody uses the merchant's key                           | The demo desk keeps it in its browser tab. Whoever has it can capture that desk's holds, up to their amounts | Open; must not go to mainnet |

### Tampering: changing something

| #   | Threat                                                                      | Answer                                                                                                                                                       | State                     |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| T1  | A capture above the approved amount, after expiry, or to another address    | M1, M2, M3                                                                                                                                                   | Closed                    |
| T2  | The payer changes, shortens or removes an active hold, or removes the guard | M11, M11b, M12, M13, M14                                                                                                                                     | Closed; M11b was Critical |
| T3  | The payer spends held money: transfer, burn, allowance, another contract    | M6, M8, M9                                                                                                                                                   | Closed; M6 was Critical   |
| T4  | The same money is held twice                                                | M7, M7b                                                                                                                                                      | Closed; M7b was Critical  |
| T5  | The account's code is replaced                                              | M15. The policy and the factory have no upgrade entry point either, so a flaw in them cannot be patched in place                                             | Closed, at that price     |
| T6  | The relay or the way to it changes a signed call                            | The authorization covers the exact call; the network refuses any other. `packages/relay/test/randomized.test.ts` flips every bit of an allowed request       | Closed                    |
| T7  | The server or a dependency serves a changed page                            | Scripts only by nonce or from our own origin, pinned dependencies and Actions, no install scripts but one. Someone with the server can still change the page | Reduced                   |
| T8  | A faulty dependency gets into the contracts                                 | Exact versions, `--locked`, a wasm that anyone can rebuild ([DEPLOYMENT.md](../DEPLOYMENT.md)), the [static scan](static-scan.md)                            | Reduced                   |

### Repudiation: denying it afterwards

| #   | Threat                                                | Answer                                                                                                                                              | State   |
| --- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| R1  | A payer denies a hold, or a merchant denies a capture | Each needs their own signature, in a public transaction                                                                                             | Closed  |
| R2  | A capture is announced that never paid                | `hold_captured` tells of the authorization only; the token's `transfer` event is the proof of payment (P5)                                          | Reduced |
| R3  | What was agreed cannot be shown later                 | The chain has amount, merchant and expiry. The name and the reference are in an unsigned link and one browser. An RPC keeps events for about 7 days | Open    |

### Information disclosure: seeing too much

| #   | Threat                                                    | Answer                                                                                                                                                    | State    |
| --- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| I1  | Anyone reads a wallet's holds, merchants and amounts      | They are public on chain and cannot be erased. Accepted by design; what the law says is [an open question](mainnet-readiness.md#13-data-protection)       | Open     |
| I2  | Whoever sees a request link reads name, amount, reference | Not encrypted. The link holds no key                                                                                                                      | Accepted |
| I3  | The sponsor key leaks from the server                     | One settings file outside git, readable by root and the service, and its backups. The loss is the sponsor's test XLM; no hold and no payer can be touched | Reduced  |
| I4  | A refusal tells an attacker how the relay works           | Answers carry a fixed code; the simulation's detail stays in the server's log                                                                             | Closed   |

### Denial of service: stopping it

| #   | Threat                                                       | Answer                                                                                                                                                                                         | State                 |
| --- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| D1  | Somebody uses up the sponsor's money                         | Limits per client, wallet and hour, a ceiling per call, a daily budget, no contract signers. Reaching the budget stops the service, not the loss of money, so it can be used to stop it        | Reduced               |
| D2  | The relay is down when a merchant must capture before expiry | The chain does not need the relay: with the SDK a merchant can send the call and pay the fee. The desk cannot do that yet                                                                      | Open for the desk     |
| D3  | A payer fills their wallet with holds or blocks it           | At most 14 holds, within the network's limits (M16). A payer can lock only themselves; captures go on (P3)                                                                                     | Closed                |
| D4  | Contract entries are archived                                | A daily job keeps the shared contracts about 180 days ahead, with an alarm under 14. Nothing extends a wallet's own entries, and the cost of a capture from an archived wallet is not measured | Reduced               |
| D5  | The RPC lies, stands still or is away                        | Every reader fails closed. A lying RPC can fool a merchant (B4)                                                                                                                                | Reduced               |
| D6  | The issuer freezes a wallet, or testnet is reset             | Outside Arrha. `verifyHold` does not ask about a freeze yet. After a reset the contracts come back at the same addresses ([RUNBOOK.md](RUNBOOK.md)); the holds do not                          | Open; reset rehearsed |

### Elevation of privilege: doing more than allowed

| #   | Threat                                                                | Answer                                                                                                                                                  | State                  |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| E1  | A payer calls the policy and declares a capture that never happened   | M10                                                                                                                                                     | Closed                 |
| E2  | A wallet gets the guard late, with an older way around it             | The policy cannot see it. The factory's word can: `is_arrha_account`, inside `verifyHold`                                                               | Closed for who runs it |
| E3  | The sponsor pays for something that is not Arrha                      | An allowlist of six calls; anything else is refused, and so is a listed call whose facts on chain cannot be read                                        | Closed                 |
| E4  | An administrator takes money or changes a rule                        | The contracts have no administrator                                                                                                                     | Closed                 |
| E5  | Someone gets around the beta code                                     | It keeps strangers out of a demo and protects no money                                                                                                  | Accepted               |
| E6  | A flaw in the wallet code or the passkey verifier, which others wrote | The wallet code is pinned by hash (Smart Account Kit 0.11.1 with OpenZeppelin 0.8.0). Arrha has not reviewed all of it, and every guarantee rests on it | Open; needs the audit  |

## What an auditor should look at first

All three Critical flaws found so far (M6, M7b and M11b, all by internal review, all fixed) had one
root: **the account checks every call of an authorization before any of them runs**, so the policy
decides on a state that is about to change. That is where a fourth would most likely be:

1. `guard.rs`, `self_call` and `token_call`: anything that is true at the check and false when the
   call runs.
2. `storage.rs`, `Outflow`: the sum per ledger that closes M6 and M7b.
3. What the policy cannot read, because the token or the account is already on the call stack.
4. The seven checks of `verifyHold` against a wallet built to deceive.
5. E6: the kit's `__check_auth` and the passkey verifier.

## Open, in the order it matters

| Threat | What would close it                                                    | Gate in [mainnet-readiness.md](mainnet-readiness.md) |
| ------ | ---------------------------------------------------------------------- | ---------------------------------------------------- |
| E6     | An external audit that covers the wallet code and the verifier         | 2                                                    |
| S6     | Merchant keys in the merchant's own wallet or custody                  | 4                                                    |
| S5     | The domain locked for years, a way to sign without the website         | 9                                                    |
| D2     | A desk that can pay its own fee                                        | 7                                                    |
| D6     | `verifyHold` asks the token whether the wallet and merchant are frozen | 5                                                    |
| D4     | A hold's entries live as long as the hold                              | 8                                                    |
| R3, I1 | A decision on records and personal data, on a lawyer's advice          | 13                                                   |

How a fault would be noticed: [monitoring-plan.md](monitoring-plan.md).
