import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DesignSystem } from "./design-system";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

/** Every component in every state, for review, screenshots and e2e. Not served in production. */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <DesignSystem />;
}
