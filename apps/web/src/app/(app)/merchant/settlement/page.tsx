import type { Metadata } from "next";
import { SettlementConsole } from "./settlement-console";

export const metadata: Metadata = { title: "Arrha: settlement" };

export default function SettlementPage() {
  return <SettlementConsole />;
}
