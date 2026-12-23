/**
 * The night's camera: one WebGL 1 shader that turns each still picture and its depth map into a
 * scene the camera moves through, and opens the next scene inside a ring of gold light (the
 * hold's ring, Arrha's own mark). Dependency free; night.tsx keeps plain images under it, which
 * tell the same story wherever this does not run.
 *
 * - Depth: near points shift more than far ones with the pointer and the scroll, found by a few
 *   fixed-point steps, so a flat render gains real parallax without a 3D scene.
 * - The ring: outside it the scene underneath, inside it the next; its rim bends the picture a
 *   little, as thick glass would, and glows.
 * - Life: the light breathes and a few sparks drift. All of it stops with the site's motion.
 */
import { softwareRenderer } from "@/components/site/sea/sea-gl";

export interface NightFrame {
  a: number;
  b: number;
  /** Dolly of each scene, 0 to 1. */
  da: number;
  db: number;
  /** The ring in device px: centre from the top left, and radius (0: only `a`). */
  ring: readonly [x: number, y: number, r: number];
  /** The section's own opening and closing: outside this circle nothing is drawn. */
  iris: readonly [x: number, y: number, r: number];
  rim: number;
  irisRim: number;
  px: number;
  py: number;
  t: number;
}

export interface NightGl {
  resize(w: number, h: number): void;
  /** Hand over a picture and its depth map. */
  load(i: number, picture: TexImageSource, depth: TexImageSource, ratio: number): void;
  has(i: number): boolean;
  draw(f: NightFrame): void;
  dispose(): void;
}

const VERT = `attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform sampler2D uA; uniform sampler2D uAd; uniform float uAr; uniform float uDa;
uniform sampler2D uB; uniform sampler2D uBd; uniform float uBr; uniform float uDb;
uniform vec3 uRing; uniform vec3 uIris; uniform float uRim; uniform float uIrisRim;
uniform vec2 uP; uniform float uT;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

vec2 cover(vec2 px, float ratio) {
  float w = max(uRes.x, uRes.y * ratio);
  return (px - uRes * 0.5) / vec2(w, w / ratio);
}
vec3 scene(sampler2D pic, sampler2D dep, float ratio, float dolly, vec2 px) {
  vec2 q = cover(px, ratio);
  float zoom = 1.045 + dolly * 0.05;
  vec2 base = q / zoom;
  vec2 uv = base;
  for (int i = 0; i < 4; i++) {
    float d = texture2D(dep, uv + 0.5).r - 0.35;
    vec2 to = base - uP * d * 0.016 - q * d * dolly * 0.07;
    uv = mix(uv, to, 0.75);
  }
  return texture2D(pic, clamp(uv + 0.5, 0.001, 0.999)).rgb;
}
/* Glow at the rim of a circle, and how far it bends the picture there. */
float rimAt(float d, float r, float w) { return exp(-abs(d - r) / w); }

vec3 sparks(vec2 px) {
  float s = min(uRes.x, uRes.y);
  float sum = 0.0;
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    vec2 p = px / s * (5.0 + fk * 4.0) + uP * (0.12 + fk * 0.1);
    p.y += uT * (0.05 + fk * 0.03);
    p.x += sin(uT * 0.2 + p.y * 1.3) * 0.12;
    vec2 c = floor(p);
    float h = hash(c + fk * 17.0);
    vec2 o = vec2(hash(c + 3.1), hash(c + 7.7)) * 0.7 + 0.15;
    float tw = 0.5 + 0.5 * sin(uT * (0.6 + h) + h * 40.0);
    sum += step(0.78, h) * tw * smoothstep(0.045, 0.0, length(fract(p) - o));
  }
  return vec3(1.0, 0.82, 0.38) * sum * 0.55;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float unit = min(uRes.x, uRes.y);
  float di = length(px - uIris.xy);
  if (di > uIris.z + unit * 0.12) { gl_FragColor = vec4(0.0); return; }

  float d = length(px - uRing.xy);
  vec2 n = (px - uRing.xy) / max(d, 1.0);
  float bend = uRim * rimAt(d, uRing.z, unit * 0.035);
  vec2 q = px + n * bend * unit * 0.05;
  float inside = uRing.z > 0.0 ? smoothstep(uRing.z + 1.0, uRing.z - 1.0, d) : 0.0;
  vec3 col = inside > 0.5 ? scene(uB, uBd, uBr, uDb, q) : scene(uA, uAd, uAr, uDa, q);

  float lum = dot(col, vec3(0.3, 0.59, 0.11));
  col *= 1.0 + 0.07 * sin(uT * 0.9) * smoothstep(0.45, 0.95, lum);
  col += sparks(px);

  vec3 gold = vec3(1.0, 0.776, 0.16);
  vec3 pale = vec3(1.0, 0.957, 0.76);
  float r1 = uRim * step(0.001, uRing.z);
  col += gold * r1 * rimAt(d, uRing.z, unit * 0.022) * 0.75 + pale * r1 * rimAt(d, uRing.z, unit * 0.0035);
  col += (hash(px + fract(uT)) - 0.5) * 0.018;

  float cut = smoothstep(uIris.z + 1.0, uIris.z - 1.0, di);
  float glow = uIrisRim * (rimAt(di, uIris.z, unit * 0.022) * 0.75);
  float line = uIrisRim * rimAt(di, uIris.z, unit * 0.0035);
  vec3 rgb = col * cut + gold * glow + pale * line;
  float alpha = clamp(max(cut, glow + line), 0.0, 1.0);
  gl_FragColor = vec4(min(rgb, vec3(1.0)) * 1.0, alpha);
}
`;

interface Tex {
  picture: WebGLTexture;
  depth: WebGLTexture;
  ratio: number;
}

export function createNight(canvas: HTMLCanvasElement, allowSoftware = false): NightGl | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
  });
  if (!gl || (!allowSoftware && softwareRenderer(gl))) return null;
  const high = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  if (!high || high.precision === 0) return null;
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const at = new Map<string, WebGLUniformLocation | null>();
  const u = (n: string) => {
    if (!at.has(n)) at.set(n, gl.getUniformLocation(prog, n));
    return at.get(n) ?? null;
  };
  ["uA", "uAd", "uB", "uBd"].forEach((n, i) => gl.uniform1i(u(n), i));

  const texture = (src: TexImageSource): WebGLTexture => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  };
  const set = new Map<number, Tex>();
  const bind = (unit: number, t: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
  };
  const drop = (t: Tex | undefined) => {
    if (!t) return;
    gl.deleteTexture(t.picture);
    gl.deleteTexture(t.depth);
  };

  return {
    resize(w, h) {
      canvas.width = Math.max(1, Math.round(w));
      canvas.height = Math.max(1, Math.round(h));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u("uRes"), canvas.width, canvas.height);
    },
    load(i, picture, depth, ratio) {
      drop(set.get(i));
      set.set(i, { picture: texture(picture), depth: texture(depth), ratio });
    },
    has: (i) => set.has(i),
    draw(f) {
      const a = set.get(f.a);
      const b = set.get(f.b) ?? a;
      if (!a || !b) return;
      bind(0, a.picture);
      bind(1, a.depth);
      bind(2, b.picture);
      bind(3, b.depth);
      gl.uniform1f(u("uAr"), a.ratio);
      gl.uniform1f(u("uBr"), b.ratio);
      gl.uniform1f(u("uDa"), f.da);
      gl.uniform1f(u("uDb"), f.db);
      gl.uniform3f(u("uRing"), ...f.ring);
      gl.uniform3f(u("uIris"), ...f.iris);
      gl.uniform1f(u("uRim"), f.rim);
      gl.uniform1f(u("uIrisRim"), f.irisRim);
      gl.uniform2f(u("uP"), f.px, f.py);
      gl.uniform1f(u("uT"), f.t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      set.forEach(drop);
      set.clear();
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buf);
    },
  };
}
