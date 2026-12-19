import type { ReactNode } from "react";
import { HeroStage } from "@/components/page-hero/page-hero";
import { SCENE_COPY } from "@/components/page-hero/scene-copy";
import type { SceneName } from "@/components/page-hero/scenes";

/**
 * The head of a public page: eyebrow, title and one lede. With `scene`, it becomes the page's
 * hero in the scroll grammar of the landing at a smaller scale (docs/design-v4-plan.md, "Scroll
 * system v2"): a short pinned scrub in which one kinetic word is acted on by Arri's mode, a
 * glass-on-night card, and dawn light growing as the reader goes on. Without scripts, under
 * reduced motion or with motion paused, it is a still hero in the page's flow.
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
  const copy = SCENE_COPY[scene];
  return (
    <div className="hero-track" data-testid="hero-track" data-scene={scene}>
      <div className="page-hero" data-testid="page-hero">
        <span className="hero-dawn" aria-hidden="true" />
        {head}
        <div className="hero-visual">
          <p
            className={`kword kn-${String(Math.min(copy.word.length, 12))}`}
            aria-hidden="true"
            data-testid="kword"
          >
            {Array.from(copy.word).map((ch, i) => (
              <span key={i} className={`kword-ch kch-${String(Math.min(i, 11))}`}>
                {ch === " " ? " " : ch}
              </span>
            ))}
          </p>
          <HeroStage scene={scene} />
          <div className="hero-glass" aria-hidden="true">
            <span className="hero-glass-label">{copy.label}</span>
            <span className="hero-glass-line">{copy.card}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
