# Glass Arri

The landing's entrance (`src/components/hero/arri-entrance.tsx`) shows a large glass Arri. The
glass is a pre-rendered image, so the page runs no WebGL for it. This folder makes that image,
reproducibly, from Arri's own drawing.

1. `extract.ts` saves Arri's drawing in the landing's opening pose as `arri-idle.svg`. It reads
   the story's first still from a running dev server:

   ```bash
   node --experimental-strip-types --no-warnings scripts/glass-arri/extract.ts http://localhost:3100/
   ```

2. `render.ts` opens `render.html` in headless Chromium (SwiftShader WebGL) and renders it with
   three.js (`render.mjs`): the star alone (owner, 20 Dec: no mittens, boots or bracelet). Its
   body, arms and legs are extruded from the SVG paths as one clear glass with faceted bevels
   (MeshPhysicalMaterial transmission, dispersion, clearcoat); each arm's straight cut, where the
   mitten sat, becomes a rounded star point (`pointed()`); the face is a decal. Behind the glass is
   the site's own night (sky band, stars, shore lights, `public/sea/night-wide.jpg`) with Arri's
   warm light at its heart. A second pass gives a clean alpha mask; both are rendered at 2x and scaled down.

   ```bash
   node --experimental-strip-types --no-warnings scripts/glass-arri/render.ts [preview-folder]
   ```

   It writes `public/hero/arri-glass-night-1400.webp` and `-720.webp`. With a preview folder it
   also writes PNGs there for a look.

One night glass serves both themes: Arri is the night's star, and a dawn glass read as a pale
ghost (`render.mjs` keeps the dawn backdrop for a later try).
