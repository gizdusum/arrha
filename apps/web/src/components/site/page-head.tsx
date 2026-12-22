import type { ReactNode } from "react";
import { HeroStage, type ArriPose } from "@/components/page-hero/page-hero";
import { SCENE_COPY } from "@/components/page-hero/scene-copy";
import type { SceneName } from "@/components/page-hero/scenes";
import { getT } from "@/lib/i18n/server";
import { Shared } from "./page-flow";

/**
 * One beat of a page's mini flow: a ghost word behind Arri, one short line, and what Arri does
 * in it (an existing state, a phone screen), so no two beats look the same.
 */
export interface Beat extends ArriPose {
  word: string;
  line: string;
}

const MAX_BEATS = 4;

/**
 * The head of a public page: eyebrow, title and one lede. With `scene`, it becomes the page's
 * mini flow, the landing's scroll story at a smaller scale: the same sky, Arri in the page's
 * mode, and a short pinned scrub through a few beats, each one ghost word behind Arri and one
 * line under it, one beat at a time (page-hero.css, "The mini flow"). The page's title and lede
 * stay; the beats say the rest in a few words. Without scripts, under reduced motion or with
 * motion paused it is a still hero in the page's flow, showing its last beat.
 *
 * Everything that moves is driven by `--p` on the track (written through the CSSOM by the
 * stage): the markup carries no style attribute, so the site's CSP leaves it whole.
 */
export async function PageHead({
  eyebrow,
  title,
  scene,
  beats,
  children,
}: {
  eyebrow: string;
  title: string;
  scene?: SceneName;
  /** The mini flow's beats (at most four); without them the scene's one word plays alone. */
  beats?: readonly Beat[];
  children?: ReactNode;
}) {
  const t = await getT();
  const head = (
    <header className="doc-head">
      <p className="land-eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      {children && <p className="doc-lede">{children}</p>}
    </header>
  );
  if (!scene) return head;
  const flow = (beats ?? [{ word: t(SCENE_COPY[scene].word), line: "" }]).slice(0, MAX_BEATS);
  return (
    <div
      className={`hero-track mf mf-n-${String(flow.length)}`}
      data-testid="hero-track"
      data-scene={scene}
    >
      <div className="page-hero" data-testid="page-hero">
        <span className="hero-dawn" aria-hidden="true" />
        {head}
        <MiniFlow scene={scene} beats={flow} />
      </div>
    </div>
  );
}

/**
 * The mini flow's visual: the beats' ghost words behind Arri (one per beat, in the scene's
 * stage), and their lines under it. Its scrub is `--p` on the nearest `.mf` (a page head's
 * track); alone (the 404) it is still and shows its last beat.
 */
export function MiniFlow({ scene, beats }: { scene: SceneName; beats: readonly Beat[] }) {
  const flow = beats.slice(0, MAX_BEATS);
  return (
    <div className="hero-visual">
      <Shared name="ghost-word">
        <div className="mf-words" aria-hidden="true" data-testid="kword">
          {flow.map((b, i) => (
            <p
              key={b.word}
              className={`kword mf-word kn-${String(Math.min(b.word.length, 12))}`}
              data-b={i}
            >
              {Array.from(b.word).map((ch, j) => (
                <span key={j} className={`kword-ch kch-${String(Math.min(j, 11))}`}>
                  {ch === " " ? "\u00a0" : ch}
                </span>
              ))}
            </p>
          ))}
        </div>
      </Shared>
      <HeroStage scene={scene} poses={flow} />
      {flow.some((b) => b.line) && (
        <ol className="mf-lines" data-testid="mf-lines">
          {flow.map((b, i) => (
            <li key={b.word} className="mf-line" data-b={i}>
              {b.line}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
