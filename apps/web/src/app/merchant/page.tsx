import type { Metadata } from "next";
import { MerchantConsole } from "./merchant-console";

export const metadata: Metadata = { title: "Arrha: merchant console" };

export default function MerchantPage() {
  return <MerchantConsole />;
}
