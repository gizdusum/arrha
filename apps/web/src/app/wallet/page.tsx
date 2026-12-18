import type { Metadata } from "next";
import { Suspense } from "react";
import { GuestWallet, WalletShell } from "./guest-wallet";

export const metadata: Metadata = { title: "Arrha: guest wallet" };

export default function WalletPage() {
  return (
    // The head, the mock banner and a card-sized space are in the server HTML (audit A2-30).
    <Suspense fallback={<WalletShell />}>
      <GuestWallet />
    </Suspense>
  );
}
