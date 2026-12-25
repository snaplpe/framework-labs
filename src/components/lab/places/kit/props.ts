// Things that lie and stand about: scans (tools/lab/places/props.py: rocks, stumps, driftwood, wild flowers) and things made for the places (made.py: a boat, a jetty, a lantern), which wear the
// lab's own surfaces. Each comes in a few degrees of fineness; what is far off is drawn coarser, what is too small to be seen is left out. They lean with the ground they lie on.
import type * as THREE_NS from 'three';
import { LIT, NOISE, OUT } from './glsl';
import type { Air, Uniforms } from './air';
import type { Land } from './land';
import { grab } from './land';

type T3 = typeof THREE_NS;
interface PartInfo { skin?: number; verts: number; tris: number; lo: number[]; hi: number[]; uv: number[] }
interface LodInfo extends PartInfo { parts?: PartInfo[] }
interface Skin { map?: string; big?: boolean; tint: number[]; rough: number; metal: number; gloss: number; thru: number; glow?: number[] }
interface PropInfo { name: string; cut: boolean; skins?: Skin[]; variants: { size: number[]; lods: LodInfo[] }[] }
export interface PropOptions {
  lean?: number;                                             // how far they lean with the slope (0..1)
  sink?: number;                                             // how deep they sit in the ground, as a share of their height
  pick?: number[];                                           // which of the variants
  tint?: [number, number, number]; vary?: number;            // their colour, and how much it differs from one to the next
  sway?: number;                                             // plants: how far the wind bends them
  thru?: number;                                             // leaves: how much light shines through
  gloss?: number;                                            // how much they mirror
  fine?: number;                                             // above 1: drawn finely from further off
  head?: string; look?: string; uniforms?: Uniforms;         // GLSL that changes the surface: vec3 c, vec3 N (world), float ao, float rough, float gloss, vec3 vP
  mirror?: boolean; cast?: boolean; tilt?: number;           // tilt: how much they are turned over at random (stones)
  far?: number;                                              // no further than this many metres
  move?: string;                                             // GLSL that moves the thing in its own frame before it is set down (vec3 p, vec3 n): a wheel that turns
  y?: number | ((x: number, z: number, turn: number) => number);                                            // how high it stands, where that is not the ground's business
}
export interface Loose { at: Float32Array; touch(): void }                    // x, y, z, size, and the turn as a quaternion, for each: for things that move about
export interface Props { group: THREE_NS.Group; add(name: string, where: ArrayLike<number>, o?: PropOptions): Promise<Loose>; update(camera: THREE_NS.PerspectiveCamera, force?: boolean): void; dispose(): void }
interface Lot { info: PropInfo; o: PropOptions; at: Float32Array; kind: Uint8Array; rad: Float32Array; meshes: { mesh: THREE_NS.Mesh[]; a: THREE_NS.InstancedBufferAttribute; b: THREE_NS.InstancedBufferAttribute; n: number }[][] }

interface Tex { c: THREE_NS.Texture; n: THREE_NS.Texture; o?: THREE_NS.Texture; skin?: Skin }
export function createProps(THREE: T3, o: { air: Air; land: Land; base: string; max: boolean }): Props {
  const { air, land, max } = o, group = new THREE.Group(), lots: Lot[] = [], trash: { dispose(): void }[] = [], keep = <T extends { dispose(): void }>(x: T) => { trash.push(x); return x; }, loader = new THREE.TextureLoader(), last = new THREE.Vector3(1e9, 0, 0), known = new Map<string, Promise<{ info: PropInfo; geo: THREE_NS.BufferGeometry[][][]; tex: Tex[] }>>(); let dead = false; const pics = new Map<string, Promise<THREE_NS.Texture>>(), dot = (r: number, g: number, b: number) => { const t = keep(new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1)); t.needsUpdate = true; return t; }, white = dot(255, 255, 255), flat = dot(128, 128, 255);
  const fetchOne = (name: string) => { let p = known.get(name); if (!p) { p = (async () => {
    const dir = `${o.base}/props/`, info = (await (await fetch(`${dir}${name}.json`)).json()) as PropInfo, b = (await grab(`${dir}${name}.bin.gz`)).buffer as ArrayBuffer; let at = 0;
    const geo = info.variants.map((v) => v.lods.map((L) => (L.parts ?? [L]).map((l) => { const g = keep(new THREE.BufferGeometry()), ib = new THREE.InterleavedBuffer(new Uint16Array(b.slice(at, at + l.verts * 12)), 6); at += l.verts * 12; g.setAttribute('at', new THREE.InterleavedBufferAttribute(ib, 3, 0, true)); g.setAttribute('at2', new THREE.InterleavedBufferAttribute(ib, 2, 3, true)); g.setAttribute('nor', new THREE.BufferAttribute(new Int8Array(b.slice(at, at + l.verts * 4)), 4, true)); at += l.verts * 4; const ix = new Uint32Array(b.slice(at, at + l.tris * 12)); at += l.tris * 12; g.setIndex(new THREE.BufferAttribute(l.verts < 65536 ? new Uint16Array(ix) : ix, 1)); return g; })));
    const pic = (url: string, srgb: boolean, flip: boolean) => { let q = pics.get(url); if (!q) { q = loader.loadAsync(url).then((t) => { keep(t); t.flipY = flip; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.premultiplyAlpha = false; t.needsUpdate = true; return t; }); pics.set(url, q); } return q; };
    const lab = `${o.base.replace(/\/places$/, '')}/textures/lab/`, tex: Tex[] = await Promise.all((info.skins ?? [undefined]).map(async (k): Promise<Tex> => { if (!k) { const [c, n] = await Promise.all([pic(`${dir}${max ? 'max/' : ''}${name}_c.webp`, true, false), pic(`${dir}${max ? 'max/' : ''}${name}_n.webp`, false, false)]); return { c, n }; } if (!k.map) return { c: white, n: flat, o: white, skin: k }; const [c, n, om] = await Promise.all([...(['color', 'normal', 'orm'] as const).map((q) => pic(`${lab}${max && k.big ? 'max/' : ''}${k.map}_${q}.webp`, q === 'color', true))]); return { c, n, o: om, skin: k }; })); return { info, geo, tex };
  })(); known.set(name, p); } return p; };
  const STAND = `attribute vec4 propA, propB; vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }`;
  function material(info: PropInfo, l: PartInfo, T: Tex, po: PropOptions) {
    const cut = info.cut, k = T.skin, u = { ...air.uniforms, ...po.uniforms, uGlow: { value: new THREE.Vector3(...((k?.glow ?? [0, 0, 0]) as [number, number, number])) }, tC: { value: T.c }, tN: { value: T.n }, tO: { value: T.o ?? null }, uSkin: { value: new THREE.Vector4(k?.rough ?? 1, k?.metal ?? 0, 0, 0) }, uLo: { value: new THREE.Vector3(...(l.lo as [number, number, number])) }, uSpan: { value: new THREE.Vector3(l.hi[0] - l.lo[0], l.hi[1] - l.lo[1], l.hi[2] - l.lo[2]) }, uUv: { value: new THREE.Vector4(l.uv[0], l.uv[1], l.uv[2] - l.uv[0], l.uv[3] - l.uv[1]) }, uTint: { value: new THREE.Color(...((k?.tint ?? [1, 1, 1]).map((x, i) => x * (po.tint?.[i] ?? 1)) as [number, number, number])) }, uHow: { value: new THREE.Vector4(po.vary ?? (k ? 0 : 0.15), po.sway ?? 0, k?.thru ?? po.thru ?? 0, k?.gloss ?? po.gloss ?? 0.5) } };
    const vs = `#include <packing>\n${NOISE} ${LIT} ${STAND} attribute vec3 at; attribute vec2 at2; attribute vec4 nor; uniform vec3 uLo, uSpan; uniform vec4 uUv, uHow; varying vec3 vP, vN; varying vec2 vUv; varying float vOwn; ${po.head ?? ''}
      void main() { vUv = uUv.xy + at2 * uUv.zw; vec3 p = uLo + at * uSpan, l = p, n = nor.xyz; ${po.move ?? ''} p = propA.xyz + turned(propB, p) * propA.w; vOwn = hash12(propA.xz * 7.31); if (uHow.y > 0.0) { vec3 w = windAt(propA.xz); float s = min(length(w.xy), 24.0), h = clamp(l.y * 2.0, 0.0, 1.0); p.xz += w.xy * (0.012 * h * h * uHow.y) * (0.7 + 0.4 * sin(uTime * 2.7 + vOwn * 40.0 + l.x * 3.0)); p += turned(propB, nor.xyz) * sin(uTime * (5.0 + 4.0 * vOwn) + l.x * 23.0 + l.z * 17.0) * 0.0008 * s * uHow.y; } vP = p; vN = turned(propB, n); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`;
    const mat = keep(new THREE.ShaderMaterial({ side: cut || (k?.thru ?? 0) > 0 ? THREE.DoubleSide : THREE.FrontSide, alphaToCoverage: cut, defines: max ? { SOFT: '' } : {}, uniforms: u as never, vertexShader: vs, fragmentShader: `#include <packing>
      ${NOISE} ${LIT} uniform sampler2D tC, tN, tO; uniform vec3 uTint, uGlow; uniform vec4 uHow, uSkin; varying vec3 vP, vN; varying vec2 vUv; varying float vOwn; ${po.head ?? ''}
      void main() { vec4 t = texture2D(tC, vUv), m = texture2D(tN, vUv); float ao = 1.0, a = 1.0; ${cut ? 'a = clamp((t.a * (1.0 + 0.25 * max(0.0, 0.5 * log2(max(dot(dFdx(vUv), dFdx(vUv)), dot(dFdy(vUv), dFdy(vUv))) * 1048576.0))) - 0.45) / max(fwidth(t.a), 1e-3) + 0.5, 0.0, 1.0); if (a < 0.05) discard;' : k ? 'vec3 om = texture2D(tO, vUv).rgb; ao = om.r; m.z = clamp(om.g * uSkin.x, 0.04, 1.0);' : 'ao = t.a;'}
        vec3 V = normalize(uEye - vP), G = normalize(vN), px = dFdx(vP), py = dFdy(vP); vec2 ux = dFdx(vUv), uy = dFdy(vUv); ${cut || (k?.thru ?? 0) > 0 ? 'if (!gl_FrontFacing) G = -G;' : ''} vec3 e1 = cross(py, G), e2 = cross(G, px), T = e1 * ux.x + e2 * uy.x, B = e1 * ux.y + e2 * uy.y; float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); vec2 b = m.xy * 2.0 - 1.0; vec3 N = normalize((T * b.x ${k ? '+' : '-'} B * b.y) * k + G * sqrt(max(0.05, 1.0 - dot(b, b))));      // (the pictures' second axis runs down)
        float o1 = hash11(vOwn * 91.7) - 0.5, o2 = hash11(vOwn * 37.1 + 3.0) - 0.5, rough = m.z, gloss = uHow.w; vec3 c = t.rgb * uTint * (1.0 + 1.6 * uHow.x * o1) * mix(vec3(1.0), vec3(1.0 + o2, 1.0, 1.0 - 0.8 * o2), 1.2 * uHow.x);
        ${po.look ?? ''}
        float nl = dot(N, uSun), sh = sunShade(vP, G); vec3 L = c * (1.0 - uSkin.y) * (uSunCol * max(nl, 0.0) * sh + skyIrr(N) * ao + lampIrr(vP, N) * ao); if (uHow.z > 0.0) L += vec3(c.r * 1.3, c.g * 1.4, c.b * 0.6) * uHow.z * (uSunCol * sh * (max(-nl, 0.0) * 0.7 + 0.12) + skyIrr(-N) * 0.35);
        { float r2 = max(rough * rough, 0.02), F = 0.035 + 0.965 * fres(dot(N, V)) * (1.0 - rough * 0.8); vec3 H = normalize(V + uSun); float nh = max(dot(N, H), 0.0), d = nh * nh * (r2 * r2 - 1.0) + 1.0; vec3 F3 = mix(vec3(F), c + (1.0 - c) * F * 0.5, uSkin.y); L += max(gloss, uSkin.y) * F3 * mirrored(reflect(-V, N), rough) * ao + mix(vec3(0.045), c, uSkin.y) * max(gloss, uSkin.y) * uSunCol * max(nl, 0.0) * sh * min(r2 * r2 / (d * d), 130.0); }
        L += uGlow * uLamp; gl_FragColor = vec4(L, a); ${OUT} }` }));
    const dep = keep(new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: u as never, vertexShader: vs, fragmentShader: `#include <packing>\nuniform sampler2D tC; varying vec2 vUv; void main() { ${cut ? 'if (texture2D(tC, vUv).a < 0.42) discard;' : ''} gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }` })); return { mat, dep };
  }
  async function add(name: string, where: ArrayLike<number>, po: PropOptions = {}): Promise<Loose> {
    const none: Loose = { at: new Float32Array(0), touch() {} }, n = where.length / 4; if (!n) return none; const { info, geo, tex } = await fetchOne(name); if (dead) return none; const pick = po.pick ?? info.variants.map((_, i) => i), at = new Float32Array(n * 8), kind = new Uint8Array(n), rad = new Float32Array(n); let sd = 11 + lots.length * 17; const R = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; }, up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), ax = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const x = where[4 * i], z = where[4 * i + 1], s = where[4 * i + 3], k = pick[Math.floor(R() * pick.length)], S = info.variants[k].size, e = Math.max(0.15, Math.max(S[0], S[2]) * s * 0.35), dx = land.height(x + e, z) - land.height(x - e, z), dz = land.height(x, z + e) - land.height(x, z - e); up.set(-dx / (2 * e), 1, -dz / (2 * e)).normalize().lerp(Y, 1 - (po.lean ?? 0.85)).normalize(); q.setFromUnitVectors(Y, up); q2.setFromAxisAngle(Y, where[4 * i + 2]); q.multiply(q2); if (po.tilt) { ax.set(R() - 0.5, 0, R() - 0.5).normalize(); q.multiply(q2.setFromAxisAngle(ax, (R() - 0.5) * 2 * po.tilt)); }
      const y = (land.height(x, z) * 2 + land.height(x + e, z) + land.height(x - e, z) + land.height(x, z + e) + land.height(x, z - e)) / 6; at.set([x, typeof po.y === 'function' ? po.y(x, z, where[4 * i + 2]) : po.y ?? y - (po.sink ?? 0) * S[1] * s, z, s, q.x, q.y, q.z, q.w], 8 * i); kind[i] = k; rad[i] = Math.hypot(S[0], S[1], S[2]) * s * 0.5;
    }
    const meshes = info.variants.map((v, k) => v.lods.map((L, li) => { let m1 = 0; kind.forEach((x) => { if (x === k) m1++; }); m1 = Math.max(1, m1); const a = new THREE.InstancedBufferAttribute(new Float32Array(m1 * 4), 4).setUsage(THREE.DynamicDrawUsage), b = new THREE.InstancedBufferAttribute(new Float32Array(m1 * 4), 4).setUsage(THREE.DynamicDrawUsage), mesh = (L.parts ?? [L]).map((l, pi) => { const g0 = geo[k][li][pi], g = keep(new THREE.InstancedBufferGeometry()); Object.keys(g0.attributes).forEach((q1) => g.setAttribute(q1, g0.attributes[q1])); g.setIndex(g0.index); g.setAttribute('propA', a); g.setAttribute('propB', b); g.instanceCount = 0; const { mat, dep } = material(info, l, tex[l.skin ?? 0], po), m = new THREE.Mesh(g, mat); m.customDepthMaterial = dep; m.castShadow = po.cast !== false; m.frustumCulled = false; m.renderOrder = info.cut ? 2 : 1; m.visible = false; if (po.mirror !== false) m.layers.enable(4); m.layers.enable(1); m.layers.disable(0); group.add(m); return m; }); return { mesh, a, b, n: 0 }; }));
    lots.push({ info, o: po, at, kind, rad, meshes }); last.set(1e9, 0, 0); return { at, touch() { last.set(1e9, 0, 0); } };
  }
  return {
    group, add,
    update(camera, force = false) {
      const e = camera.position; if (!force && last.distanceToSquared(e) < 0.25) return; last.copy(e);
      for (const s of lots) {
        for (const v of s.meshes) for (const l of v) l.n = 0; const fine = (s.o.fine ?? 1) * (max ? 1 : 0.55);
        for (let i = 0; i < s.kind.length; i++) { const q = 8 * i, d = Math.max(0.1, Math.hypot(s.at[q] - e.x, s.at[q + 1] - e.y, s.at[q + 2] - e.z) - s.rad[i] * 0.5), big = s.rad[i] / d; if (big < 0.0011 || (s.o.far && d > s.o.far)) continue; const L = s.meshes[s.kind[i]], k = big * fine > 0.11 ? 0 : big * fine > 0.026 ? 1 : 2, l = L[Math.min(k, L.length - 1)], p = 4 * l.n++; (l.a.array as Float32Array).set(s.at.subarray(q, q + 4), p); (l.b.array as Float32Array).set(s.at.subarray(q + 4, q + 8), p); }
        for (const v of s.meshes) for (const l of v) { for (const m of l.mesh) { (m.geometry as THREE_NS.InstancedBufferGeometry).instanceCount = l.n; m.visible = l.n > 0; } if (l.n) l.a.needsUpdate = l.b.needsUpdate = true; }
      }
    },
    dispose() { dead = true; trash.forEach((t) => t.dispose()); },
  };
}
