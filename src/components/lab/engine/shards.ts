// What broken pieces look like.
//
// The physics knows a piece as a few flat-sided cells (fracture.ts). Real breaks are not flat: concrete tears round its stones, timber
// pulls apart in splinters, plywood ply by ply. So the faces of a crack are divided finely and pushed about by a field of noise that
// depends only on where in the original part a point was. Both sides of a crack are moved alike, so they still fit each other; the
// part's own surface keeps its pattern, with the crack wandering across it.
//
// Pieces of something hollow or curved (a pipe, a roof tile) are cut out of the part's own mesh instead, and closed along the cuts.

import { ShapeUtils, Vector2 } from 'three';
import type { Chunk, Whole } from './sim';
import type { Way } from './fracture';
import { CRACK } from './fracture.ts';
import { cross, dot, len, sub, unit, type Vec3 } from './math.ts';
import { faceNormal, type Solid } from './solid.ts';

export type UV = [number, number];
// One material's share of a piece.
export interface Patchwork { pos: number[]; nor: number[]; uv: number[]; idx: number[] }
// How a part is dressed: for a point of its own surface (which face, where) the material and the place on its map; and the same for broken faces.
export interface Dress { skin(tag: number, p: Vec3): { m: number; uv: UV; n?: Vec3 }; core(p: Vec3, n: Vec3): { m: number; uv: UV }; bars?: Bar[]; steel?: number }
// A reinforcing bar cast into the part: it runs along `axis`, at these two places across it (the next two axes in turn), r its radius.
export interface Bar { axis: 0 | 1 | 2; at: [number, number]; r: number }

// ---------- noise ----------
const P = (() => { const p = new Uint8Array(512); let s = 1234567; for (let i = 0; i < 256; i++) p[i] = i; for (let i = 255; i > 0; i--) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; const j = s % (i + 1), t = p[i]; p[i] = p[j]; p[j] = t; } p.copyWithin(256, 0, 256); return p; })();
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export function noise(x: number, y: number, z: number): number {            // smooth, between -1 and 1
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = ease(x - X), v = ease(y - Y), w = ease(z - Z), a = X & 255, b = Y & 255, c = Z & 255;
  const h = (i: number, j: number, k: number) => P[P[P[(a + i) & 255] + ((b + j) & 255)] + ((c + k) & 255)];
  const l = (t: number, p: number, q: number) => p + (q - p) * t;
  return l(w, l(v, l(u, h(0, 0, 0), h(1, 0, 0)), l(u, h(0, 1, 0), h(1, 1, 0))), l(v, l(u, h(0, 0, 1), h(1, 0, 1)), l(u, h(0, 1, 1), h(1, 1, 1)))) / 127.5 - 1;
}

// ---------- how each kind of break is roughened ----------
// amp and wave: size and wavelength of the bumps, m, coarse to fine. step: how finely the faces are divided for that.
interface Rough { step: number; bumps: [number, number][] }
const ROUGH: Record<Way, Rough> = {
  grain: { step: 0.024, bumps: [[0.013, 0.2], [0.008, 0.055], [0.0035, 0.02]] }, brick: { step: 0.02, bumps: [[0.0075, 0.07], [0.0045, 0.024], [0.0018, 0.009]] }, flakes: { step: 0.016, bumps: [[0.01, 0.06], [0.006, 0.018]] },
  layers: { step: 0.022, bumps: [[0.012, 0.18], [0.004, 0.03]] }, wood: { step: 0.012, bumps: [[0.004, 0.09]] }, glass: { step: 0.07, bumps: [[0.004, 0.16]] }, dice: { step: 0.014, bumps: [[0.006, 0.05], [0.004, 0.013]] },
  foam: { step: 0.02, bumps: [[0.008, 0.06], [0.004, 0.012]] }, plastic: { step: 0.05, bumps: [[0.008, 0.18]] },
};
// Where a point of the original part has moved to. `plies`: how many layers a sheet is made of, each of which tears along its own line.
function shove(way: Way, p: Vec3, seed: number, thick: number, thin: number, plies: number, fine: boolean): Vec3 {
  const r = ROUGH[way], o = seed * 7.31, d: Vec3 = [0, 0, 0];
  for (let i = 0; i < (fine ? r.bumps.length : 1); i++) { const [a, w] = r.bumps[i], k = 1 / w, x = p[0] * k + o, y = p[1] * k, z = p[2] * k; d[0] += a * noise(x, y, z); d[1] += a * noise(x + 31.4, y + 17.2, z); d[2] += a * noise(x, y + 47.1, z + 12.7); }
  if (way === 'wood') d[0] += 0.03 * noise(p[1] * 95 + o, p[2] * 95, p[0] * 3) + 0.022 * Math.abs(noise(p[1] * 38 + o, p[2] * 38 + 9, 0));               // fibres, each pulled out to its own length
  if (way === 'layers') { const t = Math.floor((p[thin] / thick + 0.5) * plies - 1e-6), along = t % 2 === 0; const a = 0.026 * noise(t * 5.7 + o, p[2] * 9, p[0] * 9), s = 0.018 * noise(p[2] * (along ? 70 : 11) + t * 3.1, p[0] * (along ? 6 : 70) + o, t * 2.3); d[0] += along ? a + s : 0.4 * a; d[2] += along ? 0.4 * a : a + s; }     // each layer breaks across its own fibres in splinters
  if (thin >= 0 && way !== 'wood') d[thin] *= Math.min(1, thick / 0.12) * 0.5;
  return d;
}

// ---------- pieces of a solid part ----------
export function roughMesh(o: Chunk, way: Way, dress: Dress, fine: boolean): Map<number, Patchwork> {
  const w = o.from, out = new Map<number, Patchwork>(), bucket = (m: number) => { let b = out.get(m); if (!b) out.set(m, (b = { pos: [], nor: [], uv: [], idx: [] })); return b; };
  const R = ROUGH[way], base = w.bases[0], lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity]; for (const v of base.v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
  const size: Vec3 = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], step = Math.min(R.step, Math.max(0.0065, 0.045 * Math.max(...size))) * (fine ? 1 : 2.4), thin = size[0] <= size[1] && size[0] <= size[2] ? 0 : size[1] <= size[2] ? 1 : 2, thick = size[thin], plies = Math.max(3, 2 * Math.round(thick / (thick > 0.05 ? 0.033 : 0.0025) / 2) + 1), h = o.home;
  const seed = w.id % 97, small = o.cells.length === 1, c0 = o.cells[0].c, off: Vec3 = small ? shove(way, c0, seed, thick, thin, plies, false) : [0, 0, 0];     // a loose piece sits where the physics has it: only what is left over of the movement roughens it
  // which faces of which cells are covered by a neighbour they are still joined to
  const joined = new Map<string, number>(), gap = new Set<string>(); for (const b of o.bonds) for (const i of [b.a, b.b]) { const k = `${i}|${b.tag}`; if (b.k > 0.99 * b.k0) joined.set(k, (joined.get(k) ?? 0) + b.A); else gap.add(k); }
  const wide = Math.max(0.0004, Math.min(0.0013, 0.0011 * Math.max(...size)));       // a crack that has not let go yet stands open by twice this
  o.cells.forEach((cell, ci) => {
    const s = cell.s, N = s.f.map((f) => faceNormal(s, f)), own = s.v.map((): Vec3[] => []); s.f.forEach((f, q) => { if (s.tag[q] < CRACK) for (const i of f) if (!own[i].some((n) => dot(n, N[q]) > 0.999)) own[i].push(N[q]); }); const open = s.f.map((_, q) => gap.has(`${ci}|${s.tag[q]}`)), back = s.v.map((): Vec3[] => []); s.f.forEach((f, q) => { if (open[q]) for (const i of f) back[i].push(N[q]); });
    // an edge belongs to two faces: along it a point may only move within those of them that are the part's own surface
    const at = new Map<string, Vec3[]>(), sides = new Map<string, number[]>(); s.f.forEach((f, q) => f.forEach((a, i) => { const b = f[(i + 1) % f.length], k = a < b ? `${a}|${b}` : `${b}|${a}`; const l = sides.get(k); if (l) l.push(q); else sides.set(k, [q]); }));
    const move = (p: Vec3, on: Vec3[], from: Vec3[] = []): Vec3 => {
      const d = shove(way, p, seed, thick, thin, plies, fine); for (let k = 0; k < 3; k++) d[k] -= off[k]; for (const n of from) for (let k = 0; k < 3; k++) d[k] -= wide * n[k]; for (const n of on) { const x = dot(d, n); d[0] -= x * n[0]; d[1] -= x * n[1]; d[2] -= x * n[2]; }
      const r: Vec3 = [p[0] + d[0], p[1] + d[1], p[2] + d[2]]; if (!small || on.length) for (let k = 0; k < 3; k++) r[k] = Math.max(lo[k], Math.min(hi[k], r[k])); return r;
    };
    const edge = (a: number, b: number): Vec3[] => {        // the points along an edge, from a up to but not including b
      const lowFirst = a < b, k = lowFirst ? `${a}|${b}` : `${b}|${a}`; let l = at.get(k);
      if (!l) {
        const p = s.v[lowFirst ? a : b], q = s.v[lowFirst ? b : a], f = sides.get(k) ?? [], rough = f.some((x) => s.tag[x] >= CRACK), on = f.filter((x) => s.tag[x] < CRACK).map((x) => N[x]), from = f.filter((x) => open[x]).map((x) => N[x]), d = sub(q, p), L = len(d), fibre = way === 'wood' ? Math.abs(d[0]) / (L || 1) : 0, n = rough ? Math.min(40, Math.max(1, Math.round(L / (step * (1 + 5 * fibre))))) : 1; l = [];
        for (let i = 0; i <= n; i++) { const t = i / n, x: Vec3 = [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t], ia = lowFirst ? a : b, ib = lowFirst ? b : a, end = i === 0 ? own[ia] : i === n ? own[ib] : on; l.push(rough || i === 0 || i === n ? move(x, end, i === 0 ? back[ia] : i === n ? back[ib] : from) : x); } at.set(k, l);
      }
      return lowFirst ? l.slice(0, -1) : l.slice(1).reverse();
    };
    s.f.forEach((f, q) => {
      const t = s.tag[q], n = N[q]; let A = 0; const ctr: Vec3 = [0, 0, 0]; for (const i of f) for (let k = 0; k < 3; k++) ctr[k] += s.v[i][k] / f.length; for (let i = 0; i < f.length; i++) A += len(cross(sub(s.v[f[i]], ctr), sub(s.v[f[(i + 1) % f.length]], ctr))) / 2;
      if (t >= CRACK && (joined.get(`${ci}|${t}`) ?? 0) > 0.97 * A) return;
      const ring = f.flatMap((a, i) => edge(a, f[(i + 1) % f.length])); if (ring.length < 3) return;
      if (t < CRACK) {
        // the part's own surface: flat, its outline as ragged as the cracks that bound it
        const ax = unit(Math.abs(n[1]) < 0.9 ? cross([0, 1, 0], n) : cross([1, 0, 0], n)), ay = cross(n, ax), flat = ring.map((p) => new Vector2(dot(p, ax), dot(p, ay))); let tris: number[][]; try { tris = ShapeUtils.triangulateShape(flat, []); } catch { tris = []; }
        const parts = new Map<number, number[]>(); ring.forEach((p) => { const k = dress.skin(t, p), b = bucket(k.m), m = k.n ?? n; let l = parts.get(k.m); if (!l) parts.set(k.m, (l = [])); l.push(b.pos.length / 3); b.pos.push(p[0] - h[0], p[1] - h[1], p[2] - h[2]); b.nor.push(m[0], m[1], m[2]); b.uv.push(k.uv[0], k.uv[1]); });
        const [m, l] = parts.entries().next().value as [number, number[]], b = bucket(m); if (l.length !== ring.length) return;
        for (const [i, j, k] of tris) { const a = flat[i], c = flat[j], e = flat[k], s2 = (c.x - a.x) * (e.y - a.y) - (c.y - a.y) * (e.x - a.x); if (Math.abs(s2) < 1e-12) continue; if (s2 > 0) b.idx.push(l[i], l[j], l[k]); else b.idx.push(l[i], l[k], l[j]); } return;
      }
      // a broken face: rings of points from its edge in to its middle, all of them pushed about
      let far = 0; for (const i of f) far = Math.max(far, len(sub(s.v[i], ctr))); const rings = Math.max(1, Math.min(12, Math.round(far / step))), raw = f.flatMap((a, i) => { const c = f[(i + 1) % f.length], m = edge(a, c).length, p = s.v[a], d = sub(s.v[c], p); return Array.from({ length: m }, (_, j): Vec3 => [p[0] + d[0] * j / m, p[1] + d[1] * j / m, p[2] + d[2] * j / m]); });
      const pts: Vec3[] = [...ring], tri: number[] = [], m = ring.length; let prev = Array.from({ length: m }, (_, i) => i);
      for (let r = 1; r < rings; r++) {
        const k = 1 - r / rings, keep = Math.max(3, Math.round(m * k)), now: number[] = []; for (let i = 0; i < keep; i++) { const g = raw[Math.floor(i * m / keep)]; now.push(pts.length); pts.push(move([ctr[0] + (g[0] - ctr[0]) * k, ctr[1] + (g[1] - ctr[1]) * k, ctr[2] + (g[2] - ctr[2]) * k], [], open[q] ? [n] : [])); }
        // stitch the two rings, always taking the step that lags behind
        let i = 0, j = 0; const a = prev.length, b = now.length; while (i < a || j < b) { if (j >= b || (i < a && (i + 1) / a <= (j + 1) / b)) { tri.push(prev[i % a], prev[(i + 1) % a], now[j % b]); i++; } else { tri.push(prev[i % a], now[(j + 1) % b], now[j % b]); j++; } } prev = now;
      }
      const mid = pts.length; pts.push(move(ctr, [], open[q] ? [n] : [])); for (let i = 0; i < prev.length; i++) tri.push(prev[i], prev[(i + 1) % prev.length], mid);
      const nor = pts.map((): Vec3 => [0, 0, 0]); for (let i = 0; i < tri.length; i += 3) { const g = cross(sub(pts[tri[i + 1]], pts[tri[i]]), sub(pts[tri[i + 2]], pts[tri[i]])); for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) nor[tri[i + k]][j] += g[j]; }
      const k0 = dress.core(ctr, n), b = bucket(k0.m), first = b.pos.length / 3; pts.forEach((p, i) => { const u = unit(nor[i]), g = dot(u, n) > 0.05 ? u : n, k = dress.core(p, n); b.pos.push(p[0] - h[0], p[1] - h[1], p[2] - h[2]); b.nor.push(g[0], g[1], g[2]); b.uv.push(k.uv[0], k.uv[1]); }); for (const i of tri) b.idx.push(first + i);
    });
  });
  if (dress.bars?.length) { const b = bucket(dress.steel!); dress.bars.forEach((bar, i) => barIn(bar, i, o, lo, hi, b)); if (!b.idx.length) out.delete(dress.steel!); }
  return out;
}

// ---------- reinforcement ----------
// A tube along a run of points, for a bar.
export function rod(b: Patchwork, pts: Vec3[], r: number, sides = 7) {
  const first = b.pos.length / 3, n = pts.length; let run = 0;
  for (let i = 0; i < n; i++) {
    const d = unit(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])), a = unit(Math.abs(d[1]) < 0.9 ? cross([0, 1, 0], d) : cross([1, 0, 0], d)), c = cross(d, a); if (i) run += len(sub(pts[i], pts[i - 1]));
    for (let j = 0; j <= sides; j++) { const t = 2 * Math.PI * j / sides, x = Math.cos(t), y = Math.sin(t), q: Vec3 = [a[0] * x + c[0] * y, a[1] * x + c[1] * y, a[2] * x + c[2] * y]; b.pos.push(pts[i][0] + q[0] * r, pts[i][1] + q[1] * r, pts[i][2] + q[2] * r); b.nor.push(q[0], q[1], q[2]); b.uv.push(run / 3, j / sides); }
  }
  for (let i = 0; i + 1 < n; i++) for (let j = 0; j < sides; j++) { const p = first + i * (sides + 1) + j, q = p + sides + 1; b.idx.push(p, p + 1, q, p + 1, q + 1, q); }
  for (const [i, sg] of [[0, -1], [n - 1, 1]]) { const d = unit(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])), at = b.pos.length / 3; for (let j = 0; j < sides; j++) { const k = first + i * (sides + 1) + j; b.pos.push(b.pos[3 * k], b.pos[3 * k + 1], b.pos[3 * k + 2]); b.nor.push(sg * d[0], sg * d[1], sg * d[2]); b.uv.push(0.02 * j, 0); } for (let j = 1; j + 1 < sides; j++) b.idx.push(at, at + (sg > 0 ? j : j + 1), at + (sg > 0 ? j + 1 : j)); }
}
const chance = (a: number, b: number, c: number) => { let h = Math.imul(a + 17, 0x9e3779b1) ^ Math.imul(b + 5, 0x85ebca6b) ^ Math.imul(c + 11, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
// What sticks out of a broken end: a bar bent this way or that, some long, some snapped off short.
export function stub(b: Patchwork, from: Vec3, out: Vec3, r: number, k: number, keep?: [number, number, number]) {
  const L = 0.02 + r * 2 + 0.17 * chance(k, 1, 2) ** 1.6, a = unit(Math.abs(out[1]) < 0.9 ? cross([0, 1, 0], out) : cross([1, 0, 0], out)), c = cross(out, a), t = 6.283 * chance(k, 3, 4), side: Vec3 = [0, 1, 2].map((i) => a[i] * Math.cos(t) + c[i] * Math.sin(t)) as Vec3, bow = 0.55 * chance(k, 5, 6) * L; const pts: Vec3[] = [];
  for (let i = 0; i <= 5; i++) { const f = i / 5, x = -0.012 + (L + 0.012) * f, y = bow * f * f; pts.push([from[0] + out[0] * x + side[0] * y, from[1] + out[1] * x + side[1] * y, from[2] + out[2] * x + side[2] * y]); if (keep) pts[i][keep[0]] = Math.max(keep[1] + 1.6 * r, Math.min(keep[2] - 1.6 * r, pts[i][keep[0]])); } rod(b, pts, r);
}
function barIn(bar: Bar, no: number, o: Chunk, lo: Vec3, hi: Vec3, b: Patchwork) {
  const a = bar.axis, p: Vec3 = [0, 0, 0]; p[(a + 1) % 3] = bar.at[0]; p[(a + 2) % 3] = bar.at[1]; const spans: [number, number][] = [];
  for (const c of o.cells) { let t0 = -Infinity, t1 = Infinity; for (const f of c.s.f) { const n = faceNormal(c.s, f), d = dot(n, sub(c.s.v[f[0]], p)), s = n[a]; if (Math.abs(s) < 1e-9) { if (d < 0) { t1 = -Infinity; break; } } else if (s > 0) t1 = Math.min(t1, d / s); else t0 = Math.max(t0, d / s); } if (t1 - t0 > 1e-4) spans.push([t0, t1]); }
  spans.sort((x, y) => x[0] - y[0]); const runs: [number, number][] = []; for (const s of spans) { const l = runs[runs.length - 1]; if (l && s[0] < l[1] + 0.004) l[1] = Math.max(l[1], s[1]); else runs.push([s[0], s[1]]); }
  for (const [t0, t1] of runs) {
    if (t1 - t0 < 0.03) continue;
    for (const [t, sg] of [[t0, -1], [t1, 1]]) { if (t < lo[a] + 0.03 || t > hi[a] - 0.03) continue; const k = o.from.id * 131 + no * 7 + Math.round(t * 50) * 3; if (chance(k, 8, sg + 2) < 0.18) continue; const q: Vec3 = [p[0], p[1], p[2]], d: Vec3 = [0, 0, 0]; q[a] = t; d[a] = sg; for (let i = 0; i < 3; i++) q[i] -= o.home[i]; const e = [0, 1, 2].filter((i) => i !== a).sort((i, j) => hi[i] - lo[i] - hi[j] + lo[j])[0]; stub(b, q, d, bar.r, k * 2 + (sg > 0 ? 1 : 0), [e, lo[e] - o.home[e], hi[e] - o.home[e]]); }
  }
}

// ---------- pieces cut out of a mesh ----------
export interface Source { pos: ArrayLike<number>; nor: ArrayLike<number>; uv: ArrayLike<number>; idx: ArrayLike<number>; groups: { start: number; count: number; m: number }[] }
type Vx = [number, number, number, number, number, number, number, number];
let MASK = new Int32Array(0), SLOT = new Int32Array(0), STAMP = new Int32Array(0), stamp = 0;      // for every corner: the planes it is outside of; and where it went in the piece being made
export function cutMesh(src: Source, zones: Solid[], home: Vec3, dress: Dress, x = 0): Map<number, Patchwork> {
  const out = new Map<number, Patchwork>(), bucket = (m: number) => { let b = out.get(m); if (!b) out.set(m, (b = { pos: [], nor: [], uv: [], idx: [] })); return b; };
  for (const zone of zones) {
    const planes = zone.f.map((f, q): [Vec3, number, number] => { const n = faceNormal(zone, f); return [n, dot(n, zone.v[f[0]]), zone.tag[q]]; }).filter((p) => p[2] >= CRACK).slice(0, 31), cuts: [Vec3, Vec3][][] = planes.map(() => []);
    const { pos, nor, uv, idx } = src, nv = pos.length / 3; if (MASK.length < nv) { MASK = new Int32Array(nv); SLOT = new Int32Array(nv); STAMP = new Int32Array(nv); stamp = 0; }
    MASK.fill(0, 0, nv); for (let q = 0; q < planes.length; q++) { const [n, d] = planes[q], n0 = n[0], n1 = n[1], n2 = n[2], e = d + 1e-7, bit = 1 << q; for (let k = 0, j = 0; k < nv; k++, j += 3) if (n0 * (pos[j] + x) + n1 * pos[j + 1] + n2 * pos[j + 2] > e) MASK[k] |= bit; }
    const vx = (k: number): Vx => [pos[3 * k] + x, pos[3 * k + 1], pos[3 * k + 2], nor[3 * k], nor[3 * k + 1], nor[3 * k + 2], uv[2 * k], uv[2 * k + 1]];
    for (const g of src.groups) {
      const b = bucket(g.m), put = (v: Vx) => { b.pos.push(v[0] - home[0], v[1] - home[1], v[2] - home[2]); b.nor.push(v[3], v[4], v[5]); b.uv.push(v[6], v[7]); return b.pos.length / 3 - 1; }; stamp++;
      const whole = (k: number) => { if (STAMP[k] !== stamp) { STAMP[k] = stamp; SLOT[k] = b.pos.length / 3; b.pos.push(pos[3 * k] + x - home[0], pos[3 * k + 1] - home[1], pos[3 * k + 2] - home[2]); b.nor.push(nor[3 * k], nor[3 * k + 1], nor[3 * k + 2]); b.uv.push(uv[2 * k], uv[2 * k + 1]); } b.idx.push(SLOT[k]); };
      for (let i = g.start; i < g.start + g.count; i += 3) {
        const k0 = idx[i], k1 = idx[i + 1], k2 = idx[i + 2], m0 = MASK[k0], m1 = MASK[k1], m2 = MASK[k2]; if (m0 & m1 & m2) continue; const mask = m0 | m1 | m2;
        if (!mask) { whole(k0); whole(k1); whole(k2); continue; }
        let poly = [vx(k0), vx(k1), vx(k2)];
        for (let q = 0; q < planes.length && poly.length; q++) if (mask & (1 << q)) {
          const [n, d] = planes[q], h = poly.map((v) => n[0] * v[0] + n[1] * v[1] + n[2] * v[2] - d), next: Vx[] = []; let a: Vec3 | null = null, c: Vec3 | null = null;
          for (let k = 0; k < poly.length; k++) { const l = (k + 1) % poly.length; if (h[k] <= 0) next.push(poly[k]); if ((h[k] <= 0) !== (h[l] <= 0)) { const t = h[k] / (h[k] - h[l]), v = poly[k].map((s, j) => s + (poly[l][j] - s) * t) as Vx; next.push(v); if (h[k] <= 0) a = [v[0], v[1], v[2]]; else c = [v[0], v[1], v[2]]; } }
          poly = next; if (a && c) cuts[q].push([a, c]);
        }
        if (poly.length < 3) continue; const v = poly.map(put); for (let k = 1; k + 1 < v.length; k++) b.idx.push(v[0], v[k], v[k + 1]);
      }
    }
    // close it along every cut: the cut edges, end to end, are the outline of what was cut through
    planes.forEach(([n], q) => {
      if (cuts[q].length < 3) return; const key = (p: Vec3) => `${Math.round(p[0] * 2e4)}|${Math.round(p[1] * 2e4)}|${Math.round(p[2] * 2e4)}`, from = new Map<string, [Vec3, Vec3]>(); for (const e of cuts[q]) from.set(key(e[1]), [e[1], e[0]]);
      const ax = unit(Math.abs(n[1]) < 0.9 ? cross([0, 1, 0], n) : cross([1, 0, 0], n)), ay = cross(n, ax);
      while (from.size) {
        const first = from.keys().next().value as string, loop: Vec3[] = []; let k = first; for (let guard = 0; guard < 4000; guard++) { const e = from.get(k); if (!e) break; from.delete(k); loop.push(e[0]); k = key(e[1]); if (k === first) break; } if (loop.length < 3) continue;
        const flat = loop.map((p) => new Vector2(dot(p, ax), dot(p, ay))); let tris: number[][]; try { tris = ShapeUtils.triangulateShape(flat, []); } catch { continue; }
        const c0 = dress.core(loop[0], n), b = bucket(c0.m), at = b.pos.length / 3; for (const p of loop) { const c = dress.core(p, n); b.pos.push(p[0] - home[0], p[1] - home[1], p[2] - home[2]); b.nor.push(n[0], n[1], n[2]); b.uv.push(c.uv[0], c.uv[1]); }
        for (const [i, j, l] of tris) { const a = flat[i], c = flat[j], e = flat[l], s = (c.x - a.x) * (e.y - a.y) - (c.y - a.y) * (e.x - a.x); if (s > 0) b.idx.push(at + i, at + j, at + l); else b.idx.push(at + i, at + l, at + j); }
      }
    });
  }
  out.forEach((b, m) => { if (!b.idx.length) out.delete(m); }); return out;
}
export const zonesOf = (o: Chunk): Solid[] => Array.from(new Set(o.cells.map((c) => c.zone)));
export const isHollow = (w: Whole) => w.bases.length > 1 || !!w.tiled;
