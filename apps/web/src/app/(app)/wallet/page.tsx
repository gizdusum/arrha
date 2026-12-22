import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { FxProvider } from "@/components/fx-estimate";
import { getT } from "@/lib/i18n/server";
import { fxQuote } from "@/lib/fx/reflector";
import { demoRecipientAddress } from "./demo-recipient.server";
import { GuestWallet, WalletShell } from "./guest-wallet";
import "./wallet.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Arrha: guest wallet") };
}

export default async function WalletPage() {
  // The local-currency estimate reads the oracle at request time, never at build time. The
  // page does not wait for it: the promise streams to the estimate line (components/fx-estimate).
  await connection();
  return (
    <FxProvider quote={fxQuote()}>
      {/* The head, the mock banner and a card-sized space are in the server HTML (audit A2-30). */}
      <Suspense fallback={<WalletShell />}>
        <GuestWallet demoRecipient={demoRecipientAddress()} />
      </Suspense>
    </FxProvider>
  );
}
