import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { SettlementConsole } from "./settlement-console";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Arrha: settlement") };
}

export default function SettlementPage() {
  return <SettlementConsole />;
}
