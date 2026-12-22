import type { Metadata } from "next";
import { connection } from "next/server";
import { getT } from "@/lib/i18n/server";
import { StoryDesk } from "./story-desk";
import "../../wallet/wallet.css";
import "./demo.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Arrha: guided demo"), robots: { index: false } };
}

/**
 * The guided demo (beta UX phase 2): one hotel story, step by step, with the real desk and the
 * real wallet. On a phone the roles take turns on one screen; on a wide screen the guest's phone
 * stands beside the desk.
 */
export default async function DemoPage() {
  await connection();
  return <StoryDesk />;
}
