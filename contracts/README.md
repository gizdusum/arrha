# contracts

Soroban contracts for Arrha. Nothing is implemented yet.

Planned (see `docs/HANDOFF.md` §4):

- `arrha-hold`: smart-account policy that lets one merchant `transfer` up to the held amount from the payer's account until expiry.
- `arrha-guard`: smart-account policy that stops the payer from moving funds below the sum of active holds, or removing active hold rules or the guard.
- `arrha-escrow` (fallback): time-limited escrow with authorize / capture / void / reclaim / refund.

The choice between the policy design and the escrow fallback is made by the spike in `docs/spike-results.md` (deadline 19 Dec 2026).
