// Was testnet reset? And the defaults of ttl-extend.ts, apart from it so that tests can read them
// (that script starts working as soon as it is loaded).

/** How far ahead `ttl:extend` keeps the policy: the network's maximum today, like the factory. */
export const DEFAULT_POLICY_DAYS = 180;
/** What one run may cost before it refuses. From 30 to 180 days cost 32 XLM on 24 Dec 2026. */
export const DEFAULT_MAX_XLM = 100;
/** `ttl:extend` ends with this when testnet was reset; 1 is every other refusal or failure. */
export const RESET_EXIT_CODE = 3;

/** The transaction that deployed the policy (deploy/testnet/deployment.json). Only a reset loses it. */
export const POLICY_DEPLOY_TX = "b77e452af22ac595fc4b24da7bb9c84536e5f771041f1402d50f7072045d0d88";

/** A contract is missing because testnet started again from nothing. */
export class TestnetResetError extends Error {
  constructor() {
    super("testnet was reset, run testnet:recover (docs/RUNBOOK.md); nothing was sent");
    this.name = "TestnetResetError";
  }
}

/**
 * Whether testnet was reset since the policy was deployed: Horizon answers, and does not know the
 * deploy transaction. Any other answer throws, so an outage is never called a reset.
 */
export async function testnetWasReset(horizonUrl: string): Promise<boolean> {
  const r = await fetch(`${horizonUrl}/transactions/${POLICY_DEPLOY_TX}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (r.ok) return false;
  if (r.status === 404) return true;
  throw new Error(`Horizon answered ${String(r.status)}: cannot tell whether testnet was reset`);
}

/** What `ttl:extend` says about a missing contract. */
export async function missingContract(id: string, horizonUrl: string): Promise<Error> {
  return (await testnetWasReset(horizonUrl))
    ? new TestnetResetError()
    : new Error(`${id}: no contract instance`);
}
