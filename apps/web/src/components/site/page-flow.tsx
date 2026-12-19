import { ViewTransition, type ReactNode } from "react";

/**
 * A public page's content, as one view transition (site.css, "Page changes"): on a client
 * navigation the old page fades and settles out while the new one rises in; the sky, the bar
 * and the footer belong to the layout and stay put. Arri and the ghost word carry their own
 * names, so they morph from one page to the next. Without the View Transitions API, under
 * reduced motion or with motion paused, the page simply changes.
 */
export function PageFlow({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      {children}
    </ViewTransition>
  );
}

/**
 * One element that carries across pages: Arri ("arri") and the ghost word ("ghost-word"). The
 * same name on the old and the new page makes the browser morph one into the other. Only one
 * element per page may hold a name, so only the live stage passes `on`.
 */
export function Shared({
  name,
  on = true,
  children,
}: {
  name: "arri" | "ghost-word";
  on?: boolean;
  children: ReactNode;
}) {
  if (!on) return children;
  return (
    <ViewTransition name={name} share="morph" default="none">
      {children}
    </ViewTransition>
  );
}
