import type { ReactNode } from "react";
import { HeroStage } from "@/components/page-hero/page-hero";
import type { SceneName } from "@/components/page-hero/scenes";

/**
 * The head of a public page: eyebrow, title and one lede, and with `scene`, the page's hero
 * stage beside it (Arri in the page's mode, docs/design-v4-plan.md "Arri on every page").
 */
export function PageHead({
  eyebrow,
  title,
  scene,
  children,
}: {
  eyebrow: string;
  title: string;
  scene?: SceneName;
  children?: ReactNode;
}) {
  const head = (
    <header className="doc-head">
      <p className="land-eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      {children && <p className="doc-lede">{children}</p>}
    </header>
  );
  if (!scene) return head;
  return (
    <div className="page-hero" data-testid="page-hero">
      {head}
      <HeroStage scene={scene} />
    </div>
  );
}
