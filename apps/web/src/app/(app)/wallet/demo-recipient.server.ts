import { loadSponsor, readEnv } from "@arrha/relay";
import { config } from "@/lib/arrha/config";
import { pickDemoRecipient } from "./demo-recipient";

/**
 * The demo recipient, worked out on the server: `ARRHA_DEMO_RECIPIENT`, else the public key of
 * the sponsor (derived here from its secret, which never leaves the server). Null when neither
 * is set, which hides the chip.
 */
export function demoRecipientAddress(): string | null {
  const mock = config.backend === "mock";
  let sponsorPublic: string | null = null;
  if (!mock) {
    try {
      sponsorPublic = loadSponsor(readEnv()).publicKey();
    } catch {
      sponsorPublic = null;
    }
  }
  return pickDemoRecipient({ mock, override: process.env.ARRHA_DEMO_RECIPIENT, sponsorPublic });
}
