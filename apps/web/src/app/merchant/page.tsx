import type { Metadata } from "next";
import { connection } from "next/server";
import { FxProvider } from "@/components/fx-estimate";
import { fxQuote } from "@/lib/fx/reflector";
import { MerchantConsole } from "./merchant-console";

export const metadata: Metadata = { title: "Arrha: merchant console" };

export default async function MerchantPage() {
  // Read at request time; the page does not wait for it (see app/wallet/page.tsx).
  await connection();
  return (
    <FxProvider quote={fxQuote()}>
      <MerchantConsole />
    </FxProvider>
  );
}
