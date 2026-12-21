import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell/app-shell";
import "../app-shell.css";
import "../story.css";

/** Inside the beta: the beta home, the front desk and the guest wallet share one shell. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
