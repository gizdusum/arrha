import { z } from "zod";

/**
 * Public, non-secret client config. Values come from NEXT_PUBLIC_* env vars
 * (see apps/web/.env.example); defaults are the public testnet values, so a clean clone runs
 * on Stellar testnet. `NEXT_PUBLIC_ARRHA_BACKEND=mock` is the offline demo.
 * Next.js inlines NEXT_PUBLIC_* only when accessed literally, hence the list.
 */
/** An absolute URL, or a path on this site such as `/api/relay`. */
const urlOrPath = z.union([z.url(), z.string().regex(/^\/[A-Za-z0-9/_-]*$/)]);

const schema = z.object({
  network: z.literal("testnet"),
  rpcUrl: z.url(),
  /** Pinned: Arrha is testnet only, and the passkey kit signs with this value unchecked. */
  networkPassphrase: z.literal("Test SDF Network ; September 2015"),
  smartAccountWasmHash: z.string().regex(/^[0-9a-f]{64}$/),
  webauthnVerifier: z.string().regex(/^C[A-Z2-7]{55}$/),
  backend: z.enum(["mock", "smart-account"]),
  /** Arrha policy contract (hold + guard roles). Unset until contracts/arrha-policy is deployed. */
  policyId: z
    .string()
    .regex(/^C[A-Z2-7]{55}$/)
    .nullable(),
  /**
   * Arrha wallet factory: wallets are deployed through it, and the merchant side trusts only
   * wallets it vouches for. Always this app's own setting, never a value from a shared link.
   */
  factoryId: z.string().regex(/^C[A-Z2-7]{55}$/),
  /** USDC Stellar Asset Contract on testnet. Unset: the mock uses a placeholder token id. */
  usdcToken: z
    .string()
    .regex(/^C[A-Z2-7]{55}$/)
    .nullable(),
  /**
   * Relayer (fee sponsor) that pays for smart-account deployment and calls.
   * smart-account-kit 0.11.1 refuses to deploy a wallet without one (or a
   * private deployer key, which must never reach the browser). Unset until
   * the Arrha fee sponsor exists.
   */
  relayerUrl: urlOrPath.nullable(),
  /** Test-USDC faucet for wallets the relay deployed. Defaults to `/api/faucet` with the relay. */
  faucetUrl: urlOrPath.nullable(),
  /**
   * WebAuthn relying party id. Unset: the page's host name (localhost in dev). Set it to the
   * public host name when testing on a phone through a tunnel; the page origin must be on it.
   */
  webauthnRpId: z
    .string()
    .regex(/^[a-z0-9.-]+$/)
    .nullable(),
  /** Issuer of the held token's classic asset (Circle testnet USDC); merchants trust it. */
  usdcAsset: z.object({
    code: z.string().min(1).max(12),
    issuer: z.string().regex(/^G[A-Z2-7]{55}$/),
  }),
});

export type ArrhaConfig = z.infer<typeof schema>;

/** An env var set to "" (as in .env.example) means "not configured". */
function unsetIfEmpty(value: string | undefined): string | null {
  return value === undefined || value === "" ? null : value;
}

/** Deployed testnet contracts (README, "Testnet deployments"; docs/testnet.md). */
export const TESTNET_POLICY_ID = "CAZ3BY4SDRJSNDXB6N3RRL2UDPB4RGPHUIIEI3PYFZRGE644IMMKTPCO";
export const TESTNET_USDC_SAC_ID = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

const backend = process.env.NEXT_PUBLIC_ARRHA_BACKEND ?? "smart-account";
/**
 * On testnet, an unset value takes the public default; an empty one still means "not
 * configured". The offline mock gets no defaults, so it keeps its placeholder token.
 */
function chainDefault(value: string | undefined, fallback: string): string | null {
  if (value === undefined) return backend === "mock" ? null : fallback;
  return unsetIfEmpty(value);
}
const relayerUrl = chainDefault(process.env.NEXT_PUBLIC_RELAYER_URL, "/api/relay");

export const config: ArrhaConfig = schema.parse({
  network: process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet",
  rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
  networkPassphrase:
    process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
  smartAccountWasmHash:
    process.env.NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH ??
    "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifier:
    process.env.NEXT_PUBLIC_WEBAUTHN_VERIFIER ??
    "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  backend,
  relayerUrl,
  policyId: chainDefault(process.env.NEXT_PUBLIC_ARRHA_POLICY_ID, TESTNET_POLICY_ID),
  usdcToken: chainDefault(process.env.NEXT_PUBLIC_USDC_SAC_ID, TESTNET_USDC_SAC_ID),
  factoryId:
    unsetIfEmpty(process.env.NEXT_PUBLIC_ARRHA_FACTORY_ID) ??
    "CAAXCL6R3ITX4MZ7DQAWI3PVWENQVUVROGBJ2OSXA2VJWAALHC7LAEA4",
  faucetUrl:
    unsetIfEmpty(process.env.NEXT_PUBLIC_FAUCET_URL) ?? (relayerUrl ? "/api/faucet" : null),
  webauthnRpId: unsetIfEmpty(process.env.NEXT_PUBLIC_WEBAUTHN_RP_ID),
  usdcAsset: {
    code: process.env.NEXT_PUBLIC_USDC_ASSET_CODE ?? "USDC",
    // Circle's testnet USDC issuer; its SAC is CBIELTK6…DAMA.
    issuer:
      process.env.NEXT_PUBLIC_USDC_ASSET_ISSUER ??
      "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  },
});

/** Token id the app uses for holds. MOCK placeholder until USDC_SAC_ID is set. */
export const HOLD_TOKEN = config.usdcToken ?? "mock:USDC";
