// A model as it comes over the line, unpacked and dressed in its finishes: rows of numbers in, rows of numbers out. A detailed one has a hundred thousand points and takes a tenth of a second and more, so
// it is done beside the page (model.worker.ts) wherever that can be.
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Coats } from './coat.ts';
import { keyOf, linear, toSrgb, type Run } from './cut.ts';
import { FINISHES, PLAIN, type Finish } from './finishes.ts';
import type { Vec3 } from './math.ts';
import { TEXTURES } from './textures.ts';

// One model as it came: places from -1 to 1 across its size, and what every point looks like.
export interface Model { dims: Vec3; reach: Vec3; nv: number; pos: Int16Array; nor: Int16Array; uv: Float32Array; tint: Uint8Array; surf: Uint8Array; idx: Uint32Array; mats: string[]; runs: Run[]; tris: number; flat?: Float32Array }      // flat: the places in metres, at the size it was made
// boards and bricks come in several shades so that no two are alike: to the brush they are one thing, and the mortar between bricks is painted along with them (but not stained)
export const FAMILY: Record<string, string> = { brick2: 'brick', brick3: 'brick', brick_dark: 'brick_face', brick_light: 'brick_face', deck_b: 'deck_a', deck_c: 'deck_a' };
export const wearing = (n: string, coats?: Coats): Finish => { const f = FINISHES[n] ?? PLAIN, c = coats && (coats[n] ?? coats[FAMILY[n]] ?? (n === 'mortar' ? [coats.brick, coats.brick_face].find((q) => q && q.k !== 'tint') : undefined)); if (!c) return f; if (f.k === 'glass') return { ...f, c: c.c, r: 0.02 + 0.55 * (1 - c.g), m: 0.08 + 0.8 * c.w }; return { t: f.t ?? 'satin', c: c.c, r: 1 - c.g, m: f.m, w: c.w, over: { k: c.k, c: f.over ? f.over.c : f.c, r: f.over ? f.over.r : f.r, m: f.m ?? 0 } }; };
type Head = { dims: Vec3; reach: Vec3; uv: number; nv: number; nt: number; ranges: [string, number, number, number][]; vb: number; ib: number };
export const headOf = (raw: ArrayBuffer) => JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, new DataView(raw).getUint32(0, true)))) as Head;
export const ready = MeshoptDecoder.ready;
export function unpack(raw: ArrayBuffer, coats?: Coats): Model {
  const n = new DataView(raw).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n))) as { dims: Vec3; reach: Vec3; uv: number; nv: number; nt: number; ranges: [string, number, number, number][]; vb: number; ib: number };
  const at = 4 + n, v = new Uint8Array(h.nv * 16), t = new Uint8Array(h.nt * 12); MeshoptDecoder.decodeVertexBuffer(v, h.nv, 16, new Uint8Array(raw, at, h.vb)); MeshoptDecoder.decodeIndexBuffer(t, h.nt * 3, 4, new Uint8Array(raw, at + h.vb + ((4 - (h.vb % 4)) % 4), h.ib));
  return dress(h, v, new Uint32Array(t.buffer), coats);
}
export function dress(h: { dims: Vec3; reach: Vec3; uv: number; nv: number; nt: number; ranges: [string, number, number, number][] }, v: Uint8Array, tri: Uint32Array, coats?: Coats): Model {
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
/** Where its points are at the size it was made, in metres. */
export function places(m: Model): Float32Array { const pos = new Float32Array(3 * m.nv), r = m.reach; for (let i = 0; i < m.nv; i++) for (let k = 0; k < 3; k++) pos[3 * i + k] = m.pos[3 * i + k] / 32767 * r[k] / 2; return pos; }
