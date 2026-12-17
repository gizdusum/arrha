import type { Metadata } from "next";
import { MerchantConsole } from "./merchant-console";

export const metadata: Metadata = { title: "Merchant console — Arrha" };

export default function MerchantPage() {
  return <MerchantConsole />;
}
