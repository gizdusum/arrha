/**
 * How the guest wallet treats the relay's answers to `factory.deploy`, apart from the kit so it
 * can be tested. The wallet's address comes from the factory, never from the relay.
 *
 * - `SUCCESS`: deployed; `registered` tells whether the faucet will serve it.
 * - `EXISTS`: the factory already deployed it, nothing was sent; also carries `registered`.
 * - `PENDING` / `IN_FLIGHT`: may still land. Wait until the factory vouches for the wallet, then
 *   ask the relay once more, which answers `EXISTS` and records a deployment it sent itself.
 * - A refusal or network error while the factory already vouches for the wallet (someone sent
 *   the same deployment) counts as created, after the same one retry.
 * - No answer that says what happened (the connection dropped, a proxy gave up, the relay lost the
 *   network or failed; `unanswered` in lib/arrha/sent.ts): the deployment may still be on
 *   its way, so the same one is asked for once more before anything is called a failure. The
 *   address follows from the passkey, so asking twice can never make a second wallet.
 */
import type { WalletDeployResult } from "@/lib/arrha/chain/relay-client";
import { notSent, unanswered } from "../arrha/sent.ts";
import { msg } from "../i18n/translate.ts";

export interface DeployDeps {
  /** The factory's address for this passkey. */
  address: string;
  /** Sends `factory.deploy` through the relay. */
  send(): Promise<WalletDeployResult>;
  /** Whether the factory vouches for the wallet now. */
  deployed(): Promise<boolean>;
  /** Waits until the factory vouches for the wallet; throws on timeout. */
  waitUntilDeployed(): Promise<void>;
}

export class DeployAddressMismatch extends Error {
  constructor() {
    super(msg("The fee sponsor reported a different wallet address than the factory gives"));
    this.name = "DeployAddressMismatch";
  }
}

/** Resolves once the wallet is deployed; `registered`: the relay's faucet will serve it. */
export async function deployThroughRelay(d: DeployDeps): Promise<{ registered: boolean }> {
  const first = await sendChecked(d)
    .catch((e: unknown) => {
      if (unanswered(e) || (notSent(e) && !isBusy(e))) return sendChecked(d);
      throw e;
    })
    .catch(async (e: unknown) => {
      if (e instanceof DeployAddressMismatch || !(await d.deployed().catch(() => false))) throw e;
      return null;
    });
  if (first?.status === "EXISTS") return { registered: first.registered };
  if (first?.status === "SUCCESS" && first.registered) return { registered: true };

  await d.waitUntilDeployed();
  // One more ask: a deployment the relay sent itself is recorded on this answer.
  const again = await sendChecked(d).catch((e: unknown) => {
    if (e instanceof DeployAddressMismatch) throw e;
    return null;
  });
  if (again?.status === "EXISTS" || again?.status === "SUCCESS") {
    return { registered: again.registered };
  }
  return { registered: false };
}

/** The sponsor's queue was full for as long as the relay waits: asking at once changes nothing. */
const isBusy = (e: unknown) => e instanceof Error && "reason" in e && e.reason === "NETWORK_BUSY";

async function sendChecked(d: DeployDeps): Promise<WalletDeployResult> {
  const r = await d.send();
  if (r.account !== d.address) throw new DeployAddressMismatch();
  return r;
}
