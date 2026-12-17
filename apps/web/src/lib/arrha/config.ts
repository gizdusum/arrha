import { z } from "zod";

/**
 * Public, non-secret client config. Values come from NEXT_PUBLIC_* env vars
 * (see apps/web/.env.example); defaults are the public testnet values.
 * Next.js inlines NEXT_PUBLIC_* only when accessed literally, hence the list.
 */
const schema = z.object({
  network: z.literal("testnet"),
  rpcUrl: z.url(),
  networkPassphrase: z.string().min(1),
  smartAccountWasmHash: z.string().regex(/^[0-9a-f]{64}$/),
  webauthnVerifier: z.string().regex(/^C[A-Z2-7]{55}$/),
  backend: z.enum(["mock", "smart-account", "escrow"]),
  /**
   * Relayer (fee sponsor) that pays for smart-account deployment and calls.
   * smart-account-kit 0.11.1 refuses to deploy a wallet without one (or a
   * private deployer key, which must never reach the browser). Unset until
   * the Arrha fee sponsor exists.
   */
  relayerUrl: z.url().nullable(),
});

export type ArrhaConfig = z.infer<typeof schema>;

export const config: ArrhaConfig = schema.parse({
  network: process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet",
  rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
  networkPassphrase:
    process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
  smartAccountWasmHash:
    process.env.NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH ??
    "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifier:
    process.env.NEXT_PUBLIC_WEBAUTHN_VERIFIER ?? "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  backend: process.env.NEXT_PUBLIC_ARRHA_BACKEND ?? "mock",
  relayerUrl: process.env.NEXT_PUBLIC_RELAYER_URL || null,
});
