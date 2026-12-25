// The fittings and furniture on the page: their models (public/models/lab, made by tools/lab/kit) fetched when they are first needed, the light version at once and the
// detailed one after it, dressed in the finishes of finishes.ts. Everything that shares a map is drawn in one go: the colour, the polish and the wear travel with the points.
//
// What has come apart is drawn from the same buffers, piece by piece; only a piece that is itself broken gets a mesh of its own, cut along its cracks.
import type * as THREE_NS from 'three';
import { ShapeUtils, Vector2 } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { FINISHES, PLAIN, type Finish } from './finishes.ts';
import { LOOKS, PIECES, type KitSpec } from './pieces.ts';
import { stretch, type KitBody } from './kitbody.ts';
import { TEXTURES } from './textures.ts';
import { CRACK } from './fracture.ts';
import { faceNormal, type Solid } from './solid.ts';
import { cross, dot, unit, type Vec3 } from './math.ts';
import { noise } from './shards.ts';
import type { Chunk } from './sim.ts';
import type { Car, Dent } from './cars.ts';
import { coatShader, stuffOf, type CoatKind, type CoatMaker, type Coats, type Stuff } from './coat.ts';

export type Quality = 'low' | 'max';
interface Run { start: number; count: number; m: number; piece: number; fin: string }      // (fin: the finish it came with)
// One model as it came: places from -1 to 1 across its size, and what every point looks like.
interface Model { dims: Vec3; reach: Vec3; nv: number; pos: Int16Array; nor: Int16Array; uv: Float32Array; tint: Uint8Array; surf: Uint8Array; idx: Uint32Array; mats: string[]; runs: Run[]; tris: number }
export interface KitGeo { geo: THREE_NS.BufferGeometry; mats: string[]; runs: Run[]; q: Quality; key: string }

const toSrgb = (c: number, k: number) => ((c >> (16 - 8 * k)) & 255) / 255, linear = (x: number) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
// everything that shares a map and a treatment is drawn in one go; for what is painted that includes what is under the paint
const keyOf = (n: string, f: Finish) => (f.over ? `${f.t}|c:${f.over.k}|${f.over.c.toString(16)}|${f.over.r}|${f.over.m}` : f.k === 'picture' ? `|picture|${n}` : `${f.t ?? ''}|${f.k ?? ''}`);
// boards and bricks come in several shades so that no two are alike: to the brush they are one thing, and the mortar between bricks is painted along with them (but not stained)
const FAMILY: Record<string, string> = { brick2: 'brick', brick3: 'brick', brick_dark: 'brick_face', brick_light: 'brick_face', deck_b: 'deck_a', deck_c: 'deck_a' };
const wearing = (n: string, coats?: Coats): Finish => { const f = FINISHES[n] ?? PLAIN, c = coats && (coats[n] ?? coats[FAMILY[n]] ?? (n === 'mortar' ? [coats.brick, coats.brick_face].find((q) => q && q.k !== 'tint') : undefined)); if (!c) return f; if (f.k === 'glass') return { ...f, c: c.c, r: 0.02 + 0.55 * (1 - c.g), m: 0.08 + 0.8 * c.w }; return { t: f.t ?? 'satin', c: c.c, r: 1 - c.g, m: f.m, w: c.w, over: { k: c.k, c: f.over ? f.over.c : f.c, r: f.over ? f.over.r : f.r, m: f.m ?? 0 } }; };
/** What of a model can be finished: the name of its finish, what it is made of, and how much of the model it is. */
export interface Skin { id: string; stuff: Stuff; share: number }
export const mapOf = (finish: string) => FINISHES[finish]?.t ?? 'satin';
const skinOf = (n: string): Stuff | null => { const f = FINISHES[n]; if (!f || /leaf|lit|picture|flame|mirror|paint/.test(f.k ?? '') || /^(cable|led|ember|eye|screen|soil|water|crust|orange|apple|lemon|milk)/.test(n)) return null; if (f.k === 'glass') return 'glass'; if (f.t && !/satin|powder|moulded/.test(f.t)) return f.t === 'brushed' ? 'metal' : stuffOf(f.t); return f.t === 'powder' || (f.m ?? 0) > 0.4 || /metal|char|steel|iron|chrome/.test(n) ? 'metal' : f.t === 'satin' ? 'wood' : 'plastic'; };
// what a piece shows where it has broken through, by its material in the physics
const CORE: Record<string, Finish> = {
  oak: { t: 'wood_broken', c: 0xd9b88c, r: 1 }, timber: { t: 'wood_broken', c: 0xffffff, r: 1 }, plywood: { t: 'wood_broken', c: 0xe6cfa4, r: 1 }, chipboard: { t: 'wood_broken', c: 0xc7a878, r: 1.1 }, mdf: { c: 0xb08a5e, r: 0.95 }, foam: { t: 'foam_broken', c: 0xefe2b4, r: 1 }, ceramic: { t: 'gypsum_broken', c: 0xfffdf8, r: 0.9 }, brick: { t: 'brick_broken', c: 0xffffff, r: 1 }, clay: { t: 'clay_broken', c: 0xffffff, r: 1 }, precast: { t: 'concrete_broken', c: 0xffffff, r: 1 }, concrete: { t: 'concrete_broken', c: 0xffffff, r: 1 }, granite: { t: 'granite_broken', c: 0xffffff, r: 1 }, gypsum: { t: 'gypsum_broken', c: 0xffffff, r: 1 }, castiron: { t: 'ironcast', c: 0x7b7d80, r: 1, m: 0.7 }, glass: { c: 0x8fc9b8, r: 0.08, m: 0.62, k: 'glass' }, float: { c: 0x7fc0ac, r: 0.06, m: 0.66, k: 'glass' }, acrylic: { c: 0xe8f1f4, r: 0.12, m: 0.5, k: 'glass' }, paper: { t: 'paper', c: 0xffffff, r: 1 }, soil: { t: 'soil', c: 0xffffff, r: 1 }, pvc: { c: 0x3a3c3f, r: 0.6 } };
const RAGGED: Record<string, [number, number]> = { oak: [0.022, 26], timber: [0.026, 24], plywood: [0.012, 34], chipboard: [0.008, 40], mdf: [0.004, 40], foam: [0.012, 20], paper: [0.008, 30] };        // how far a break wanders, m, and how quickly

export function createKitView(THREE: typeof THREE_NS, env: { aniso: number; ready: (name: string) => void; light: (sh: { uniforms: Record<string, unknown>; fragmentShader: string }) => void; coats: CoatMaker }) {
  let quality: Quality = 'max'; const models = new Map<string, Model>(), raws = new Map<string, ArrayBuffer>(), asked = new Set<string>(), geos = new Map<string, KitGeo>(), mats = new Map<string, THREE_NS.Material>(), clock = { value: 0 };

  // ---------- models ----------
  let under = 0; const slips = new Map<string, number>();            // how many are on their way; how often one has failed to come
  async function fetchModel(name: string, q: Quality) {
    const id = `${name}|${q}`; if (asked.has(id)) return; asked.add(id); under++;
    try {
      const [raw] = await Promise.all([fetch(`/models/lab/${q}/${name}.bin`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }), MeshoptDecoder.ready]);
      raws.set(id, raw); models.set(id, unpack(raw)); geos.forEach((g, k) => { if (k.startsWith(`${name}|`) && g.q !== q) geos.delete(k); }); env.ready(name);
    } catch (e) { const n = (slips.get(id) ?? 0) + 1; slips.set(id, n); if (n < 4) setTimeout(() => { if (!models.has(id)) { asked.delete(id); void fetchModel(name, q); } }, 900 * n * n); else console.warn('3D Lab: no model', name, q, e); }      // (the connection dropped it: once more, a little later)
    finally { under--; }
  }
  type Head = { dims: Vec3; reach: Vec3; uv: number; nv: number; nt: number; ranges: [string, number, number, number][]; vb: number; ib: number };
  const headOf = (raw: ArrayBuffer) => JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, new DataView(raw).getUint32(0, true)))) as Head;
  function unpack(raw: ArrayBuffer, coats?: Coats): Model {
    const n = new DataView(raw).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n))) as { dims: Vec3; reach: Vec3; uv: number; nv: number; nt: number; ranges: [string, number, number, number][]; vb: number; ib: number };
    const at = 4 + n, v = new Uint8Array(h.nv * 16), t = new Uint8Array(h.nt * 12); MeshoptDecoder.decodeVertexBuffer(v, h.nv, 16, new Uint8Array(raw, at, h.vb)); MeshoptDecoder.decodeIndexBuffer(t, h.nt * 3, 4, new Uint8Array(raw, at + h.vb + ((4 - (h.vb % 4)) % 4), h.ib));
    return dress(h, v, new Uint32Array(t.buffer), coats);
  }
  // the model as it came, or the same one in other finishes
  function modelOf(name: string, q: Quality, coats?: Coats, ck = ''): Model | undefined {
    const id = `${name}|${q}`; if (!ck) return models.get(id); let m = models.get(`${id}|${ck}`); const raw = raws.get(id); if (!m && raw) models.set(`${id}|${ck}`, (m = unpack(raw, coats))); return m;
  }
  function skins(name: string): Skin[] {
    const raw = raws.get(`${name}|max`) ?? raws.get(`${name}|low`); if (!raw) return []; const sum = new Map<string, number>(); let all = 0; for (const [m, , c] of headOf(raw).ranges) { const n = FAMILY[m] ?? m; sum.set(n, (sum.get(n) ?? 0) + c); all += c; } if (sum.has('brick') || sum.has('brick_face')) sum.delete('mortar');
    return Array.from(sum, ([id, c]) => ({ id, stuff: skinOf(id), share: c / all })).filter((s): s is Skin => !!s.stuff).sort((a, b) => b.share - a.share);
  }
  function dress(h: { dims: Vec3; reach: Vec3; uv: number; nv: number; nt: number; ranges: [string, number, number, number][] }, v: Uint8Array, tri: Uint32Array, coats?: Coats): Model {
    // every point belongs to one finish: the few that two of them share are doubled
    const fin = h.ranges.map(([n]) => wearing(n, coats)), keys = h.ranges.map(([n], i) => keyOf(n, fin[i])), names = Array.from(new Set(keys)).sort((a, b) => Number(/glass/.test(a)) - Number(/glass/.test(b)) || (a < b ? -1 : 1)), order = h.ranges.map((_, i) => i).sort((a, b) => names.indexOf(keys[a]) - names.indexOf(keys[b]) || h.ranges[a][3] - h.ranges[b][3]);
    const look = new Map<string, number>(), lookOf = h.ranges.map(([n]) => { let i = look.get(n); if (i === undefined) look.set(n, (i = look.size)); return i; }), owner = new Int32Array(h.nv).fill(-1), twin = new Map<number, number>(), from: number[] = [], idx = new Uint32Array(tri.length), runs: Run[] = []; let at = 0, nv = h.nv;
    for (const r of order) {
      const [, a, c, piece] = h.ranges[r], l = lookOf[r]; runs.push({ start: at, count: 3 * c, m: names.indexOf(keys[r]), piece, fin: FAMILY[h.ranges[r][0]] ?? (h.ranges[r][0] === 'mortar' && h.ranges.some(([n]) => n === 'brick') ? 'brick' : h.ranges[r][0]) });
      for (let i = 3 * a; i < 3 * (a + c); i++) { let p = tri[i]; if (owner[p] < 0) owner[p] = l; else if (owner[p] !== l) { const k = p * 64 + l; let q = twin.get(k); if (q === undefined) { twin.set(k, (q = nv++)); from.push(p); } p = q; } idx[at++] = p; }
    }
    const dv = new DataView(v.buffer, v.byteOffset), pos = new Int16Array(3 * nv), nor = new Int16Array(4 * nv), uv = new Float32Array(2 * nv), tint = new Uint8Array(4 * nv), surf = new Uint8Array(4 * nv);
    for (let i = 0; i < nv; i++) {
      const s = 16 * (i < h.nv ? i : from[i - h.nv]); for (let k = 0; k < 3; k++) pos[3 * i + k] = dv.getInt16(s + 2 * k, true); tint[4 * i + 3] = v[s + 6]; surf[4 * i + 2] = v[s + 7];
      let x = dv.getInt16(s + 8, true) / 32767, y = dv.getInt16(s + 10, true) / 32767; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const ox = x; x = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(ox)) * (y >= 0 ? 1 : -1); } const l = 32767 / Math.hypot(x, y, z); nor[4 * i] = x * l; nor[4 * i + 1] = y * l; nor[4 * i + 2] = z * l;
      uv[2 * i] = dv.getInt16(s + 12, true) / 32767 * h.uv; uv[2 * i + 1] = dv.getInt16(s + 14, true) / 32767 * h.uv;
    }
    const done = new Uint8Array(nv); order.forEach((r, o) => {
      const f = fin[r], run = runs[o], T = f.t ? TEXTURES[f.t] ?? { w: 1, h: 1 } : { w: 1, h: 1 }, whole = f.k === 'leaf' && f.t, col = [0, 1, 2].map((k) => Math.round(255 * Math.sqrt(linear(toSrgb(f.c, k))))), w = f.k === 'coat' || f.k === 'paint' ? f.cc ?? 1 : f.w ?? 0; let lo = [9e9, 9e9], hi = [-9e9, -9e9];
      if (f.k === 'picture') for (let i = run.start; i < run.start + run.count; i++) { const p = idx[i]; for (let k = 0; k < 2; k++) { lo[k] = Math.min(lo[k], uv[2 * p + k]); hi[k] = Math.max(hi[k], uv[2 * p + k]); } } else { lo = [0, 0]; hi = whole ? [1, 1] : [T.w, T.h]; }
      for (let i = run.start; i < run.start + run.count; i++) { const p = idx[i]; if (done[p]) continue; done[p] = 1; uv[2 * p] = (uv[2 * p] - lo[0]) / (hi[0] - lo[0]); uv[2 * p + 1] = (uv[2 * p + 1] - lo[1]) / (hi[1] - lo[1]); tint[4 * p] = col[0]; tint[4 * p + 1] = col[1]; tint[4 * p + 2] = col[2]; surf[4 * p] = Math.min(255, f.r * 127.5); surf[4 * p + 1] = 255 * (f.m ?? 0); surf[4 * p + 3] = 255 * w; }
    });
    return { dims: h.dims, reach: h.reach, nv, pos, nor, uv, tint, surf, idx, mats: names, runs, tris: h.nt };
  }
  // the best version there is at the moment, at this size; asks for a better one if there should be one
  function geometry(name: string, dims: Vec3, want: Quality = quality, coats?: Coats, ck = ''): KitGeo | null {
    if (!PIECES[name] && !LOOKS[name]) return null; void fetchModel(name, 'low'); if (want === 'max') void fetchModel(name, 'max');
    const q: Quality | null = want === 'max' && models.has(`${name}|max`) ? 'max' : models.has(`${name}|low`) ? 'low' : models.has(`${name}|max`) ? 'max' : null; if (!q) return null;
    const key = `${name}|${q}|${dims.map((d) => d.toFixed(4)).join('|')}|${ck}`; let g = geos.get(key); if (g) return g; const m = modelOf(name, q, coats, ck)!, spec = PIECES[name] ?? (LOOKS[name] as KitSpec), pos = new Float32Array(3 * m.nv); let nor: THREE_NS.BufferAttribute = new THREE.BufferAttribute(m.nor, 4, true);
    const same = dims.every((d, k) => Math.abs(d - m.dims[k]) < 1e-4); if (same) for (let i = 0; i < m.nv; i++) for (let k = 0; k < 3; k++) pos[3 * i + k] = m.pos[3 * i + k] / 32767 * m.reach[k] / 2;
    else {
      const to = [0, 1, 2].map((k) => stretch(spec, k, dims[k])), tab = to.map((f, k) => Float32Array.from({ length: 1025 }, (_, i) => f((i / 512 - 1) * m.reach[k] / 2))), n = new Int16Array(4 * m.nv);
      for (let i = 0; i < m.nv; i++) { const s = [0, 0, 0]; for (let k = 0; k < 3; k++) { const x = (m.pos[3 * i + k] / 32767 + 1) * 512, j = Math.min(1023, Math.max(0, Math.floor(x))), a = tab[k][j], b = tab[k][j + 1]; pos[3 * i + k] = a + (b - a) * (x - j); s[k] = m.nor[4 * i + k] / Math.max(1e-3, (b - a) * 1024 / m.reach[k]); } const l = 32767 / (Math.hypot(s[0], s[1], s[2]) || 1); for (let k = 0; k < 3; k++) n[4 * i + k] = s[k] * l; } nor = new THREE.BufferAttribute(n, 4, true);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', nor); geo.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2)); geo.setAttribute('aTint', new THREE.BufferAttribute(m.tint, 4, true)); geo.setAttribute('aSurf', new THREE.BufferAttribute(m.surf, 4, true)); geo.setIndex(new THREE.BufferAttribute(m.nv < 65536 ? new Uint16Array(m.idx) : m.idx, 1));
    if (spec.car) { const on = new Uint8Array(m.nv); spec.car.wheels.forEach((w, i) => { for (const r of m.runs) if (r.piece === w[5]) for (let k = r.start; k < r.start + r.count; k++) on[m.idx[k]] = i + 1; }); geo.setAttribute('aWheel', new THREE.BufferAttribute(on, 1)); }
    group(geo, m.runs); bound(geo, [0, 0, 0], [0, 1, 2].map((k) => dims[k] * m.reach[k] / m.dims[k]) as Vec3); geos.set(key, (g = { geo, mats: m.mats, runs: m.runs, q, key })); return g;
  }
  const bound = (g: THREE_NS.BufferGeometry, c: Vec3, d: Vec3) => { const lo = new THREE.Vector3(c[0] - d[0] / 2, c[1] - d[1] / 2, c[2] - d[2] / 2), hi = new THREE.Vector3(c[0] + d[0] / 2, c[1] + d[1] / 2, c[2] + d[2] / 2); g.boundingBox = new THREE.Box3(lo, hi); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere()); };
  function group(g: THREE_NS.BufferGeometry, runs: Run[]) { g.clearGroups(); let a = -1, n = 0, m = -1; for (const r of runs) { if (r.m === m && r.start === a + n) { n += r.count; continue; } if (n) g.addGroup(a, n, m); a = r.start; n = r.count; m = r.m; } if (n) g.addGroup(a, n, m); }

  // ---------- finishes ----------
  const loader = new THREE.TextureLoader(), maps = new Map<string, THREE_NS.Texture>();
  // (until a map has come in there is a dab of its average colour in its place)
  const dab = (c: number) => { const e = document.createElement('canvas'); e.width = e.height = 1; const g = e.getContext('2d')!; g.fillStyle = `#${c.toString(16).padStart(6, '0')}`; g.fillRect(0, 0, 1, 1); return e; };
  const map = (name: string, kind: 'color' | 'normal' | 'orm', use: (t: THREE_NS.Texture) => void) => { const url = `/textures/lab/${quality === 'max' && TEXTURES[name]?.max ? 'max/' : ''}${name}_${kind}.webp`; let t = maps.get(url); if (!t) { const made = (t = new THREE.Texture(dab(kind === 'color' ? TEXTURES[name]?.tint ?? 0xcccccc : kind === 'normal' ? 0x8080ff : 0xffd000))); made.needsUpdate = true; under++; loader.load(url, (n) => { under--; made.dispose(); made.image = n.image; made.needsUpdate = true; }, undefined, () => { under--; }); t.wrapS = t.wrapT = TEXTURES[name]?.once ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping; t.anisotropy = env.aniso; if (kind === 'color') t.colorSpace = THREE.SRGBColorSpace; maps.set(url, t); } use(t); };
  const HEAD = 'varying vec4 vTint; varying vec4 vSurf; uniform float uClock, uShine, uGlare;\n', shine = { value: 3.2 }, glare = { value: 1 };       // how brightly lamps shine, and screens: less when the eye has opened to the dark
  const SEEN = `float seen = mix( 0.42, 1.0, pow( clamp( vTint.a, 0.0, 1.0 ), 0.85 ) ); reflectedLight.indirectDiffuse *= seen;
        #if defined( USE_ENVMAP ) && defined( STANDARD )
          float facing = saturate( dot( geometryNormal, geometryViewDir ) ); reflectedLight.indirectSpecular *= computeSpecularOcclusion( facing, seen, material.roughness );
        #endif`;
  function treat(m: THREE_NS.MeshStandardMaterial, k: string, rig: Rig | null = null) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uClock = clock; sh.uniforms.uShine = shine; sh.uniforms.uGlare = glare; sh.vertexShader = 'attribute vec4 aTint; attribute vec4 aSurf; varying vec4 vTint; varying vec4 vSurf;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTint = vec4( aTint.rgb * aTint.rgb, aTint.a ); vSurf = aSurf;');
      let f = HEAD + sh.fragmentShader; const put = (at: string, code: string) => { f = f.replace(`#include <${at}>`, code.replace('@', `#include <${at}>`)); };
      put('map_fragment', `@\n diffuseColor.rgb *= max( vTint.rgb, vec3( 0.0 ) );${k === 'glass' ? ' diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.13, 0.42, 0.34 ), smoothstep( 0.3, 0.9, vSurf.z ) );' : ''}${k === '' ? `
        float grit = 0.5;
        #ifdef USE_ROUGHNESSMAP
          grit = texture2D( roughnessMap, vRoughnessMapUv * 0.31 + 0.17 ).g;
        #endif
        float worn = smoothstep( 0.42, 0.95, vSurf.z + ( grit - 0.5 ) * 1.1 ) * vSurf.w; diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.55 + 0.035, worn );` : ''}`);
      put('roughnessmap_fragment', `float roughnessFactor = vSurf.x * 2.0;
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor *= texture2D( roughnessMap, vRoughnessMapUv ).g;
        #endif
        roughnessFactor = clamp( roughnessFactor, 0.03, 1.0 );`);
      put('metalnessmap_fragment', `float metalnessFactor = ${k === 'glass' || k === 'lit' ? '0.0' : 'vSurf.y'};`);
      if (k === 'coat' || k === 'paint') put('lights_physical_fragment', '@\n material.clearcoat *= vSurf.w;');
      if (k === 'lit') put('emissivemap_fragment', '@\n totalEmissiveRadiance += diffuseColor.rgb * vSurf.y * uShine;'); else if (k === 'picture') put('emissivemap_fragment', '@\n totalEmissiveRadiance *= uGlare;');
      // how much of the sky a place sees: hollows and undersides get less light from all round, and mirror less of it
      put('aomap_fragment', `@\n ${SEEN}
        ${k === 'cloth' ? 'float fuzz = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 2.6 ); reflectedLight.indirectDiffuse *= 1.0 + 1.1 * fuzz; reflectedLight.directDiffuse *= 1.0 + 0.35 * fuzz;' : ''}
        ${k === 'leaf' ? `#if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += directionalLights[ 0 ].color * max( 0.0, - dot( geometryNormal, directionalLights[ 0 ].direction ) ) * diffuseColor.rgb * vec3( 0.42, 0.5, 0.14 ) * RECIPROCAL_PI * clamp( vTint.a, 0.0, 1.0 );
        #endif` : ''}`);
      // glass: a little of its own colour, and on top of that, undimmed, whatever it mirrors
      if (k === 'glass') put('opaque_fragment', 'float rim = smoothstep( 0.3, 0.9, vSurf.z ); float own = mix( clamp( vSurf.y, 0.0, 1.0 ), 0.7, rim ); vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular; outgoingLight = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * own + shine; gl_FragColor = vec4( outgoingLight, clamp( own + ( 1.0 - own ) * max( shine.r, max( shine.g, shine.b ) ) * 0.6, 0.0, 1.0 ) * opacity );');
      sh.fragmentShader = f; env.light(sh as never); if (rig) ride(sh, rig, k);
    }; m.customProgramCacheKey = () => `kit|${k}${rig ? '|car' : ''}`;
  }
  // painted, stained or left out in the rain: the coat of coat.ts, whose colour, gloss and wear travel with the points
  function coat(m: THREE_NS.MeshStandardMaterial, k: CoatKind, t: string, under: number, rm: [number, number]) {
    const as = { coat: k, own: true, joints: /^bricks?/.test(t) }, bare = new THREE.Color(under), size = TEXTURES[t] ?? { w: 1, h: 1 }; m.envMapIntensity = 1.1;
    m.onBeforeCompile = (sh) => {
      env.coats.uniforms(sh as never, as, size, bare, null, rm); sh.vertexShader = 'attribute vec4 aTint; attribute vec4 aSurf; varying vec4 vTint; varying vec4 vSurf;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTint = vec4( aTint.rgb * aTint.rgb, aTint.a ); vSurf = aSurf;'); coatShader(sh as never, as);
      sh.fragmentShader = 'varying vec4 vTint; varying vec4 vSurf;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>\n ${SEEN}`); env.light(sh as never);
    }; m.customProgramCacheKey = () => `kit|coat|${k}|${as.joints ? 1 : 0}`;
  }
  function material(key: string, ghost = false, rig: Rig | null = null): THREE_NS.Material {
    const store = rig ? rig.mats : mats, id = `${key}|${quality}|${ghost ? 1 : 0}`, had = store.get(id); if (had) return had; const [t, k, name, ...rest] = key.split('|'), see = { transparent: ghost, opacity: ghost ? 0.5 : 1, shadowSide: THREE.DoubleSide };
    if (k === 'flame') { const m = flame(ghost); store.set(id, m); return m; }
    const m = k === 'coat' || k === 'paint' ? new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.05, ...see }) : new THREE.MeshStandardMaterial(see); m.metalness = 1; m.roughness = 1; m.envMapIntensity = 1.15;
    if (k === 'leaf') { m.side = THREE.DoubleSide; m.shadowSide = THREE.DoubleSide; }
    if (k === 'glass') { m.transparent = true; m.depthWrite = false; m.envMapIntensity = 1.9; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; }
    if (t) { map(t, 'color', (x) => { m.map = x; }); map(t, 'normal', (x) => { m.normalMap = x; }); map(t, 'orm', (x) => { m.roughnessMap = m.aoMap = x; }); m.normalScale.setScalar(t === 'satin' ? 0.6 : 1); if (t === 'leaf') m.aoMap = null; }
    if (k === 'picture') { const x = art(name); if (name === 'picture') m.map = x; else { m.color.set(0x050505); m.emissive.set(0xffffff); m.emissiveMap = x; m.emissiveIntensity = name === 'screen' ? 1.5 : 1.25; } }
    if (k.startsWith('c:')) coat(m, k.slice(2) as CoatKind, t, parseInt(name, 16), [+rest[0], +rest[1]]); else treat(m, k, rig); store.set(id, m); return m;
  }
  // ---------- vehicles ----------
  // A car's own state for the graphics card: how far every point of it has been bent (a small block of numbers it looks itself up in), where its wheels are and what
  // colour it is. Whatever has come off it keeps the state it had then. All of them are drawn with the same programs.
  interface Rig { u: { uDent: { value: THREE_NS.Data3DTexture | null }; uDentLo: { value: THREE_NS.Vector3 }; uDentSize: { value: THREE_NS.Vector3 }; uDentN: { value: THREE_NS.Vector3 }; uBent: { value: number }; uHub: { value: THREE_NS.Vector4[] }; uTurn: { value: THREE_NS.Vector4[] }; uPush: { value: THREE_NS.Vector3[] }; uPaint: { value: THREE_NS.Color } }; ver: number; mats: Map<string, THREE_NS.Material>; depth: THREE_NS.MeshDepthMaterial; users: number }
  const rigs = new Map<Car | Dent, Rig>(), WHEELS = 6;
  const MOVE = `uniform highp sampler3D uDent; uniform vec3 uDentLo; uniform vec3 uDentSize; uniform vec3 uDentN; uniform float uBent; uniform vec4 uHub[ ${WHEELS} ]; uniform vec4 uTurn[ ${WHEELS} ]; uniform vec3 uPush[ ${WHEELS} ]; attribute float aWheel;
    vec4 dentAt( vec3 p ) { vec3 t = clamp( ( p - uDentLo ) / uDentSize, 0.0, 1.0 ); return texture( uDent, ( t * ( uDentN - 1.0 ) + 0.5 ) / uDentN ); }
    float carMove( inout vec3 p, inout vec3 n ) {
      if ( aWheel > 0.5 ) {
        int i = int( aWheel + 0.5 ) - 1; vec4 t = uTurn[ i ]; vec3 q = p - uHub[ i ].xyz; float c = cos( t.x ), s = sin( t.x );
        q.xy = vec2( c * q.x + s * q.y, c * q.y - s * q.x ); n.xy = vec2( c * n.x + s * n.y, c * n.y - s * n.x ); c = cos( t.y ); s = sin( t.y ); q.xz = vec2( c * q.x + s * q.z, c * q.z - s * q.x ); n.xz = vec2( c * n.x + s * n.z, c * n.z - s * n.x );
        p = uHub[ i ].xyz + q + uPush[ i ] + vec3( 0.0, t.z, 0.0 ); return 0.0;
      }
      if ( uBent < 0.5 ) return 0.0; vec4 d = dentAt( p ); vec3 h = 0.45 * uDentSize / ( uDentN - 1.0 );
      vec3 a = vec3( 1.0, 0.0, 0.0 ) + ( dentAt( p + vec3( h.x, 0.0, 0.0 ) ).xyz - dentAt( p - vec3( h.x, 0.0, 0.0 ) ).xyz ) / ( 2.0 * h.x ), b = vec3( 0.0, 1.0, 0.0 ) + ( dentAt( p + vec3( 0.0, h.y, 0.0 ) ).xyz - dentAt( p - vec3( 0.0, h.y, 0.0 ) ).xyz ) / ( 2.0 * h.y ), c = vec3( 0.0, 0.0, 1.0 ) + ( dentAt( p + vec3( 0.0, 0.0, h.z ) ).xyz - dentAt( p - vec3( 0.0, 0.0, h.z ) ).xyz ) / ( 2.0 * h.z );
      vec3 m = cross( b, c ) * n.x + cross( c, a ) * n.y + cross( a, b ) * n.z; if ( dot( a, cross( b, c ) ) < 0.0 ) m = - m; n = normalize( m + n * 1e-4 ); p += d.xyz; return d.a;
    }\n`;
  // Bent sheet metal is a net of sharp little folds; where it is bent hard the paint has cracked off them. Laminated glass is crazed all over and hangs together.
  const FOLDS = `varying vec4 vRest; uniform vec3 uPaint;
    float hashK( vec3 p ) { p = fract( p * 0.3183099 + vec3( 0.71, 0.113, 0.419 ) ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
    float bumpK( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( mix( hashK( i ), hashK( i + vec3( 1, 0, 0 ) ), f.x ), mix( hashK( i + vec3( 0, 1, 0 ) ), hashK( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( hashK( i + vec3( 0, 0, 1 ) ), hashK( i + vec3( 1, 0, 1 ) ), f.x ), mix( hashK( i + vec3( 0, 1, 1 ) ), hashK( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
    vec3 facetK( vec3 x, out float edge ) { vec3 c = floor( x ), id = c; float a = 9.0, b = 9.0; for ( int k = -1; k <= 1; k++ ) for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) { vec3 q = c + vec3( i, j, k ), r = q + vec3( hashK( q ), hashK( q + 31.7 ), hashK( q + 71.3 ) ) - x; float d = dot( r, r ); if ( d < a ) { b = a; a = d; id = q; } else if ( d < b ) b = d; } edge = sqrt( b ) - sqrt( a ); return vec3( hashK( id + 5.1 ), hashK( id + 11.9 ), hashK( id + 23.3 ) ) - 0.5; }
    vec2 crazeK( vec3 x ) { vec3 c = floor( x ); float a = 9.0, b = 9.0; for ( int k = -1; k <= 1; k++ ) for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) { vec3 q = c + vec3( i, j, k ); vec3 r = q + vec3( hashK( q ), hashK( q + 31.7 ), hashK( q + 71.3 ) ) - x; float d = dot( r, r ); if ( d < a ) { b = a; a = d; } else if ( d < b ) b = d; } return sqrt( vec2( a, b ) ); }\n`;
  function ride(sh: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }, rig: Rig, k: string) {
    Object.assign(sh.uniforms, rig.u); const metal = k === 'paint' || k === 'coat' || k === '';
    sh.vertexShader = MOVE + 'varying vec4 vRest;\n' + sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vec3 carP = position; float carHurt = carMove( carP, objectNormal ); vRest = vec4( position, carHurt );').replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed = carP;');
    let f = FOLDS + sh.fragmentShader; const put = (at: string, code: string) => { f = f.replace(`#include <${at}>`, code.replace('@', `#include <${at}>`)); };
    if (k === 'paint') f = f.replace('diffuseColor.rgb *= max( vTint.rgb, vec3( 0.0 ) );', 'diffuseColor.rgb *= uPaint * vTint.rgb; float bareK = smoothstep( 0.30, 0.95, vRest.w * 0.9 + bumpK( vRest.xyz * vec3( 7.0, 38.0, 38.0 ) ) * 0.55 - 0.22 ) * smoothstep( 0.16, 0.42, vRest.w ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.23, 0.235, 0.245 ), bareK );');
    if (metal) put('normal_fragment_maps', `@\n if ( vRest.w > 0.02 ) { float e1, e2; vec3 w = vRest.xyz + 0.05 * ( vec3( bumpK( vRest.xyz * 6.0 ), bumpK( vRest.xyz * 6.0 + 19.0 ), bumpK( vRest.xyz * 6.0 + 43.0 ) ) - 0.5 ); vec3 g = facetK( w * vec3( 7.5, 6.5, 4.2 ), e1 ) * 0.62; g += facetK( w * vec3( 17.0, 15.0, 11.0 ) + 3.7, e2 ) * 0.24; g += ( vec3( bumpK( vRest.xyz * 11.0 ), bumpK( vRest.xyz * 11.0 + 7.0 ), bumpK( vRest.xyz * 11.0 + 29.0 ) ) - 0.5 ) * 0.5; vec3 gv = ( viewMatrix * vec4( g, 0.0 ) ).xyz; float amt = smoothstep( 0.03, 0.55, vRest.w ); normal = normalize( normal + amt * ( gv - normal * dot( gv, normal ) ) ); }`);
    if (k === 'paint') { put('lights_physical_fragment', '@\n material.clearcoat *= 1.0 - bareK; material.roughness = mix( material.roughness, 0.42, bareK );'); }
    if (k === 'glass') f = f.replace('float rim = smoothstep( 0.3, 0.9, vSurf.z );', 'float rim = smoothstep( 0.3, 0.9, vSurf.z ); vec2 ck = vRest.w > 0.04 ? crazeK( vRest.xyz * 17.0 ) : vec2( 0.0, 1.0 ), cf = vRest.w > 0.12 ? crazeK( vRest.xyz * 52.0 ) : vec2( 0.0, 1.0 ); float craze = max( ( 1.0 - smoothstep( 0.0, 0.07, ck.y - ck.x ) ) * smoothstep( 0.04, 0.14, vRest.w ), 0.75 * ( 1.0 - smoothstep( 0.0, 0.10, cf.y - cf.x ) ) * smoothstep( 0.12, 0.4, vRest.w ) );').replace('gl_FragColor = vec4( outgoingLight, clamp( own', 'outgoingLight += craze * 0.55 * ( reflectedLight.indirectDiffuse / max( diffuseColor.rgb, vec3( 0.02 ) ) + reflectedLight.directDiffuse / max( diffuseColor.rgb, vec3( 0.02 ) ) ); own = max( own, craze * 0.8 ); gl_FragColor = vec4( outgoingLight, clamp( own');
    sh.fragmentShader = f;
  }
  function rigOf(key: Car | Dent): Rig {
    let r = rigs.get(key); if (r) return r; const none = () => Array.from({ length: WHEELS }, () => new THREE.Vector4()), b = key.base;
    r = { u: { uDent: { value: null }, uDentLo: { value: new THREE.Vector3(...b.lo) }, uDentSize: { value: new THREE.Vector3(...b.size) }, uDentN: { value: new THREE.Vector3(...b.n) }, uBent: { value: 0 }, uHub: { value: none() }, uTurn: { value: none() }, uPush: { value: Array.from({ length: WHEELS }, () => new THREE.Vector3()) }, uPaint: { value: new THREE.Color(key.paint) } }, ver: -1, mats: new Map(), depth: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), users: 0 };
    const rig = r; r.depth.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, rig.u); sh.vertexShader = MOVE + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vec3 carN = vec3( 0.0, 1.0, 0.0 ); carMove( transformed, carN );'); }; r.depth.customProgramCacheKey = () => 'kit|depth|car'; rigs.set(key, r); turnOut(key, r); return r;
  }
  function turnOut(key: Car | Dent, r: Rig) {
    key.wheels.forEach((w, i) => { if (i >= WHEELS) return; r.u.uHub.value[i].set(w.p[0], w.p[1], w.p[2], w.r); r.u.uTurn.value[i].set(w.spin % (2 * Math.PI), w.turn, w.up, 0); r.u.uPush.value[i].set(w.push[0], w.push[1], w.push[2]); }); r.u.uPaint.value.set(key.paint);
    if (key.ver === r.ver) return; r.ver = key.ver; const { n } = key.base, N = n[0] * n[1] * n[2]; let t = r.u.uDent.value;
    if (!t) { t = new THREE.Data3DTexture(new Uint16Array(4 * N), n[0], n[1], n[2]); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.unpackAlignment = 1; r.u.uDent.value = t; }
    const d = t.image.data as unknown as Uint16Array, half = THREE.DataUtils.toHalfFloat; for (let i = 0; i < N; i++) { for (let k = 0; k < 3; k++) d[4 * i + k] = half(key.u[3 * i + k]); d[4 * i + 3] = half(key.hurt[i]); } t.needsUpdate = true; r.u.uBent.value = key.ver > 0 ? 1 : 0;
  }
  const hire = (key: Car | Dent) => { const r = rigOf(key); r.users++; return r; }, quit = (key: Car | Dent) => { const r = rigs.get(key); if (r && --r.users <= 0) { r.u.uDent.value?.dispose(); r.mats.forEach((m) => m.dispose()); r.depth.dispose(); rigs.delete(key); } };

  const sets = new Map<string, THREE_NS.Material[]>(), materials = (keys: string[], ghost = false) => { const id = `${quality}|${ghost ? 1 : 0}|${keys.join('#')}`; let l = sets.get(id); if (!l) sets.set(id, (l = keys.map((k) => material(k, ghost)))); return l; };
  function flame(ghost: boolean) {
    const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, opacity: ghost ? 0.4 : 1 }); m.defines = { USE_UV: '' };
    m.onBeforeCompile = (sh) => { sh.uniforms.uClock = clock; sh.vertexShader = 'uniform float uClock; varying vec2 vFl; varying float vWh;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFl = uv; vWh = position.x * 31.0; transformed.x += sin( uClock * 9.0 + vWh ) * 0.012 * uv.x * uv.x; transformed.z += cos( uClock * 7.3 + vWh * 1.7 ) * 0.01 * uv.x * uv.x;'); sh.fragmentShader = 'varying vec2 vFl; varying float vWh; uniform float uClock;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'float up = vFl.x, side = 1.0 - abs( vFl.y - 0.5 ) * 2.0; diffuseColor.rgb = mix( vec3( 1.0, 0.72, 0.26 ), vec3( 1.0, 0.2, 0.03 ), up ) * 3.4; diffuseColor.a *= pow( max( 0.0, 1.0 - up ), 0.8 ) * smoothstep( 0.0, 0.55, side ) * smoothstep( 0.0, 0.12, up ) * ( 0.8 + 0.2 * sin( uClock * 13.0 + vWh * 3.0 ) );'); };
    m.customProgramCacheKey = () => 'kit|flame'; return m;
  }
  // The pictures: a lake between mountains on the television, a drawing board on the desk, a print in its frame.
  function art(name: string): THREE_NS.Texture {
    const c = document.createElement('canvas'), wide = name === 'picture' ? 256 : 1024; c.width = wide; c.height = name === 'picture' ? 352 : 560; const g = c.getContext('2d')!, W = c.width, H = c.height;
    if (name === 'desk_screen') {
      g.fillStyle = '#0f1726'; g.fillRect(0, 0, W, H); g.fillStyle = '#182338'; g.fillRect(0, 0, W, 34); g.fillRect(0, 34, 210, H); for (let i = 0; i < 9; i++) { g.fillStyle = i === 2 ? '#2f6fed' : '#26344f'; g.fillRect(16, 60 + i * 44, 178, 28); }
      g.strokeStyle = 'rgba(120,160,230,.18)'; g.lineWidth = 1; for (let x = 230; x < W; x += 26) { g.beginPath(); g.moveTo(x, 34); g.lineTo(x, H); g.stroke(); } for (let y = 50; y < H; y += 26) { g.beginPath(); g.moveTo(210, y); g.lineTo(W, y); g.stroke(); }
      g.strokeStyle = '#cfe0ff'; g.lineWidth = 3; g.strokeRect(360, 260, 440, 190); g.beginPath(); g.moveTo(330, 264); g.lineTo(580, 120); g.lineTo(830, 264); g.stroke(); g.strokeRect(410, 320, 90, 80); g.strokeRect(660, 320, 90, 80); g.strokeRect(545, 330, 70, 120); g.strokeStyle = '#ffb13b'; g.lineWidth = 2; g.beginPath(); g.moveTo(360, 484); g.lineTo(800, 484); g.moveTo(360, 476); g.lineTo(360, 492); g.moveTo(800, 476); g.lineTo(800, 492); g.stroke();
    } else {
      const night = name === 'screen', sky = g.createLinearGradient(0, 0, 0, H * 0.62); for (const [s, q] of (night ? [[0, '#17335f'], [0.45, '#5c6fa5'], [0.75, '#e59b78'], [1, '#ffd9a0']] : [[0, '#e8dcc6'], [1, '#e9c9a0']]) as [number, string][]) sky.addColorStop(s, q); g.fillStyle = sky; g.fillRect(0, 0, W, H);
      const sun = g.createRadialGradient(W * 0.63, H * 0.5, 2, W * 0.63, H * 0.5, W * 0.2); sun.addColorStop(0, 'rgba(255,246,214,1)'); sun.addColorStop(0.12, 'rgba(255,226,160,.8)'); sun.addColorStop(1, 'rgba(255,190,120,0)'); g.fillStyle = sun; g.fillRect(0, 0, W, H);
      const ridge = (y: number, a: number, f: number, seed: number) => { const p: [number, number][] = []; for (let x = 0; x <= W; x += 3) p.push([x, y - a * (0.55 + 0.6 * noise(x / W * f, seed, 0) + 0.3 * noise(x / W * f * 3.1, seed + 4, 0) + 0.12 * noise(x / W * f * 9, seed + 9, 0))]); return p; }, tones = night ? ['#6d6f98', '#474c78', '#2a3158', '#161d3a'] : ['#c79b7b', '#a56f56', '#6f4a45', '#3d2f38'];
      const lake = H * 0.66, all = tones.map((q, i) => ({ q, p: ridge(lake + i * 2, H * (0.3 - i * 0.055), 2.2 + i * 1.3, 3.7 * i + 1) })); for (const flip of [false, true]) { g.save(); if (flip) { g.beginPath(); g.rect(0, lake, W, H); g.clip(); g.globalAlpha = 0.75; g.translate(0, 2 * lake); g.scale(1, -1); g.fillStyle = sky; g.fillRect(0, 0, W, lake); g.fillStyle = sun; g.fillRect(0, 0, W, lake); } for (const { q, p } of all) { g.fillStyle = q; g.beginPath(); g.moveTo(0, lake + 1); for (const [x, y] of p) g.lineTo(x, y); g.lineTo(W, lake + 1); g.fill(); } g.restore(); }
      g.fillStyle = 'rgba(10,20,45,.22)'; g.fillRect(0, lake, W, H); for (let i = 0; i < 260; i++) { const y = lake + (H - lake) * Math.pow((i * 0.618) % 1, 1.4), x = ((i * 0.7548) % 1) * W; g.fillStyle = `rgba(255,232,200,${0.05 + 0.12 * ((i * 0.37) % 1)})`; g.fillRect(x, y, 10 + 70 * (y - lake) / (H - lake), 1.2); }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = env.aniso; return t;
  }

  // ---------- what has come apart ----------
  // The mesh for a group of pieces that still hang together. Its places are those of the whole model: `home` says where its own middle is in that.
  function pieces(o: Chunk, want: Quality = quality): { geo: THREE_NS.BufferGeometry; mats: string[]; own: boolean } | null {
    const w = o.from, K = w.kit as KitBody, base = geometry(w.kind, w.dims as Vec3, want, w.coats, w.ck); if (!base) return null; const whole = new Set<number>(), broken: { piece: number; zone: Solid; key: string }[] = [], seen = new Set<Solid>(), by = new Map<number, Set<number>>();
    for (const c of o.cells) { const z = K.zones[c.piece!], split = K.spec.pieces[z.piece].split, fresh = !K.cells.some((q) => q.zone === c.zone); if (fresh) { if (!seen.has(c.zone)) { seen.add(c.zone); broken.push({ piece: z.piece, zone: c.zone, key: c.mat! }); } } else if (split > 1) { const s = by.get(z.piece) ?? new Set(); s.add(z.part); by.set(z.piece, s); if (!seen.has(c.zone)) { seen.add(c.zone); } } else whole.add(z.piece); }
    by.forEach((s, p) => { if (s.size === K.spec.pieces[p].split) whole.add(p); else for (const c of o.cells) { const z = K.zones[c.piece!]; if (z.piece === p && seen.has(c.zone)) { seen.delete(c.zone); broken.push({ piece: p, zone: c.zone, key: c.mat! }); } } });
    if (!broken.length) { const g = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'uv', 'aTint', 'aSurf', 'aWheel']) if (base.geo.attributes[n]) g.setAttribute(n, base.geo.attributes[n]); g.setIndex(base.geo.index); group(g, base.runs.filter((r) => whole.has(r.piece))); bound(g, o.home, o.dims); return { geo: g, mats: base.mats, own: false }; }
    return { ...cutUp(base, whole, broken), own: true };
  }
  function cutUp(base: KitGeo, whole: Set<number>, broken: { piece: number; zone: Solid; key: string }[]) {
    const A = base.geo.attributes, P = A.position.array, N = A.normal.array, U = A.uv.array, T = A.aTint.array, S = A.aSurf.array, I = base.geo.index!.array, names = [...base.mats], pos: number[] = [], nor: number[] = [], uv: number[] = [], tint: number[] = [], surf: number[] = [], on: number[] = [], idx = new Map<number, number[]>(), list = (m: number) => { let l = idx.get(m); if (!l) idx.set(m, (l = [])); return l; };
    type Vx = number[]; const vx = (i: number): Vx => [P[3 * i], P[3 * i + 1], P[3 * i + 2], N[4 * i] / 32767, N[4 * i + 1] / 32767, N[4 * i + 2] / 32767, U[2 * i], U[2 * i + 1], T[4 * i], T[4 * i + 1], T[4 * i + 2], T[4 * i + 3], S[4 * i], S[4 * i + 1], S[4 * i + 2], S[4 * i + 3], A.aWheel ? A.aWheel.array[i] : 0];
    const put = (v: Vx) => { pos.push(v[0], v[1], v[2]); nor.push(v[3], v[4], v[5]); uv.push(v[6], v[7]); tint.push(v[8], v[9], v[10], v[11]); surf.push(v[12], v[13], v[14], v[15]); on.push(v[16] ?? 0); return pos.length / 3 - 1; }, mid = (a: Vx, b: Vx, t: number): Vx => a.map((x, k) => (k >= 8 && k < 11 ? x : k > 11 ? x : x + (b[k] - x) * t));
    const known = new Map<number, number>(), keep = (i: number) => { let k = known.get(i); if (k === undefined) known.set(i, (k = put(vx(i)))); return k; };
    for (const r of base.runs) if (whole.has(r.piece)) { const l = list(r.m); for (let i = r.start; i < r.start + r.count; i++) l.push(keep(I[i])); }
    for (const { piece, zone, key } of broken) {
      const [amp, wave] = RAGGED[key] ?? [0, 1], planes = zone.f.map((f, q) => { const n = faceNormal(zone, f); return { n, d: dot(n, zone.v[f[0]]), tag: zone.tag[q] }; }).filter((p) => p.tag >= CRACK), cuts: [Vec3, Vec3][][] = planes.map(() => []);
      // both sides of a break follow the same wandering line, so they still fit each other
      const off = planes.map(({ n, d, tag }) => { const s = n[0] > 1e-6 || (Math.abs(n[0]) <= 1e-6 && (n[1] > 1e-6 || (Math.abs(n[1]) <= 1e-6 && n[2] > 0))) ? 1 : -1, o = (tag % 997) * 0.37; return (v: ArrayLike<number>) => n[0] * v[0] + n[1] * v[1] + n[2] * v[2] - d + (amp ? s * amp * (noise(v[0] * wave + o, v[1] * wave, v[2] * wave) + 0.6 * noise(v[0] * wave * 3.3, v[1] * wave * 3.3 + o, v[2] * wave * 3.3)) : 0); });
      for (const r of base.runs) if (r.piece === piece) {
        const l = list(r.m); for (let i = r.start; i < r.start + r.count; i += 3) {
          const ids = [I[i], I[i + 1], I[i + 2]], tri = ids.map((k) => [P[3 * k], P[3 * k + 1], P[3 * k + 2]]); let near = false, dead = false; for (const p of planes) { const h = tri.map((v) => p.n[0] * v[0] + p.n[1] * v[1] + p.n[2] * v[2] - p.d); if (h.every((x) => x > 1.7 * amp + 1e-7)) { dead = true; break; } if (h.some((x) => x > -1.7 * amp - 1e-7)) near = true; }
          if (dead) continue; if (!near) { l.push(keep(ids[0]), keep(ids[1]), keep(ids[2])); continue; }
          // close to a break the surface is divided finely first
          const stack: Vx[][] = [ids.map(vx)]; while (stack.length) {
            const t = stack.pop()!; if (amp) { let e = 0, far = 0; for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3], q = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (q > far) { far = q; e = k; } } if (far > 0.018 && stack.length < 60 && pos.length < 3e5) { const a = t[e], b = t[(e + 1) % 3], c = t[(e + 2) % 3], m = mid(a, b, 0.5); let use = false; for (const p of planes) { const h = t.map((v) => p.n[0] * v[0] + p.n[1] * v[1] + p.n[2] * v[2] - p.d); if (Math.min(...h) < 1.7 * amp && Math.max(...h) > -1.7 * amp) { use = true; break; } } if (use) { stack.push([a, m, c], [m, b, c]); continue; } } }
            let poly = t; for (let q = 0; q < planes.length && poly.length; q++) {
              const h = poly.map(off[q]); if (h.every((x) => x <= 0)) continue; const next: Vx[] = []; let a: Vec3 | null = null, c: Vec3 | null = null;
              for (let k = 0; k < poly.length; k++) { const j = (k + 1) % poly.length; if (h[k] <= 0) next.push(poly[k]); if ((h[k] <= 0) !== (h[j] <= 0)) { const v = mid(poly[k], poly[j], h[k] / (h[k] - h[j])); next.push(v); if (h[k] <= 0) a = [v[0], v[1], v[2]]; else c = [v[0], v[1], v[2]]; } } poly = next; if (a && c) cuts[q].push([a, c]);
            }
            if (poly.length < 3) continue; const v = poly.map(put); for (let k = 1; k + 1 < v.length; k++) l.push(v[0], v[k], v[k + 1]);
          }
        }
      }
      // and closed along every cut with what is inside
      const f = CORE[key] ?? PLAIN, k = keyOf('', f), T2 = f.t ? TEXTURES[f.t] ?? { w: 1, h: 1 } : { w: 1, h: 1 }; let m = names.indexOf(k); if (m < 0) m = names.push(k) - 1; const look = [...[0, 1, 2].map((q) => 255 * Math.sqrt(linear(toSrgb(f.c, q)))), 235, f.r * 127.5, 255 * (f.m ?? 0), 0, 0];
      planes.forEach(({ n }, q) => {
        if (cuts[q].length < 3) return; const id = (p: Vec3) => `${Math.round(p[0] * 2e4)}|${Math.round(p[1] * 2e4)}|${Math.round(p[2] * 2e4)}`, next = new Map<string, [Vec3, Vec3]>(); for (const e of cuts[q]) next.set(id(e[1]), [e[1], e[0]]); const ax = unit(Math.abs(n[1]) < 0.9 ? cross([0, 1, 0], n) : cross([1, 0, 0], n)), ay = cross(n, ax), l = list(m);
        while (next.size) {
          const first = next.keys().next().value as string, loop: Vec3[] = []; let g = first; for (let guard = 0; guard < 6000; guard++) { const e = next.get(g); if (!e) break; next.delete(g); loop.push(e[0]); g = id(e[1]); if (g === first) break; } if (loop.length < 3) continue; const flat = loop.map((p) => new Vector2(dot(p, ax), dot(p, ay))); let tris: number[][]; try { tris = ShapeUtils.triangulateShape(flat, []); } catch { continue; }
          const at = loop.map((p, i) => put([...p, ...n, flat[i].x / T2.w, flat[i].y / T2.h, ...look])); for (const [i, j, h] of tris) { const a = flat[i], c = flat[j], e = flat[h]; if ((c.x - a.x) * (e.y - a.y) - (c.y - a.y) * (e.x - a.x) > 0) l.push(at[i], at[j], at[h]); else l.push(at[i], at[h], at[j]); }
        }
      });
    }
    const g = new THREE.BufferGeometry(), all: number[] = []; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aTint', new THREE.BufferAttribute(Uint8Array.from(tint), 4, true)); g.setAttribute('aSurf', new THREE.BufferAttribute(Uint8Array.from(surf), 4, true)); if (A.aWheel) g.setAttribute('aWheel', new THREE.BufferAttribute(Uint8Array.from(on), 1));
    idx.forEach((l, m) => { if (l.length) { g.addGroup(all.length, l.length, m); for (const x of l) all.push(x); } }); g.setIndex(all); g.computeBoundingSphere(); g.computeBoundingBox(); return { geo: g, mats: names };
  }
  // Where a thing shines, and how strongly: its glowing surfaces, those that are close together taken as one lamp.
  const LIT: Record<string, number> = { panel_light: 1, glow: 1, lamp: 1, shade_in: 0.45, shade: 0.1 }, glows = new Map<string, { p: Vec3; w: number }[]>();
  function lamps(name: string, dims: Vec3, coats?: Coats, ck = ''): { p: Vec3; w: number }[] {
    if (!PIECES[name]) return []; const g = geometry(name, dims, undefined, coats, ck); if (!g) return []; const had = glows.get(g.key); if (had) return had; const out: { p: Vec3; w: number }[] = [], pos = g.geo.getAttribute('position'), idx = g.geo.getIndex()!, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const r of g.runs) { const f = LIT[r.fin]; if (!f) continue; let A = 0; const m = [0, 0, 0]; for (let i = r.start; i < r.start + r.count; i += 3) { a.fromBufferAttribute(pos as never, idx.getX(i)); b.fromBufferAttribute(pos as never, idx.getX(i + 1)); c.fromBufferAttribute(pos as never, idx.getX(i + 2)); const s = n.copy(b).sub(a).cross(c.clone().sub(a)).length() / 2; A += s; m[0] += s * (a.x + b.x + c.x) / 3; m[1] += s * (a.y + b.y + c.y) / 3; m[2] += s * (a.z + b.z + c.z) / 3; } if (A < 1e-5) continue; const p = [m[0] / A, m[1] / A, m[2] / A] as Vec3, w = A * f, near = out.find((q) => Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]) < 0.45); if (near) { const t = w / (near.w + w); for (let k = 0; k < 3; k++) near.p[k] += (p[k] - near.p[k]) * t; near.w += w; } else out.push({ p, w }); }
    for (const l of out) l.w = Math.min(2.6, 0.12 + 14 * l.w); const kept = out.filter((l) => l.w > 0.13); glows.set(g.key, kept); return kept;
  }
  // a mesh that shared the model's buffers lets go of them before it is thrown away
  const drop = (g: THREE_NS.BufferGeometry, own: boolean) => { if (!own) { g.setIndex(null); for (const n of Object.keys(g.attributes)) g.deleteAttribute(n); } g.dispose(); };

  return {
    hire, quit, turnOut: (key: Car | Dent) => { const r = rigs.get(key); if (r) turnOut(key, r); }, livery: (key: Car | Dent, keys: string[]) => { const r = rigOf(key); return keys.map((k) => material(k, false, r)); }, depth: (key: Car | Dent) => rigOf(key).depth,
    lamps, dim(lamp: number, screen: number) { shine.value = lamp; glare.value = screen; }, geometry, pieces, drop, skins, get coming() { return under; }, fetch: (name: string) => { if (PIECES[name] || LOOKS[name]) void fetchModel(name, 'low'); }, has: (name: string) => !!PIECES[name], material, materials, tick: (t: number) => { clock.value = t; },
    get quality() { return quality; }, set quality(q: Quality) { quality = q; },
    // what only the other level of detail needs, once nothing on the page uses it any more
    shed() {
      const other = quality === 'max' ? 'low' : 'max'; geos.forEach((g, k) => { if (other === 'max' && g.q === other) { g.geo.dispose(); geos.delete(k); } }); if (other === 'max') { models.forEach((_, k) => { if (k.split('|')[1] === 'max') { models.delete(k); asked.delete(k); } }); raws.forEach((_, k) => { if (k.endsWith('|max')) raws.delete(k); }); }
      mats.forEach((m, k) => { if (k.split('|').slice(-2)[0] === other) { m.dispose(); mats.delete(k); } }); sets.forEach((_, k) => { if (k.startsWith(other)) sets.delete(k); });
      maps.forEach((t, k) => { const n = k.slice(k.lastIndexOf('/') + 1).replace(/_(color|normal|orm)\.webp$/, ''); if (TEXTURES[n]?.max && k.includes('/max/') === (other === 'max')) { t.dispose(); maps.delete(k); } });
    },
    dispose() { geos.forEach((g) => g.geo.dispose()); mats.forEach((m) => m.dispose()); maps.forEach((t) => t.dispose()); rigs.forEach((r) => { r.u.uDent.value?.dispose(); r.mats.forEach((m) => m.dispose()); r.depth.dispose(); }); rigs.clear(); },
  };
}
export type KitView = ReturnType<typeof createKitView>;
