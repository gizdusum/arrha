// The glass Arri renderer (README.md beside this file), run in a headless browser by render.ts.
// It builds Arri from its own drawing (arri-idle.svg, the landing's opening pose): the star alone,
// its body, arms and legs as one clear glass with faceted bevels and a warm amber core, each arm
// ending in a rounded point where the mitten sat, and the face as a decal on the front. The glass refracts the site's
// own night (or dawn) backdrop. Two passes give the colour and a clean alpha mask.
import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";

const W = 500;
const H = 470;
/** Room around the drawing for the bevels and the turn. */
const PAD = 1.14;

function texture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

async function loadImage(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

/** A deterministic random, so every render draws the same stars. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const THEMES = {
  night: {
    sky: ["#0b1520", "#132132", "#1b2a3c"],
    sea: "/public/sea/night-wide.jpg",
    star: "rgba(246,239,226,",
    shore: "#0a131c",
    lights: ["#ffd38a", "#9fe3d6", "#ffd38a", "#ffe9b8"],
    exposure: 1.25,
    warm: 7,
    cool: 2.4,
  },
  dawn: {
    sky: ["#f4ead9", "#f0e2cd", "#e8d3b8"],
    sea: "/public/sea/dawn-wide.jpg",
    star: "rgba(155,122,79,",
    shore: "rgba(40,62,74,0.32)",
    lights: ["#f2a541", "#57c6b3", "#f2a541", "#f2a541"],
    exposure: 0.9,
    warm: 5,
    cool: 1.6,
  },
};

/** The backdrop the glass refracts: the site's sky band, its stars, the shore and the sea. */
async function backdrop(theme) {
  const t = THEMES[theme];
  const c = document.createElement("canvas");
  c.width = 2400;
  c.height = 1500;
  const g = c.getContext("2d");
  const hz = c.height * 0.4;
  const sky = g.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, t.sky[0]);
  sky.addColorStop(0.6, t.sky[1]);
  sky.addColorStop(1, t.sky[2]);
  g.fillStyle = sky;
  g.fillRect(0, 0, c.width, hz);
  const rnd = seeded(20261220);
  for (let i = 0; i < 420; i++) {
    const r = 0.8 + Math.pow(rnd(), 3) * 2.6;
    g.fillStyle = `${t.star}${(0.35 + rnd() * 0.6).toFixed(2)})`;
    g.beginPath();
    g.arc(rnd() * c.width, Math.pow(rnd(), 1.2) * (hz - 10), r, 0, Math.PI * 2);
    g.fill();
  }
  const sea = await loadImage(t.sea);
  g.drawImage(sea, 0, hz, c.width, c.width * (sea.height / sea.width) * 1.4);
  g.filter = "blur(3px)";
  g.fillStyle = t.shore;
  g.fillRect(0, hz - 14, c.width, 16);
  g.filter = "none";
  for (let i = 0; i < 14; i++) {
    const x = (i + 0.5) * (c.width / 14) + (rnd() - 0.5) * 80;
    const col = t.lights[i % t.lights.length];
    const glow = g.createRadialGradient(x, hz - 6, 0, x, hz - 6, 26);
    glow.addColorStop(0, col);
    glow.addColorStop(1, "transparent");
    g.fillStyle = glow;
    g.fillRect(x - 30, hz - 36, 60, 60);
    // Its reflection, broken by the water.
    g.globalAlpha = 0.5;
    for (let y = hz + 6; y < hz + 380; y += 7) {
      const w = 3 + Math.sin(y * 0.21 + i) * 2 + (rnd() - 0.5) * 3;
      g.fillStyle = col;
      g.fillRect(x - w / 2 + Math.sin(y * 0.05 + i) * 4, y, w, 3);
    }
    g.globalAlpha = 1;
  }
  return c;
}

/** A small night studio for the reflections: a warm key, a cool rim, a bright strip on top. */
function environment(renderer, theme) {
  const t = THEMES[theme];
  const scene = new THREE.Scene();
  const c = document.createElement("canvas");
  c.width = 16;
  c.height = 256;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, t.sky[1]);
  grad.addColorStop(0.5, t.sky[2]);
  grad.addColorStop(1, theme === "night" ? "#050b12" : "#dce8ec");
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(50, 32, 16),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide }),
    ),
  );
  const panel = (color, intensity, w, h, pos) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensity),
        side: THREE.DoubleSide,
      }),
    );
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  panel("#ffd9a0", t.warm * 3, 14, 9, [-26, 22, 26]);
  panel("#a9d6ff", t.cool * 3, 5, 30, [34, 4, -6]);
  panel("#ffffff", 30, 40, 2.5, [0, 40, 8]);
  panel("#ffffff", 16, 2, 24, [-38, 0, 14]);
  panel("#ffc27a", 6, 30, 4, [0, -30, 20]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  return pmrem.fromScene(scene, 0.015).texture;
}

/** The face alone, drawn from the SVG, for the decal on the front. */
async function faceTexture(svgText, scale) {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const svg = doc.documentElement;
  // Hide every drawn part but the face.
  const keep = (el) => el.closest(".arri-face") !== null;
  svg.querySelectorAll("path, ellipse, circle, rect, line, polyline, polygon").forEach((el) => {
    if (!keep(el) && !el.closest("defs")) el.setAttribute("visibility", "hidden");
  });
  svg.querySelectorAll(".arri-face *").forEach((el) => el.removeAttribute("visibility"));
  svg.setAttribute("width", String(W * scale));
  svg.setAttribute("height", String(H * scale));
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
  const img = await loadImage(URL.createObjectURL(blob));
  const c = document.createElement("canvas");
  c.width = W * scale;
  c.height = H * scale;
  c.getContext("2d").drawImage(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * The glass Arri is the star alone (owner, 20 Dec): no mittens, boots or bracelet. The arms end
 * where the mittens sat, in a straight cut; each gets a rounded star point instead, grown from
 * that cut outward from the body's middle. The legs already end in rounded points.
 */
function starOnly(svgText) {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  doc
    .querySelectorAll(".arri-hand-l, .arri-hand-r, .arri-ring, .arri-prop")
    .forEach((n) => n.remove());
  // The boots: the transformed group inside each leg.
  doc.querySelectorAll(".arri-leg-l > g, .arri-leg-r > g").forEach((n) => n.remove());
  for (const sel of [".arri-arm-l > path", ".arri-arm-r > path"]) {
    const path = doc.querySelector(sel);
    if (path) path.setAttribute("d", pointed(path.getAttribute("d") ?? ""));
  }
  return new XMLSerializer().serializeToString(doc);
}

/** Replaces an arm's cut (the line from the end of its first curve) with a rounded point. */
function pointed(d) {
  const m = /C[-\d.\s]*?(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/.exec(d);
  if (!m) throw new Error(`no cut in ${d}`);
  const [ax, ay, bx, by] = m.slice(1, 5).map(Number);
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  let dx = mx - 250;
  let dy = my - 220;
  const dl = Math.hypot(dx, dy);
  dx /= dl;
  dy /= dl;
  const cut = Math.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / cut;
  const uy = (by - ay) / cut;
  const len = cut * 1.05;
  const w = cut * 0.13;
  const tx = mx + dx * len;
  const ty = my + dy * len;
  const f = (n) => n.toFixed(1);
  // The sides taper toward the axis (k), so the point narrows like the star's own points.
  const k = 0.38;
  const c1x = ax + dx * len * 0.55 + (mx - ax) * k;
  const c1y = ay + dy * len * 0.55 + (my - ay) * k;
  const c2x = bx + dx * len * 0.55 + (mx - bx) * k;
  const c2y = by + dy * len * 0.55 + (my - by) * k;
  const tip =
    `C${f(c1x)} ${f(c1y)} ${f(tx - ux * w)} ${f(ty - uy * w)} ${f(tx)} ${f(ty)}` +
    `C${f(tx + ux * w)} ${f(ty + uy * w)} ${f(c2x)} ${f(c2y)} ${f(bx)} ${f(by)}`;
  const at = m.index + m[0].lastIndexOf("L");
  const end = at + 1 + `${m[3]} ${m[4]}`.length;
  return d.slice(0, at) + tip + d.slice(end);
}

/** The first path inside each group of the class, with its transforms applied. */
function partShapes(svgText) {
  const data = new SVGLoader().parse(svgText);
  const parts = { body: [], limbs: [], mitts: [], boots: [] };
  const firstPathOf = (node) => node.parentNode?.querySelector(":scope > path") === node;
  for (const path of data.paths) {
    const node = path.userData?.node;
    if (!node || node.tagName !== "path") continue;
    const shapes = SVGLoader.createShapes(path);
    if (node.closest(".arri-face, .arri-ring, .arri-prop, .arri-ground")) continue;
    if (
      node.closest(".arri-body") &&
      firstPathOf(node) &&
      node.parentNode.classList.contains("arri-body")
    )
      parts.body.push(...shapes);
    else if (node.closest(".arri-hand-l, .arri-hand-r") && firstPathOf(node))
      parts.mitts.push(...shapes);
    else if (node.closest(".arri-leg-l, .arri-leg-r")) {
      const group = node.parentNode;
      if (group.classList.contains("arri-leg-l") || group.classList.contains("arri-leg-r")) {
        if (firstPathOf(node)) parts.limbs.push(...shapes);
      } else if (firstPathOf(node)) parts.boots.push(...shapes);
    } else if (node.closest(".arri-arm-l, .arri-arm-r") && firstPathOf(node))
      parts.limbs.push(...shapes);
  }
  return parts;
}

function extrude(shapes, o) {
  const geo = new THREE.ExtrudeGeometry(shapes, {
    depth: o.depth,
    bevelEnabled: true,
    bevelThickness: o.bevel,
    bevelSize: o.size,
    bevelOffset: 0,
    bevelSegments: o.segments,
    curveSegments: 40,
  });
  geo.translate(0, 0, o.z - o.depth / 2);
  geo.computeVertexNormals();
  return geo;
}

window.renderArri = async ({ svgText, theme, width: outWidth }) => {
  // Rendered at twice the size and scaled down: smooth edges without multisampled targets.
  const SS = 2;
  const outHeight = Math.round((outWidth * H) / W);
  const width = outWidth * SS;
  const height = outHeight * SS;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = THEMES[theme].exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.environment = environment(renderer, theme);
  scene.background = new THREE.Color("#000");

  const camera = new THREE.PerspectiveCamera(20, W / H, 10, 6000);
  const dist = ((H * PAD) / 2 / Math.tan(THREE.MathUtils.degToRad(10))) * 1.0;
  camera.position.set(0, 0, dist);
  camera.lookAt(0, 0, 0);

  // The backdrop the glass refracts, well behind Arri.
  const sky = await backdrop(theme);
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(2400, 1500),
    new THREE.MeshBasicMaterial({ map: texture(sky), toneMapped: false }),
  );
  back.position.set(0, 60, -520);
  scene.add(back);

  const arri = new THREE.Group();
  // The SVG's y runs down; Arri's middle sits at the frame's centre.
  arri.scale.set(1, -1, 1);
  arri.position.set(-W / 2, H / 2, 0);
  const turn = new THREE.Group();
  turn.add(arri);
  turn.rotation.set(-0.08, 0.3, 0);
  scene.add(turn);

  const glass = new THREE.MeshPhysicalMaterial({
    color: "#fff0d8",
    transmission: 1,
    thickness: 70,
    ior: 1.5,
    roughness: 0.07,
    metalness: 0,
    attenuationColor: new THREE.Color("#f2a541"),
    attenuationDistance: 700,
    specularIntensity: 1,
    specularColor: new THREE.Color("#ffffff"),
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    dispersion: 6,
    envMapIntensity: 3.2,
    iridescence: 0.18,
    iridescenceIOR: 1.3,
    side: THREE.FrontSide,
  });

  // Lights for the speculars on the bevels: a warm key from the upper left, a cool rim.
  const key = new THREE.DirectionalLight("#ffe2b0", 3.2);
  key.position.set(-400, 500, 600);
  scene.add(key);
  const rimLight = new THREE.DirectionalLight("#9fd4ff", 2);
  rimLight.position.set(600, -100, -200);
  scene.add(rimLight);

  const parts = partShapes(starOnly(svgText));
  const meshes = [];
  const add = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat);
    arri.add(m);
    meshes.push(m);
    return m;
  };
  add(extrude(parts.limbs, { depth: 16, bevel: 18, size: 12, segments: 3, z: -14 }), glass);
  add(extrude(parts.body, { depth: 26, bevel: 30, size: 20, segments: 3, z: 0 }), glass);

  // The warm core: just behind the glass, the night itself (the shore's lights, the sea, the
  // stars) with Arri's own light added at its heart, so the glass shows both, refracted. It is
  // opaque (the transmission pass only sees opaque things) and left out of the alpha mask.
  const cc = document.createElement("canvas");
  cc.width = cc.height = 1024;
  const cg = cc.getContext("2d");
  // The part of the backdrop behind Arri: the horizon a third of the way down.
  cg.filter = "blur(5px)";
  cg.drawImage(
    sky,
    sky.width * 0.36,
    sky.height * 0.26,
    sky.width * 0.28,
    sky.width * 0.28,
    0,
    0,
    1024,
    1024,
  );
  cg.filter = "none";
  cg.globalCompositeOperation = "lighter";
  const rg = cg.createRadialGradient(512, 560, 0, 512, 560, 470);
  const glow = theme === "night" ? 1 : 0.7;
  rg.addColorStop(0, `rgba(255,228,175,${String(0.92 * glow)})`);
  rg.addColorStop(0.22, `rgba(255,190,95,${String(0.85 * glow)})`);
  rg.addColorStop(0.5, `rgba(242,150,50,${String(0.55 * glow)})`);
  rg.addColorStop(0.8, `rgba(200,100,30,${String(0.18 * glow)})`);
  rg.addColorStop(1, "rgba(0,0,0,0)");
  cg.fillStyle = rg;
  cg.fillRect(0, 0, 1024, 1024);
  const core = new THREE.Mesh(
    new THREE.PlaneGeometry(620, 620),
    new THREE.MeshBasicMaterial({ map: texture(cc), toneMapped: false }),
  );
  core.scale.set(1, -1, 1);
  core.position.set(250, 225, -60);
  arri.add(core);
  meshes.push(core);

  // The face: a decal on the front of the glass.
  const decal = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshBasicMaterial({
      map: await faceTexture(svgText, 3),
      transparent: true,
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
  );
  decal.scale.set(1, -1, 1);
  decal.position.set(W / 2, H / 2, 46);
  arri.add(decal);

  // Pass 1: the colour, the glass refracting the backdrop.
  renderer.render(scene, camera);
  const beauty = document.createElement("canvas");
  beauty.width = width;
  beauty.height = height;
  beauty.getContext("2d").drawImage(canvas, 0, 0);

  // Pass 2: the silhouette, white on black, for the alpha.
  back.visible = false;
  core.visible = false;
  scene.environment = null;
  const white = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
  for (const m of meshes) m.material = white;
  decal.material = new THREE.MeshBasicMaterial({
    map: decal.material.map,
    transparent: true,
    toneMapped: false,
    color: "#ffffff",
    side: THREE.DoubleSide,
  });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.render(scene, camera);
  const mask = document.createElement("canvas");
  mask.width = width;
  mask.height = height;
  mask.getContext("2d").drawImage(canvas, 0, 0);

  const big = document.createElement("canvas");
  big.width = width;
  big.height = height;
  const b = big.getContext("2d");
  b.drawImage(beauty, 0, 0);
  const px = b.getImageData(0, 0, width, height);
  const mk = mask.getContext("2d").getImageData(0, 0, width, height).data;
  for (let i = 0; i < px.data.length; i += 4) px.data[i + 3] = mk[i];
  b.putImageData(px, 0, 0);
  const out = document.createElement("canvas");
  out.width = outWidth;
  out.height = outHeight;
  const o = out.getContext("2d");
  o.imageSmoothingQuality = "high";
  o.drawImage(big, 0, 0, outWidth, outHeight);
  renderer.dispose();
  return {
    webp: out.toDataURL("image/webp", 0.86),
    png: out.toDataURL("image/png"),
  };
};
window.rendererReady = true;
