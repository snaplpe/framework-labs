// The ground of a place. Its heights come in two maps, a fine one round the house and a coarser one out to a kilometre; beyond that stands a mesh made beforehand that is as fine as the eye
// can tell from here. What it is made of is painted from scanned grounds, each a layer in a stack of pictures, mixed by a map of how much of each there is.
import type * as THREE_NS from 'three';
import { LIT, NOISE, OUT } from './glsl';
import { HAZE, type Air, type Uniforms } from './air';
import { packerOf } from '../../engine/pack';

type T3 = typeof THREE_NS;
export interface HeightInfo { n: number; size: number; lo: number; hi: number }
export interface LandInfo { near: HeightInfo; mid: HeightInfo; far?: { size: number; verts: number; tris: number; lo: number; hi: number }; shade?: HeightInfo; layers: string[]; scale?: number[]; gain?: number[][]; relief?: number[] }
type GroundInfo = Record<string, { size: number; rough: number; mean: number[] }>;

const gunzip = async (r: Response) => new Uint8Array(await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
export async function grab(url: string): Promise<Uint8Array> { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return url.endsWith('.gz') ? gunzip(r) : new Uint8Array(await r.arrayBuffer()); }
export async function heights(url: string, i: HeightInfo): Promise<Float32Array> {
  const b = await grab(url), n = i.n, N = n * n, o = new Float32Array(N), k = (i.hi - i.lo) / 65535; let first = 0;
  for (let y = 0, q = 0; y < n; y++) { let v = 0; for (let x = 0; x < n; x++, q++) { const d = b[q] | (b[q + N] << 8); if (x === 0) { first = (first + d) & 0xffff; v = first; } else v = (v + d) & 0xffff; o[q] = i.lo + v * k; } } return o;
}
/** What stands where: for every kind of thing a list of x, z, which way it is turned, how big it is. */
export async function things(url: string, ix: Record<string, [number, number]>): Promise<Record<string, Float32Array>> { const b = await grab(url), f = new Float32Array(b.buffer.slice(0, b.length - (b.length % 4))), o: Record<string, Float32Array> = {}; for (const k of Object.keys(ix)) o[k] = f.subarray(4 * ix[k][0], 4 * (ix[k][0] + ix[k][1])); return o; }
/** A map of the place, seen from above (its first row is the furthest back, as in the maps of heights). */
export async function chart(THREE: T3, url: string): Promise<THREE_NS.Texture> { const t = await new THREE.TextureLoader().loadAsync(url); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; }
/** A stack of pictures for the graphics card, filled as they arrive. */
export function stack(THREE: T3, renderer: THREE_NS.WebGLRenderer, urls: string[], size: number, srgb: boolean): { texture: THREE_NS.Texture; ready: Promise<void>; dispose(): void } {
  const gl = renderer.getContext() as WebGL2RenderingContext, id = gl.createTexture()!, t = new THREE.DataArrayTexture(null as never, size, size, urls.length), levels = Math.floor(Math.log2(size)) + 1, p = renderer.properties.get(t) as { __webglTexture: WebGLTexture; __webglInit: boolean }; p.__webglTexture = id; p.__webglInit = true; let dead = false; const packer = packerOf(renderer);
  const bind = () => renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, id); bind(); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, packer ? packer.format(srgb) : srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, size, size, urls.length); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x) gl.texParameterf(gl.TEXTURE_2D_ARRAY, x.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, renderer.capabilities.getMaxAnisotropy())); renderer.state.unbindTexture();
  const one = async (u: string, k: number) => {
    const b = await createImageBitmap(await (await fetch(u)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' }); if (dead) return b.close();
    renderer.state.activeTexture(gl.TEXTURE0); bind(); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); if (packer) packer.layer(b, size, levels, srgb, id, k); else gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, b); b.close();
  };
  const ready = (async () => { for (let i = 0; i < urls.length; i += 3) await Promise.all(urls.slice(i, i + 3).map((u, k) => one(u, i + k))); if (dead || packer) return; bind(); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); renderer.state.unbindTexture(); })();
  return { texture: t, ready, dispose() { dead = true; gl.deleteTexture(id); } };
}

/** Heights and slopes of the ground, for any shader. */
export const LAND = `
  uniform highp sampler2D tHigh0, tHigh1; uniform sampler2D tLean0, tLean1; uniform vec4 uHigh;       // uHigh: 1 / size of the near map, 1 / size of the far one, their cells
  float highAt(highp sampler2D t, vec2 u) { vec2 n = vec2(textureSize(t, 0)); u = u * n - 0.5; vec2 f = fract(u); ivec2 i = ivec2(floor(u)), m = ivec2(n) - 1; float a = texelFetch(t, clamp(i, ivec2(0), m), 0).r, b = texelFetch(t, clamp(i + ivec2(1, 0), ivec2(0), m), 0).r, c = texelFetch(t, clamp(i + ivec2(0, 1), ivec2(0), m), 0).r, d = texelFetch(t, clamp(i + 1, ivec2(0), m), 0).r; return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
  float nearLand(vec2 p) { vec2 e = abs(p) * uHigh.x * 2.0; return 1.0 - smoothstep(0.90, 0.98, max(e.x, e.y)); }
  float groundY(vec2 p) { float k = nearLand(p); if (k >= 1.0) return highAt(tHigh0, p * uHigh.x + 0.5); float b = highAt(tHigh1, p * uHigh.y + 0.5); return k <= 0.0 ? b : mix(b, highAt(tHigh0, p * uHigh.x + 0.5), k); }
  vec4 leanAt(vec2 p) { float k = nearLand(p); vec4 b = texture(tLean1, p * uHigh.y + 0.5); if (k > 0.0) b = mix(b, texture(tLean0, p * uHigh.x + 0.5), k); return vec4(normalize(b.xyz), b.w); }
`;
const LEAN = `varying vec2 vUv; uniform highp sampler2D tH; uniform float cell; void main() { ivec2 m = textureSize(tH, 0) - 1, i = ivec2(gl_FragCoord.xy); 
  #define H(a, b) texelFetch(tH, clamp(i + ivec2(a, b), ivec2(0), m), 0).r
  float x = (H(1, 0) - H(-1, 0)) * 2.0 + (H(1, 1) - H(-1, 1)) + (H(1, -1) - H(-1, -1)), z = (H(0, 1) - H(0, -1)) * 2.0 + (H(1, 1) - H(1, -1)) + (H(-1, 1) - H(-1, -1)), c = H(0, 0), o = 0.0; for (int k = 0; k < 8; k++) { float a = float(k) * 0.7854 + 0.3; float t = 0.0; for (int j = 1; j <= 3; j++) { vec2 d = vec2(cos(a), sin(a)) * float(j * j * 2); t = max(t, (texelFetch(tH, clamp(i + ivec2(d), ivec2(0), m), 0).r - c) / (length(d) * cell)); } o += 1.0 - t / sqrt(1.0 + t * t); }
  gl_FragColor = vec4(normalize(vec3(-x / (8.0 * cell), 1.0, -z / (8.0 * cell))), o / 8.0); }`;
// how much of the sun gets over the hills to every spot: the way to it is walked over the map of heights
const HILLS = `varying vec2 vUv; uniform highp sampler2D tH; uniform vec3 uKey; uniform vec4 uP; void main() { ivec2 m = textureSize(tH, 0); vec2 n = vec2(m); float c = texelFetch(tH, ivec2(gl_FragCoord.xy), 0).r + uP.z, s = 1.0, l = length(uKey.xz), up = uKey.y / max(l, 1e-4); vec2 d = uKey.xz / max(l, 1e-4); if (l > 0.02) for (float t = 1.5; t < 400.0; t *= 1.075) { vec2 q = gl_FragCoord.xy + d * t; if (q.x < 0.0 || q.y < 0.0 || q.x >= n.x || q.y >= n.y) break; float h = texelFetch(tH, ivec2(q), 0).r, r = t * uP.x; s = min(s, 0.5 + 0.5 * (c + r * up - h) / (r * 0.013 + 0.6)); if (s <= 0.0) break; } s = clamp(s, 0.0, 1.0); gl_FragColor = vec4(vec3(s * s * (3.0 - 2.0 * s)), 1.0); }`;

/** The scanned grounds, mixed. `pick` gives how much there is of each; what stands higher shows first where two of them meet. */
export const LAYERS = (n: number) => `
  uniform highp sampler2DArray tCol, tNrm; uniform vec4 uLay[${n}]; uniform vec3 uGain[${n}];       // uGain: how its colour is changed; uLay: 1 / metres a picture covers, how rough, how deep its relief, how much it is broken up against repeating
  struct Ground { vec3 col; vec3 n; float rough; float h; };
  vec4 colAt(float k, vec2 u, vec2 dx, vec2 dy, float j) { float i = floor(j * 8.0), f = fract(j * 8.0); vec2 a = sin(vec2(3.0, 7.0) * i), b = sin(vec2(3.0, 7.0) * (i + 1.0)); vec4 p = textureGrad(tCol, vec3(u + a, k), dx, dy), q = textureGrad(tCol, vec3(u + b, k), dx, dy); return mix(p, q, smoothstep(0.25, 0.75, f - 0.12 * dot(p.rgb - q.rgb, vec3(1.0)))); }
  vec3 nrmAt(float k, vec2 u, vec2 dx, vec2 dy, float j) { float i = floor(j * 8.0), f = fract(j * 8.0); vec2 a = sin(vec2(3.0, 7.0) * i), b = sin(vec2(3.0, 7.0) * (i + 1.0)); return mix(textureGrad(tNrm, vec3(u + a, k), dx, dy).xyz, textureGrad(tNrm, vec3(u + b, k), dx, dy).xyz, smoothstep(0.25, 0.75, f)); }
  Ground mixGround(vec2 p, float w[${n}], float far) {
    Ground g = Ground(vec3(0.0), vec3(0.0), 0.0, 0.0); vec2 dx = dFdx(p), dy = dFdy(p); float j = vnoise(p * 0.21) * 0.7 + 0.3 * vnoise(p * 0.77), sum = 0.0, top = 0.0; float hs[${n}]; vec3 ns[${n}];
    for (int i = 0; i < ${n}; i++) { hs[i] = -1.0; if (w[i] < 0.012) continue; float s = uLay[i].x; ns[i] = nrmAt(float(i), p * s, dx * s, dy * s, j * uLay[i].w); hs[i] = w[i] + (ns[i].z - 0.5) * 0.7 * min(1.0, w[i] * 4.0); top = max(top, hs[i]); }
    for (int i = 0; i < ${n}; i++) { if (hs[i] < 0.0) continue; float k = max(0.0, hs[i] - top + 0.22) * smoothstep(0.012, 0.06, w[i]); if (k <= 0.0) continue; float s = uLay[i].x; vec3 c = colAt(float(i), p * s, dx * s, dy * s, j * uLay[i].w).rgb; if (far > 0.0) c = mix(c, colAt(float(i), p * s * 0.137, dx * s * 0.137, dy * s * 0.137, j).rgb, 0.45 * far); vec2 q = (ns[i].xy * 2.0 - 1.0) * uLay[i].z; g.col += c * uGain[i] * k; g.n += vec3(q, 1.0) * k; g.rough += uLay[i].y * k; g.h += ns[i].z * k; sum += k; }
    sum = max(sum, 1e-4); g.col /= sum; g.n = normalize(g.n); g.rough /= sum; g.h /= sum; return g;
  }`;

// rings where drops fall into a puddle: one in every cell of a grid, again and again, somewhere else each time
const RINGS = `uniform vec2 uRain; vec2 rings1(vec2 p) { vec2 s = vec2(0.0); for (int k = 0; k < 2; k++) { vec2 q = p * (k == 0 ? 2.2 : 3.4) + float(k) * 7.3, b = floor(q - 0.5); for (int j = 0; j < 4; j++) { vec2 o = b + vec2(float(j & 1), float(j >> 1)); float h = hash12(o * 1.37 + float(k)), a = uTime * 1.3 + h, t = fract(a), n = floor(a); vec2 at = o + 0.2 + 0.6 * vec2(hash12(o + n * 0.71), hash12(o.yx + n * 1.13 + 3.0)), d = q - at; float r = length(d), w = r - t * 0.9; s += d / max(r, 0.02) * sin(w * 34.0) * exp(-w * w * 70.0) * (1.0 - t) * (1.0 - t); } } return s; }`;
const num = (x: number) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
export interface Land {
  height(x: number, z: number): number;                      // the ground, with nothing on it
  uniforms: Uniforms;                                        // for LAND
  mesh: THREE_NS.Mesh; far: THREE_NS.Mesh | null;            // the near ground, for the scene; the far one, for the backdrop
  sunMoved(): void;                                          // the hills throw their shadows afresh
  sunny(): number;                                           // how much of the sun gets over the hills to the house
  ready: Promise<void>; dispose(): void;
}
export interface LandOptions {
  info: LandInfo; dir: string; grounds: string; max: boolean; air: Air;
  uniforms?: Uniforms; defines?: Record<string, string>;
  /** GLSL. `head`: declarations; `lift`: moves the near ground (vec3 p); `paint`: changes the surface once it is mixed (Ground g, vec3 p, vec3 N, float wet, float gloss, float open; sunK, skyK: how much of either light gets there); `finish`: adds to the light that comes off it (vec3 L). */
  head?: string; lift?: string; paint?: string; finish?: string; farHead?: string; farPaint?: string; vary?: string;
  reach: number;                                            // how far the near ground goes; the far one begins there
  soak?: number;                                            // how rain leaves it: 1 puddles and a shine, 0 nothing (snow)
  tint?: boolean; span?: [number, number][];                // rings of the near mesh: how far out, how far apart
}
export async function createLand(THREE: T3, renderer: THREE_NS.WebGLRenderer, o: LandOptions): Promise<Land> {
  const { info, air, dir } = o, G = (await (await fetch(`${o.grounds}/ground.json`)).json()) as GroundInfo, loader = new THREE.TextureLoader();
  const [h0, h1, hs, fb] = await Promise.all([heights(`${dir}/near.bin.gz`, info.near), heights(`${dir}/mid.bin.gz`, info.mid), info.shade ? heights(`${dir}/shade.bin.gz`, info.shade) : null, info.far ? grab(`${dir}/far.bin.gz`) : null]);
  const float = (d: Float32Array, n: number) => { const t = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; };
  const t0 = float(h0, info.near.n), t1 = float(h1, info.mid.n), th = hs ? float(hs, info.shade!.n) : null;
  const stage = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; stage.add(quad); const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const pass = (m: THREE_NS.ShaderMaterial, to: THREE_NS.WebGLRenderTarget) => { const was = renderer.getRenderTarget(); quad.material = m; renderer.setRenderTarget(to); renderer.render(stage, cam); renderer.setRenderTarget(was); };
  const lean = (t: THREE_NS.Texture, i: HeightInfo) => { const rt = new THREE.WebGLRenderTarget(i.n, i.n, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 }), m = new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader: LEAN, uniforms: { tH: { value: t }, cell: { value: i.size / i.n } } }); pass(m, rt); m.dispose(); return rt; };
  const l0 = lean(t0, info.near), l1 = lean(t1, info.mid);
  const pic = (f: string, srgb = false, aniso = 4) => { const t = loader.load(`${dir}/${f}`); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
  const s0 = pic('near_s.webp'), s1 = pic('mid_s.webp'), tint = o.tint === false ? null : pic('tint.webp', false), n = info.layers.length, size = o.max ? 2048 : 1024, url = (k: string) => (l: string) => `${o.grounds}/${o.max ? 'max/' : ''}${l}_${k}.webp`;
  const col = stack(THREE, renderer, info.layers.map(url('c')), size, true), nrm = stack(THREE, renderer, info.layers.map(url('n')), size, false);
  const uniforms: Uniforms = { tHigh0: { value: t0 }, tHigh1: { value: t1 }, tLean0: { value: l0.texture }, tLean1: { value: l1.texture }, uHigh: { value: new THREE.Vector4(1 / info.near.size, 1 / info.mid.size, info.near.size / info.near.n, info.mid.size / info.mid.n) } };
  const at = (h: Float32Array, i: HeightInfo, x: number, z: number) => { const u = Math.max(0, Math.min(i.n - 1.001, (x / i.size + 0.5) * i.n - 0.5)), v = Math.max(0, Math.min(i.n - 1.001, (z / i.size + 0.5) * i.n - 0.5)), a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, q = b * i.n + a; return (h[q] * (1 - f) + h[q + 1] * f) * (1 - g) + (h[q + i.n] * (1 - f) + h[q + i.n + 1] * f) * g; };
  const height = (x: number, z: number) => { if (hs && info.shade && Math.max(Math.abs(x), Math.abs(z)) > info.mid.size / 2 - 6) return at(hs, info.shade, x, z); const e = Math.max(Math.abs(x), Math.abs(z)) / info.near.size * 2, t = Math.max(0, Math.min(1, (e - 0.90) / 0.08)), k = 1 - t * t * (3 - 2 * t); return k >= 1 ? at(h0, info.near, x, z) : k <= 0 ? at(h1, info.mid, x, z) : at(h1, info.mid, x, z) * (1 - k) + at(h0, info.near, x, z) * k; };

  // ---------- the near ground: square rings, each twice as coarse as the one inside it, with a skirt to hide the seams
  const span = o.span ?? (o.max ? [[24, 0.125], [48, 0.25], [96, 0.5], [192, 1], [384, 2], [o.reach + 24, 8]] : [[24, 0.25], [48, 0.5], [96, 1], [192, 2], [o.reach + 24, 16]]) as [number, number][]; const pos: number[] = [], idx: number[] = []; let inner = 0;
  for (const [out, step] of span) {
    const m = Math.round(out / step) * 2, base = pos.length / 3, hole = Math.round((out - inner) / step), mark = new Int32Array((m + 1) * (m + 1)).fill(-1); let c = base; const put = (i: number, j: number) => { const q = j * (m + 1) + i; if (mark[q] < 0) { mark[q] = c++; pos.push(-out + i * step, 0, -out + j * step); } return mark[q]; };
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { if (inner && i >= hole && i < m - hole && j >= hole && j < m - hole) continue; const a = put(i, j), b = put(i + 1, j), d = put(i, j + 1), e = put(i + 1, j + 1); if ((i + j) & 1) idx.push(a, d, b, b, d, e); else idx.push(a, d, e, a, e, b); }
    for (let k = 0; k < 4; k++) { let p = -1, q = -1; for (let i = 0; i <= m; i++) { const [x, y] = k === 0 ? [i, 0] : k === 1 ? [m, i] : k === 2 ? [m - i, m] : [0, m - i], a = mark[y * (m + 1) + x]; pos.push(-out + x * step, -1, -out + y * step); const s = c++; if (i) idx.push(p, q, a, a, q, s); p = a; q = s; } } inner = out;
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const hills = th ? new THREE.WebGLRenderTarget(info.shade!.n, info.shade!.n, { depthBuffer: false }) : null, hillMat = th ? new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader: HILLS, uniforms: { tH: { value: th }, uKey: air.uniforms.uSun, uP: { value: new THREE.Vector4(info.shade!.size / info.shade!.n, 0, 1, 0) } } }) : null, white = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();
  (air.uniforms.uHills ??= { value: white }).value = hills?.texture ?? white; (air.uniforms.uHillsP ??= { value: new THREE.Vector4() }).value = new THREE.Vector4(info.shade ? 1 / info.shade.size : 0, 0, 0, 0);
  const lay = info.layers.map((l, i) => { const g = G[l] ?? { size: 2, rough: 0.9 }; return new THREE.Vector4(1 / (g.size * (info.scale?.[i] ?? 1)), g.rough, info.relief?.[i] ?? 1, 1); }), gain = info.layers.map((_, i) => new THREE.Vector3(...((info.gain?.[i] ?? [1, 1, 1]) as [number, number, number])));
  const mat = new THREE.ShaderMaterial({
    defines: { ...(o.max ? { SOFT: '' } : {}), ...o.defines }, uniforms: { ...air.uniforms, ...uniforms, ...o.uniforms, tCol: { value: col.texture }, tNrm: { value: nrm.texture }, uLay: { value: lay }, uGain: { value: gain }, tMix0: { value: s0 }, tMix1: { value: s1 }, tTint: { value: tint ?? white } } as never,
    vertexShader: `${NOISE} ${LAND} uniform vec3 uEye; uniform float uTime; centroid varying vec3 vP; ${o.vary ?? ''} ${o.head ?? ''} void main() { vec3 p = vec3(position.x, 0.0, position.z); p.y = groundY(p.xz); ${o.lift ?? ''} vP = p; if (position.y < 0.0) p.y -= 0.02 + 0.02 * max(abs(p.x), abs(p.z)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `#include <packing>
      ${NOISE} ${LIT} ${LAND} ${LAYERS(n)} ${RINGS} uniform sampler2D tMix0, tMix1, tTint; centroid varying vec3 vP; ${o.vary ?? ''} ${o.head ?? ''}
      void main() {
        vec3 p = vP; float dist = distance(p, uEye), k = nearLand(p.xz), wet = 0.0, gloss = 0.0, w[${n}]; vec4 m = mix(texture(tMix1, p.xz * uHigh.y + 0.5), texture(tMix0, p.xz * uHigh.x + 0.5), k), ln = leanAt(p.xz); m.w = 1.0 - m.w; vec3 N = ln.xyz, L = vec3(0.0), sunK = vec3(1.0), skyK = vec3(1.0); float open = ln.w, rest = 1.0;
        ${info.layers.map((_, i) => (i ? `w[${i}] = m.${'xyzw'[i - 1]}; rest -= w[${i}];` : '')).join(' ')} w[0] = max(rest, 0.0);
        Ground g = mixGround(p.xz, w, smoothstep(6.0, 60.0, dist)); vec3 tn = texture(tTint, p.xz * uHigh.y + 0.5).rgb * 2.0; g.col *= mix(vec3(dot(tn, vec3(0.3333))), tn, w[0]); vec3 T = normalize(vec3(N.y, -N.x, 0.0)), B = cross(N, T); vec3 soil = g.col;
        N = normalize(T * g.n.x - B * g.n.y + N * g.n.z); open *= 0.62 + 0.38 * smoothstep(0.0, 0.5, g.h);
        ${o.paint ?? ''}
        // (what is sheltered from the sky is lit by what is round it: a hollow in pale sand is hardly darker than the sand, one in black earth is)
        vec3 shy = open / (1.0 - 0.85 * g.col * (1.0 - open));
        if (uRain.x > 0.0) { float flat1 = smoothstep(0.90, 0.995, ln.y), n0 = vnoise(p.xz * 0.23) * 0.65 + vnoise(p.xz * 0.9) * 0.35, pool = smoothstep(0.52, 0.66, n0 + 0.10 * uRain.x + 0.10 * (0.5 - g.h)) * uRain.x * flat1 * ${num(o.soak ?? 1)}, damp1 = uRain.x * ${num(Math.min(1, 0.2 + (o.soak ?? 1)))}; g.col *= mix(1.0, 0.58, damp1); vec2 rg = pool > 0.01 && dist < 30.0 ? rings1(p.xz) * uRain.y * 0.22 : vec2(0.0); N = normalize(mix(N, normalize(vec3(rg.x, 1.0, rg.y)), pool * 0.96)); wet = max(wet, damp1 * 0.55 + pool); gloss = max(gloss, max(damp1 * 0.22, pool)); }
        float nl = max(dot(N, uSun), 0.0), sh = nl > 0.0 ? sunShade(p, ln.xyz) : 0.0; vec3 V = normalize(uEye - p); L += g.col * (uSunCol * sunK * nl * sh + skyIrr(N) * skyK * shy + lampIrr(p, N));
        if (gloss > 0.0) { float r = mix(g.rough, 0.12, wet), a = r * r, F = 0.03 + 0.97 * fres(dot(N, V)); vec3 H = normalize(V + uSun); float nh = max(dot(N, H), 0.0), d = nh * nh * (a * a - 1.0) + 1.0; L = L * (1.0 - F * gloss) + gloss * (F * mirrored(reflect(-V, N), r) * open + uSunCol * nl * sh * min(a * a / (d * d) * 0.08, 30.0)); }
        ${o.finish ?? ''}
        gl_FragColor = vec4(L, 1.0); ${OUT} }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.layers.enable(4);

  // ---------- the far ground
  let far: THREE_NS.Mesh | null = null, fc: THREE_NS.Texture | null = null, fn: THREE_NS.Texture | null = null;
  if (fb && info.far) {
    const f = info.far, V = f.verts, q = new Uint16Array(fb.buffer, 0, V * 3), ix = new Uint32Array(fb.slice(V * 6 + (V * 6 % 4), V * 6 + (V * 6 % 4) + f.tris * 12).buffer), P = new Float32Array(V * 3); for (let i = 0; i < V; i++) { P[3 * i] = (q[3 * i] / 65535 - 0.5) * f.size; P[3 * i + 1] = f.lo + q[3 * i + 1] / 65535 * (f.hi - f.lo); P[3 * i + 2] = (q[3 * i + 2] / 65535 - 0.5) * f.size; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(ix, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); fc = pic(o.max ? 'far_c.webp' : 'far_c_low.webp', true, 8); fn = pic(o.max ? 'far_n.webp' : 'far_n_low.webp', false, 8);
    far = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...air.uniforms, ...o.uniforms, tFarC: { value: fc }, tFarN: { value: fn }, uFar: { value: 1 / f.size }, uCut: { value: o.reach } } as never,
      vertexShader: `centroid varying vec3 vP; void main() { vP = position; vec3 q = position; float d = length(q.xz - cameraPosition.xz); q.y -= d * d / 1.70e7; gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0); }`,
      fragmentShader: `#include <packing>
        ${NOISE} ${LIT} ${HAZE} centroid varying vec3 vP; uniform sampler2D tFarC, tFarN; uniform float uFar, uCut; ${o.farHead ?? ''}
        void main() { vec3 p = vP; if (max(abs(p.x), abs(p.z)) < uCut) discard; vec2 u = p.xz * uFar + 0.5; vec3 c = texture(tFarC, u).rgb, m = texture(tFarN, u).rgb, N = vec3(m.x * 2.0 - 1.0, 0.0, m.y * 2.0 - 1.0), L = vec3(0.0); N.xz *= abs(N.xz); N.y = sqrt(max(0.02, 1.0 - dot(N.xz, N.xz))); float open = m.z, dist = distance(p, uEye); ${o.farPaint ?? ''}
          float nl = max(dot(N, uSun), 0.0); L += c * (uSunCol * nl * hillShade(p) * cloudShade(p) + skyIrr(N) * open); gl_FragColor = vec4(hazed(L, uEye, p), 1.0); ${OUT} }` }));
    far.frustumCulled = false; far.renderOrder = 10; far.layers.enable(4);
  }
  // how much sun the house gets over the hills, worked out here from the same map
  const sunny = () => { if (!hs || !info.shade) return 1; const k = air.key, l = Math.hypot(k.x, k.z); if (l < 0.02) return 1; const i = info.shade, up = k.y / l, c = 3; let s = 1; for (let t = 20; t < i.size / 2; t *= 1.05) { const h = at(hs, i, k.x / l * t, k.z / l * t); s = Math.min(s, 0.5 + 0.5 * (c + t * up - h) / (t * 0.013 + 0.6)); if (s <= 0) return 0; } s = Math.max(0, Math.min(1, s)); return s * s * (3 - 2 * s); };
  const sunMoved = () => { if (hills && hillMat) pass(hillMat, hills); }; sunMoved();
  return { height, uniforms, mesh, far, sunMoved, sunny, ready: Promise.all([col.ready, nrm.ready]).then(() => undefined), dispose() { [t0, t1, th, l0, l1, hills, s0, s1, tint, fc, fn, white].forEach((t) => t?.dispose()); col.dispose(); nrm.dispose(); geo.dispose(); mat.dispose(); hillMat?.dispose(); quad.geometry.dispose(); if (far) { far.geometry.dispose(); (far.material as THREE_NS.Material).dispose(); } } };
}
