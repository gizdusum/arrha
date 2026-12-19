import type { Metadata } from "next";
import Link from "next/link";
import { Developers } from "@/components/landing/sections";
import "../../landing.css";
import { PageHead } from "@/components/site/page-head";
import { PageFlow } from "@/components/site/page-flow";

export const metadata: Metadata = {
  title: "Developers: Arrha",
  description:
    "Integrate Arrha holds: the TypeScript SDK, the contract interface and the fee sponsor rules.",
};

const REPO = "https://github.com/gizdusum/arrha";

const QUICKSTART = `import {
  createRpcReader, verifyHold, buildCapture, buildRelease,
  TESTNET_POLICY_ID, TESTNET_FACTORY_ID, TESTNET_USDC_ID,
} from "@arrha/sdk";

const reader = createRpcReader({
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
});

// 1. Before the stay: is this a real Arrha hold for me, with time left?
const r = await verifyHold(reader, {
  account, ruleId, merchant,
  token: TESTNET_USDC_ID, policy: TESTNET_POLICY_ID, factory: TESTNET_FACTORY_ID,
});
if (!r.ok) throw new Error(r.reason);

// 2. At checkout: capture what was used (7 decimals: 140 USDC).
const capture = buildCapture({ account, token: TESTNET_USDC_ID, to: merchant, amount: 1_400_000_000n, ruleId });

// 3. Free the rest now instead of waiting for the end time.
const release = buildRelease({ policy: TESTNET_POLICY_ID, account, ruleId });`;

const INTERFACE = [
  {
    fn: "release(smart_account, rule_id)",
    who: "The hold's merchant",
    what: "Voids what is left of an active hold. Emits hold_released.",
  },
  {
    fn: "get_hold(smart_account, rule_id)",
    who: "Anyone (read)",
    what: "The stored hold, any status. Self-reported by the account: verify before trusting.",
  },
  {
    fn: "get_holds(smart_account)",
    who: "Anyone (read)",
    what: "Every hold record of a wallet, closed ones included.",
  },
  {
    fn: "held_total(smart_account)",
    who: "Anyone (read)",
    what: "What the guard keeps reserved right now.",
  },
  {
    fn: "guarded_token(smart_account)",
    who: "Anyone (read)",
    what: "The token the wallet's guard protects.",
  },
  {
    fn: "factory.is_arrha_account(account)",
    who: "Anyone (read)",
    what: "True only for wallets the Arrha factory deployed with the guard installed.",
  },
  {
    fn: "factory.deploy(salt, signers)",
    who: "Anyone (the relay sponsors it)",
    what: "Deploys a passkey wallet with the guard as its first, permanent rule.",
  },
] as const;

const EVENTS = [
  ["hold_created", "account, merchant", "rule_id, token, amount, valid_until"],
  ["hold_captured", "account, merchant", "rule_id, amount, captured_total, remaining"],
  ["hold_released", "account, merchant", "rule_id, released"],
  ["guard_installed", "account", "rule_id, token"],
] as const;

export default function DevelopersPage() {
  return (
    <PageFlow>
      <div className="doc">
        <PageHead
          scene="building"
          eyebrow="Developers"
          title="Verify, capture, release."
          beats={[
            {
              word: "Verify.",
              line: "Check the hold before you hand over the key.",
              arri: "inspecting",
            },
            { word: "Capture.", line: "Take what was used, never more.", arri: "building" },
            { word: "Release.", line: "Free the rest at once.", arri: "releasing" },
          ]}
        >
          A small TypeScript SDK for the merchant. Nothing to build for the customer.
        </PageHead>

        <section className="doc-section" aria-labelledby="glance-title">
          <h2 id="glance-title">In three calls</h2>
          <Developers />
        </section>

        <section className="doc-section" aria-labelledby="quick-title">
          <h2 id="quick-title">Quickstart</h2>
          <p>
            The SDK lives in this repository as <code>packages/sdk</code> (<code>@arrha/sdk</code>,
            not yet on npm). It builds calls as base64 XDR; your own key or signer signs them.
          </p>
          <pre className="doc-code">
            <code>{QUICKSTART}</code>
          </pre>
          <p>
            <code>verifyHold</code> runs six on-chain checks: the wallet came from the Arrha factory
            and runs the expected code, the guard is on its main rule, the hold rule names only you
            and only the Arrha policy, the hold is active with time left, and every read is from
            nearly the same ledger.
          </p>
        </section>

        <section className="doc-section" aria-labelledby="iface-title">
          <h2 id="iface-title">Contract interface</h2>
          <p>
            The policy (<code>arrha-policy</code>) is attached to each wallet as a rule; captures go
            through the wallet&apos;s hold rule as a token transfer signed by the merchant, and the
            policy checks the amount and the end time.
          </p>
          <table className="doc-table">
            <thead>
              <tr>
                <th scope="col">Call</th>
                <th scope="col">Who</th>
                <th scope="col">What it does</th>
              </tr>
            </thead>
            <tbody>
              {INTERFACE.map((r) => (
                <tr key={r.fn}>
                  <th scope="row">
                    <code>{r.fn}</code>
                  </th>
                  <td>{r.who}</td>
                  <td>{r.what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="doc-section" aria-labelledby="events-title">
          <h2 id="events-title">Events</h2>
          <p>
            Every topic starts with <code>&quot;arrha&quot;</code> and the event name, so a merchant
            can follow its holds without reading storage. The <Link href="/ledger">ledger</Link>{" "}
            page reads exactly these.
          </p>
          <table className="doc-table">
            <thead>
              <tr>
                <th scope="col">Event</th>
                <th scope="col">Indexed</th>
                <th scope="col">Data</th>
              </tr>
            </thead>
            <tbody>
              {EVENTS.map(([name, topics, data]) => (
                <tr key={name}>
                  <th scope="row">
                    <code>{name}</code>
                  </th>
                  <td>{topics}</td>
                  <td>{data}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="doc-section" aria-labelledby="relay-title">
          <h2 id="relay-title">Relay and fee sponsor</h2>
          <p>
            On testnet, Arrha&apos;s relay pays network fees so a guest needs no XLM. It is
            fail-closed:
          </p>
          <ul>
            <li>
              It signs only expected Arrha calls: a factory wallet deployment, a hold rule of at
              most 31 days, a capture or release through the hold rule, a spend through the wallet.
              Anything else is refused with <code>CONTRACT_UNKNOWN</code>.
            </li>
            <li>
              Each action has a fee ceiling; a call above it is refused with{" "}
              <code>FEE_OVER_CEILING</code>.
            </li>
            <li>
              It is rate limited per wallet, per address and per day (<code>RATE_LIMITED</code>).
            </li>
            <li>It never signs for the payer or the merchant: it only pays the fee.</li>
          </ul>
          <p>
            Source and tests: <a href={`${REPO}/tree/main/packages/sdk`}>packages/sdk</a>,{" "}
            <a href={`${REPO}/tree/main/packages/relay`}>packages/relay</a>,{" "}
            <a href={`${REPO}/tree/main/contracts`}>contracts</a>.
          </p>
        </section>
      </div>
    </PageFlow>
  );
}
