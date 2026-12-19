import type { ReactNode } from "react";
import { SiteFrame } from "@/components/site/site-frame";

/** The component sheet keeps the public frame (it is a reference page, not the app). */
export default function DesignSystemLayout({ children }: { children: ReactNode }) {
  return <SiteFrame>{children}</SiteFrame>;
}
