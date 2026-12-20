/**
 * The night sea behind the public site (components/site/sea/sea.tsx): one WebGL 1 fragment
 * shader over the water below the horizon. Plain, dependency free and framework free, so the
 * same code draws the live sea in the browser and the still frames (scripts/render-sea-stills.mjs
 * loads this file into a headless browser and saves one frame per theme and shape).
 *
 * The water is a height field seen in perspective: a few long swells and two octaves of value
 * noise, in world coordinates, so ripples are large near the viewer and fine toward the horizon,
 * and fade to a calm sheet before they would alias. Its colour is the water's own gradient, the
 * sky band reflected more toward the horizon (fresnel), a soft sheen where the slopes face the
 * light, and the shore lights' reflections: columns stretched toward the viewer, bent and
 * broken by the ripples, shimmering as the water moves.
 */

export type SeaTheme = "night" | "dawn";

export interface SeaPalette {
  /** Water near the horizon and near the viewer. */
  top: readonly [number, number, number];
  low: readonly [number, number, number];
  /** The sky band's lowest colour, reflected near the horizon. */
  sky: readonly [number, number, number];
  /** The sheen on slopes that face the light. */
  sheen: readonly [number, number, number];
  /** How strongly the shore lights reflect. */
  lights: number;
  /** How visible the ripples are (light and shade on their slopes). */
  ripple: number;
}

const hex = (h: string): readonly [number, number, number] => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
];

/** The backdrop's colours (chrome.css, "backdrop"), as the sea reads them. */
export const SEA_PALETTES: Record<SeaTheme, SeaPalette> = {
  night: {
    top: hex("#0d1a27"),
    low: hex("#04090f"),
    sky: hex("#1b2a3c"),
    sheen: hex("#5f7d99"),
    lights: 1,
    ripple: 1,
  },
  dawn: {
    top: hex("#cddde3"),
    low: hex("#dbe6ea"),
    sky: hex("#ead8c0"),
    sheen: hex("#fff3df"),
    lights: 0.5,
    ripple: 0.75,
  },
};

/**
 * The shore's lights, as chrome.css places them (`.bd-l1` to `.bd-l9`): the share of the width
 * and the colour. Phones show only the odd ones (the even ones are hidden under 700px).
 */
export const SHORE_LIGHTS: readonly { x: number; c: readonly [number, number, number] }[] = [
  { x: 0.05, c: hex("#f2a541") },
  { x: 0.13, c: hex("#ffd696") },
  { x: 0.24, c: hex("#4fb3a9") },
  { x: 0.33, c: hex("#f2a541") },
  { x: 0.46, c: hex("#ffd696") },
  { x: 0.57, c: hex("#4fb3a9") },
  { x: 0.66, c: hex("#f2a541") },
  { x: 0.79, c: hex("#ffd696") },
  { x: 0.91, c: hex("#4fb3a9") },
];

export function lightsFor(narrow: boolean) {
  return narrow ? SHORE_LIGHTS.filter((_, i) => i % 2 === 0) : SHORE_LIGHTS;
}

const MAX_LIGHTS = 9;

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uTop;
uniform vec3 uLow;
uniform vec3 uSky;
uniform vec3 uSheen;
uniform float uLights;
uniform float uRipple;
uniform float uLightX[${String(MAX_LIGHTS)}];
uniform vec3 uLightC[${String(MAX_LIGHTS)}];
uniform int uLightN;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
/* The surface's height at a world point: long swells and finer wind ripples. */
float height(vec2 p, float t, float detail) {
  float h = 0.0;
  h += 0.55 * sin(p.x * 0.55 + p.y * 1.05 + t * 0.55);
  h += 0.35 * sin(-p.x * 0.9 + p.y * 1.6 + t * 0.8);
  h += 0.22 * sin(p.x * 1.7 + p.y * 2.3 - t * 1.1);
  h += detail * 0.55 * noise(p * 1.9 + vec2(t * 0.12, -t * 0.32));
  h += detail * 0.28 * noise(p * 4.3 + vec2(-t * 0.2, -t * 0.55));
  return h;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  /* 0 at the horizon, 1 at the bottom of the screen. */
  float y = clamp(1.0 - uv.y, 0.0, 1.0);
  float aspect = uRes.x / uRes.y;
  /* Perspective: distance grows fast toward the horizon. */
  float dist = 1.0 / (y + 0.06);
  /* A phone's narrow strip keeps the same ripple shapes as a wide screen. */
  float wide = max(aspect, 1.8);
  vec2 world = vec2((uv.x - 0.5) * wide * dist * 1.3, dist * 3.0);
  /* Far water calms (it would only alias); near water carries the fine ripples. */
  float near = smoothstep(0.02, 0.55, y);
  float detail = mix(0.15, 1.0, near);
  float e = 0.05 + 0.25 * (1.0 - near);
  float h0 = height(world, uTime, detail);
  float hx = height(world + vec2(e, 0.0), uTime, detail);
  float hz = height(world + vec2(0.0, e), uTime, detail);
  vec2 slope = vec2(hx - h0, hz - h0) / e;
  float amp = mix(0.25, 1.0, near) * uRipple;

  vec3 water = mix(uTop, uLow, smoothstep(0.0, 1.0, y));
  /* The sky band reflected: strong at the horizon, gone near the viewer, tilted by slopes. */
  float fres = pow(1.0 - y, 5.0) * 0.8
    + clamp(-slope.y * 0.09 * amp, -0.1, 0.28) * (0.35 + 0.65 * (1.0 - y));
  vec3 col = mix(water, uSky, clamp(fres, 0.0, 1.0));
  /* Light and shade on the ripples' slopes, and a sheen where they face the far light. */
  float facing = clamp(-slope.y * 0.18 + slope.x * 0.05, -1.0, 1.0) * amp;
  /* Shade darkens; light lifts toward the sky colour, never past white. */
  float lit = facing * 0.55 * (0.4 + 0.6 * near);
  col = lit < 0.0 ? col * (1.0 + lit) : mix(col, max(col, uSky), clamp(lit * 1.6, 0.0, 1.0));
  float glow = exp(-pow((uv.x - 0.5) * 1.6, 2.0)) * pow(1.0 - y, 2.0);
  col += uSheen * pow(max(facing, 0.0), 1.5) * (0.1 + 0.25 * glow);

  /* The shore lights' reflections: a column per light, wider toward the viewer, bent by the
     ripples and broken into shimmering pieces. */
  float bend = clamp(slope.x * (0.004 + 0.03 * y) * amp, -0.006 - 0.012 * y, 0.006 + 0.012 * y);
  for (int i = 0; i < ${String(MAX_LIGHTS)}; i++) {
    if (i >= uLightN) break;
    float w = (0.0018 + 0.016 * y) * max(1.0, 1.3 / aspect);
    float dx = (uv.x - uLightX[i] + bend) / w;
    float core = exp(-dx * dx);
    float pieces = smoothstep(0.35, 0.85,
      0.5 + 0.5 * sin(world.y * 2.6 + h0 * 3.2 - uTime * 1.6 + float(i) * 1.7));
    float fade = exp(-y * 4.2) * (1.0 - smoothstep(0.0, 0.015, -y));
    col += uLightC[i] * core * mix(0.25, 1.0, pieces) * fade * 0.85 * uLights;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export interface Sea {
  /** Size the drawing buffer (device pixels) to the canvas. */
  resize(width: number, height: number): void;
  setTheme(theme: SeaTheme): void;
  setLights(narrow: boolean): void;
  /** Draw the water at time `t` (seconds). */
  draw(t: number): void;
  dispose(): void;
}

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

/** A GPU-less WebGL (SwiftShader, llvmpipe, Microsoft's basic renderer): far too slow to animate. */
const SOFTWARE_GL = /swiftshader|llvmpipe|softpipe|software|basic render/i;

export function softwareRenderer(gl: WebGLRenderingContext): boolean {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
  return SOFTWARE_GL.test(name);
}

/**
 * The sea on a canvas, or null where WebGL is missing, runs on the CPU (the still frame is far
 * cheaper there) or the shader will not build. `allowSoftware` is for rendering the stills.
 */
export function createSea(
  canvas: HTMLCanvasElement,
  { allowSoftware = false }: { allowSoftware?: boolean } = {},
): Sea | null {
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
    preserveDrawingBuffer: false,
  });
  if (!gl || (!allowSoftware && softwareRenderer(gl))) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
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

  const u = (n: string) => gl.getUniformLocation(prog, n);
  const uRes = u("uRes");
  const uTime = u("uTime");
  const set3 = (n: string, v: readonly number[]) =>
    gl.uniform3f(u(n), v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);

  const sea: Sea = {
    resize(width, height) {
      canvas.width = Math.max(1, Math.round(width));
      canvas.height = Math.max(1, Math.round(height));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
    },
    setTheme(theme) {
      const p = SEA_PALETTES[theme];
      set3("uTop", p.top);
      set3("uLow", p.low);
      set3("uSky", p.sky);
      set3("uSheen", p.sheen);
      gl.uniform1f(u("uLights"), p.lights);
      gl.uniform1f(u("uRipple"), p.ripple);
    },
    setLights(narrow) {
      const list = lightsFor(narrow);
      gl.uniform1fv(
        u("uLightX"),
        new Float32Array(MAX_LIGHTS).map((_, i) => list[i]?.x ?? -1),
      );
      const cs = new Float32Array(MAX_LIGHTS * 3);
      list.forEach((l, i) => cs.set(l.c, i * 3));
      gl.uniform3fv(u("uLightC"), cs);
      gl.uniform1i(u("uLightN"), list.length);
    },
    draw(t) {
      gl.uniform1f(uTime, t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buf);
    },
  };
  sea.setTheme("night");
  sea.setLights(false);
  return sea;
}
