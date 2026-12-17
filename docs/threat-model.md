# Threat model

Draft. Written properly once the architecture is chosen (after the spike, 19 Dec 2026).

## Assets

- Payer funds held for a merchant.
- The guarantee a merchant relies on during an active hold.
- Fee-sponsor account balance (testnet).

## Actors

- Payer (passkey smart account owner).
- Merchant (capture / release).
- Fee sponsor (relays and pays fees for expected Arrha calls only).
- Any third party.

## Invariants to enforce

- A capture never exceeds what the payer approved, in total across partial captures.
- No capture after the hold expires.
- Only the named merchant can capture.
- An authorization cannot be replayed.
- During an active hold, the payer cannot move funds below the held total or remove the hold rule or guard.
- The fee sponsor signs only expected Arrha calls, under a fee ceiling and rate limit (fail-closed).
