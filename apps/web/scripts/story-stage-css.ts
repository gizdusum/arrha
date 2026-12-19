// Writes src/components/landing/story/story-stage.css from the story model (pnpm gen:story).
import { writeFileSync } from "node:fs";
import { stageCss } from "../src/components/landing/story/story-model.ts";

writeFileSync(
  new URL("../src/components/landing/story/story-stage.css", import.meta.url),
  stageCss(),
);
