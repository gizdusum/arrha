import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArriPreview } from "./arri-preview";

export const metadata: Metadata = { title: "Arri", robots: { index: false } };

/** Arri in every state and size, and the counter scene. For review and e2e; not served in production. */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ArriPreview />;
}
