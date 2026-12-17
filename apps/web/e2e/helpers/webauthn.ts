import type { BrowserContext, CDPSession, Page } from "@playwright/test";

/**
 * Virtual WebAuthn authenticator for passkey e2e tests (Chromium, via CDP).
 *
 * It behaves like a platform passkey (internal transport, resident keys,
 * user verification) so `navigator.credentials.create/get` succeed without
 * a real device. Real-device checks (iPhone Face ID) are still done by hand.
 *
 *   const auth = await addVirtualAuthenticator(page);
 *   // ... create a wallet in the UI ...
 *   expect(await auth.credentials()).toHaveLength(1);
 *   await auth.remove();
 */
export interface VirtualAuthenticator {
  readonly id: string;
  readonly session: CDPSession;
  credentials(): Promise<VirtualCredential[]>;
  /**
   * The full credentials, private keys included, to copy into another authenticator with
   * `importCredential`: a stand-in for a passkey synced to a second device. Test keys only.
   */
  exportCredentials(): Promise<ExportedCredential[]>;
  importCredential(credential: ExportedCredential): Promise<void>;
  /** Make the next ceremonies fail user verification (e.g. "Face ID declined"). */
  setUserVerified(verified: boolean): Promise<void>;
  remove(): Promise<void>;
}

export interface VirtualCredential {
  credentialId: string;
  isResidentCredential: boolean;
  rpId?: string;
  userHandle?: string;
  signCount: number;
}

/** A virtual credential as CDP gives it (`WebAuthn.Credential`), private key included. */
export interface ExportedCredential {
  credentialId: string;
  isResidentCredential: boolean;
  rpId?: string;
  privateKey: string;
  userHandle?: string;
  signCount: number;
}

export async function addVirtualAuthenticator(
  page: Page,
  context: BrowserContext = page.context(),
): Promise<VirtualAuthenticator> {
  const session = await context.newCDPSession(page);
  await session.send("WebAuthn.enable", { enableUI: false });
  const { authenticatorId } = await session.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  return {
    id: authenticatorId,
    session,
    async credentials() {
      const res = await session.send("WebAuthn.getCredentials", { authenticatorId });
      return res.credentials.map((c) => ({
        credentialId: c.credentialId,
        isResidentCredential: c.isResidentCredential,
        ...(c.rpId !== undefined ? { rpId: c.rpId } : {}),
        ...(c.userHandle !== undefined ? { userHandle: c.userHandle } : {}),
        signCount: c.signCount,
      }));
    },
    async exportCredentials() {
      const res = await session.send("WebAuthn.getCredentials", { authenticatorId });
      return res.credentials.map((c) => ({
        credentialId: c.credentialId,
        isResidentCredential: c.isResidentCredential,
        ...(c.rpId !== undefined ? { rpId: c.rpId } : {}),
        privateKey: c.privateKey,
        ...(c.userHandle !== undefined ? { userHandle: c.userHandle } : {}),
        signCount: c.signCount,
      }));
    },
    async importCredential(credential: ExportedCredential) {
      await session.send("WebAuthn.addCredential", { authenticatorId, credential });
    },
    async setUserVerified(verified: boolean) {
      await session.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: verified });
    },
    async remove() {
      await session.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
      await session.send("WebAuthn.disable");
    },
  };
}
