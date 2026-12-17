import type { Metadata } from "next";
import { Suspense } from "react";
import { GuestWallet } from "./guest-wallet";

export const metadata: Metadata = { title: "Guest wallet — Arrha" };

export default function WalletPage() {
  return (
    <Suspense>
      <GuestWallet />
    </Suspense>
  );
}
