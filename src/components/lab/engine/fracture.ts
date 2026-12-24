// How things come apart.
//
//   cells   the convex pieces a part breaks into: cut out of it by the planes half way between scattered points (a Voronoi pattern). Where
//           the points lie is what makes concrete break like concrete and timber like timber: close together round a blow and far apart
//           away from it, drawn out along the grain of wood, laid out brick by brick in a wall
//   bonds   the faces two cells share. Where there is no crack yet they are as strong as the material; a crack is a run of them gone
//   cuts    straight sections through whatever is left, prepared once. The loads on one side of a cut have to pass through the bonds
//           across it, which gives the stress there as in beam theory: a wall with a hole knocked in it is weaker beside the hole, and goes there
//
// All of it is in the frame of the part it started as, so the pieces keep their place in its surface pattern and its grain.
// Nothing here knows about the physics library or the page.

import { clamp, cross, dot, len, rng, scale, sub, unit, type Vec3 } from './math.ts';
import { box, cut, faceArea, faceNormal, prism, weigh, type Solid } from './solid.ts';

export const CRACK = 100;                 // face tags from here up are broken faces, and say which crack; below it they are the part's own surface

// I: its inertia about its own middle, for a density of one. zone: the patch of the pattern it lies in. A solid part has one cell in each; a pipe or
// a curved tile, which is several convex strips side by side, has a few, and they never come apart from each other.
// rho, mat, piece: of what stuff it is and which piece it belongs to, where a thing is made of several (furniture); otherwise it is as the whole
export interface Cell { s: Solid; vol: number; c: Vec3; I: number[]; zone: Solid; rho?: number; mat?: string; piece?: number }
export interface Bond { a: number; b: number; A: number; c: Vec3; n: Vec3; S: number[]; pts: Vec3[]; k: number; k0: number; tag: number; fast: boolean; joint?: boolean; pull?: number; shear?: number }   // S: second moments of the face about its middle; k: what is left of its strength, k0: what it had before anything cracked; tag: the crack they share; fast: inside one zone; joint: a glued or screwed joint of a piece of furniture
// A straight section: its plane (x along `ax` = at), which cells are on the near side, and the bonds across it as one cross-section.
// u, s, how: how hard it is working, the stress there, and whether that is being pulled apart (0), crushed (1) or sheared (2).
export interface Cut { ax: Vec3; at: number; near: Uint8Array; m: number; mc: Vec3; J: number[]; A: number; c: Vec3; t1: Vec3; t2: Vec3; Q: [number, number, number]; pts: [number, number][]; k: number; bonds: Bond[]; hot: number; u: number; s: number; how: 0 | 1 | 2 }

// ---------- how each material breaks ----------
//   e50     energy a kilogram of it soaks up before half of all pieces would break, J/kg, where it is the softer of the two (median particle fracture
//           energy, as in Tavares' breakage model). A brick has to survive a one metre drop onto hard ground (IS 1077) and seldom survives three
//   punch   its strength against something being driven through it, Pa. CLT: a 6.8 kg stud at 45 m/s goes through 100 mm about half the time
//   grain   how much longer than wide its pieces are, along the grain
//   tie     how much of its strength is left across a crack (fibres, paper, bars, that bridge it)
//   size    the size of the pieces next to a blow, m
//   hard    how stiff it is where it is touched, Pa: of two things that hit each other the softer one takes more of the energy
//   flex    its strength in bending where the catalogue gives its crushing strength, Pa
export type Way = 'grain' | 'wood' | 'layers' | 'flakes' | 'glass' | 'dice' | 'brick' | 'foam' | 'plastic';
export interface Rule { way: Way; e50: number; punch: number; grain: number; tie: number; size: number; hard: number; flex?: number }
const rule = (way: Way, e50: number, punch: number, hard: number, size = 0.09, grain = 1, tie = 0): Rule => ({ way, e50, punch, grain, tie, size, hard });
export const RULES: Record<string, Rule> = {
  concrete: { ...rule('grain', 21, 3.0e6, 30e9), flex: 4e6 }, precast: rule('grain', 26, 2.8e6, 32e9), rc: rule('grain', 45, 3.2e6, 32e9, 0.12, 1, 0.35),
  sandstone: rule('grain', 24, 3.5e6, 18e9), granite: { ...rule('grain', 60, 8e6, 45e9), flex: 13e6 }, brick: { ...rule('brick', 15, 2.2e6, 12e9, 0.07), flex: 4e6 }, clay: rule('grain', 14, 2.5e6, 12e9, 0.06),
  fibrecem: rule('grain', 60, 4e6, 10e9, 0.08, 1, 0.1), gypsum: rule('grain', 60, 0.9e6, 2e9, 0.08, 1, 0.12), studwall: rule('grain', 90, 0.1e6, 0.3e9, 0.11, 1, 0.2), castiron: rule('grain', 260, 90e6, 90e9, 0.1),
  ceramic: rule('grain', 12, 12e6, 60e9, 0.07), glass: rule('dice', 22, 30e6, 60e9, 0.05), float: rule('glass', 7, 22e6, 60e9, 0.10), acrylic: rule('plastic', 60, 25e6, 3e9, 0.12), pvc: rule('plastic', 260, 20e6, 2.5e9, 0.12), gfrp: rule('plastic', 400, 40e6, 5e9, 0.12, 2, 0.1), cfrp: rule('plastic', 500, 60e6, 8e9, 0.1, 2, 0.05), wpc: rule('plastic', 160, 9e6, 2e9, 0.1, 2),
  timber: rule('wood', 320, 4e6, 0.45e9, 0.05, 6), oak: rule('wood', 480, 6e6, 0.9e9, 0.05, 6), glulam: rule('wood', 320, 4e6, 0.45e9, 0.06, 6), lvl: rule('wood', 380, 5e6, 0.5e9, 0.06, 5), bamboo: rule('wood', 500, 6e6, 0.8e9, 0.04, 9),
  plywood: rule('layers', 300, 6e6, 0.6e9, 0.1, 2, 0.1), softply: rule('layers', 220, 4.5e6, 0.45e9, 0.1, 2, 0.1),
  clt: rule('layers', 260, 2.1e6, 0.45e9, 0.13, 3, 0.12), clt_render: rule('layers', 260, 2.1e6, 0.45e9, 0.13, 3, 0.12), clt_brick: rule('layers', 260, 2.1e6, 0.45e9, 0.13, 3, 0.12), clt_clad: rule('layers', 260, 2.1e6, 0.45e9, 0.13, 3, 0.12), clt_tiles: rule('layers', 260, 2.1e6, 0.45e9, 0.13, 3, 0.12),
  osb: rule('flakes', 180, 3.6e6, 0.5e9, 0.1, 1.4, 0.06), chipboard: rule('flakes', 90, 3e6, 0.5e9, 0.1), mdf: rule('flakes', 140, 4e6, 0.6e9, 0.11), hardboard: rule('flakes', 160, 6e6, 0.9e9, 0.09), xps: rule('foam', 120, 0.25e6, 0.02e9, 0.12),
};

// ---------- solids ----------
export const cellOf = (s: Solid, zone = s): Cell => { const w = weigh(s); return { s, vol: w.vol, c: w.c, I: w.I, zone }; };
// a round bar or drum standing along y, with n flat sides: tags 0 top, 1 bottom, 2 + i the sides
export function post(r: number, h: number, n = 14): Solid {
  const v: Vec3[] = [], f: number[][] = [], tag = [0, 1], up: number[] = [], dn: number[] = [];
  for (const y of [-h / 2, h / 2]) for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; v.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  for (let i = 0; i < n; i++) { up.push(2 * n - 1 - i); dn.push(i); } f.push(up, dn);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; f.push([i, n + i, n + j, j]); tag.push(2 + i); }
  return { v, f, tag };
}
export function extent(s: Solid): { lo: Vec3; hi: Vec3 } {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of s.v) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } return { lo, hi };
}
let crackId = CRACK;                       // every crack in every part gets a number of its own

// Cut a solid up between a set of points: each piece is the part of it nearer to its own point than to any other. `k` stretches the
// measure of "near" along each axis: 1/3 along x makes pieces three times as long that way.
export function carve(base: Solid, seeds: Vec3[], k: Vec3): Solid[] {
  const n = seeds.length, q = seeds.map((p): Vec3 => [p[0] * k[0], p[1] * k[1], p[2] * k[2]]), ids = new Map<number, number>(), out: Solid[] = [];
  const id = (i: number, j: number) => { const key = i < j ? i * n + j : j * n + i; let t = ids.get(key); if (!t) ids.set(key, t = ++crackId); return t; };
  const reach = (s: Solid, a: Vec3) => { let r = 0; for (const p of s.v) r = Math.max(r, (p[0] * k[0] - a[0]) ** 2 + (p[1] * k[1] - a[1]) ** 2 + (p[2] * k[2] - a[2]) ** 2); return Math.sqrt(r); };
  for (let i = 0; i < n; i++) {
    const a = q[i], near: [number, number][] = []; for (let j = 0; j < n; j++) if (j !== i) near.push([Math.hypot(q[j][0] - a[0], q[j][1] - a[1], q[j][2] - a[2]), j]);
    near.sort((x, y) => x[0] - y[0]); let s: Solid | null = base, R = reach(base, a);
    for (const [d, j] of near) {
      if (d / 2 > R || d < 1e-6) { if (d < 1e-6) continue; break; }
      const b = q[j], m: Vec3 = [(b[0] - a[0]) * k[0], (b[1] - a[1]) * k[1], (b[2] - a[2]) * k[2]], l = len(m), c = cut(s as Solid, scale(m, 1 / l), (dot(b, b) - dot(a, a)) / 2 / l, id(i, j));
      if (!c) { s = null; break; } if (c !== s) { s = c; R = reach(s, a); }
    }
    if (s) out.push(s);
  }
  return out;
}

// The same for a part made of several solids: the pattern is drawn over all of it, and each solid cut along it.
const around = (list: Solid[]): Solid => { const e = extent(list[0]); for (const s of list) { const f = extent(s); for (let k = 0; k < 3; k++) { e.lo[k] = Math.min(e.lo[k], f.lo[k]); e.hi[k] = Math.max(e.hi[k], f.hi[k]); } } return box([(e.hi[0] - e.lo[0]) / 2, (e.hi[1] - e.lo[1]) / 2, (e.hi[2] - e.lo[2]) / 2], [(e.hi[0] + e.lo[0]) / 2, (e.hi[1] + e.lo[1]) / 2, (e.hi[2] + e.lo[2]) / 2]); };
function within(base: Solid, zone: Solid): Solid | null {
  let s: Solid | null = base; for (let q = 0; q < zone.f.length && s; q++) if (zone.tag[q] >= CRACK) { const n = faceNormal(zone, zone.f[q]); s = cut(s, n, dot(n, zone.v[zone.f[q][0]]), zone.tag[q]); } return s;
}
export function divide(bases: Solid[], seeds: Vec3[], k: Vec3, zone?: Solid): Cell[] {
  if (bases.length === 1 && !zone) return carve(bases[0], seeds, k).map((s) => cellOf(s)).filter((c) => c.vol > 1e-9);
  const out: Cell[] = []; for (const z of carve(zone ?? around(bases), seeds, k)) for (const b of bases) { const s = within(b, z); if (!s) continue; const c = cellOf(s, z); if (c.vol > 1e-10) out.push(c); } return out;
}
// ---- parts that are not one convex solid: the shell of a pipe, a gutter or a curved tile, as strips side by side along x from x0 to x1
export function shell(outer: number[][], holes: number[][][], x0: number, x1: number, most = 8): Solid[] {
  const pairs: [number[], number[]][] = [];
  if (holes.length) {                                        // a tube: strips between the outside and the bore
    const ang = (p: number[]) => Math.atan2(p[1], p[0]), n = most, near = (list: number[][], a: number) => list.reduce((b, p) => (Math.abs(Math.atan2(Math.sin(ang(p) - a), Math.cos(ang(p) - a))) < Math.abs(Math.atan2(Math.sin(ang(b) - a), Math.cos(ang(b) - a))) ? p : b));
    for (let i = 0; i <= n; i++) { const a = -Math.PI + (i % n) * 2 * Math.PI / n; pairs.push([near(outer, a), near(holes[0], a)]); }
  } else {                                                   // an open curve: its outline runs along one side and back along the other
    const h = Math.floor(outer.length / 2), step = Math.max(1, Math.ceil((h - 1) / most)); for (let i = 0; i < h - 1; i += step) pairs.push([outer[i], outer[outer.length - 1 - i]]); pairs.push([outer[h - 1], outer[outer.length - h]]);
  }
  const seams = pairs.map(() => ++crackId); if (holes.length) seams[seams.length - 1] = seams[0]; const out: Solid[] = [];
  for (let i = 0; i + 1 < pairs.length; i++) {
    let q = [pairs[i][0], pairs[i + 1][0], pairs[i + 1][1], pairs[i][1]], t = [2, seams[i + 1], 3, seams[i]]; let A = 0; for (let k = 0; k < 4; k++) { const a = q[k], b = q[(k + 1) % 4]; A += a[0] * b[1] - a[1] * b[0]; }
    if (Math.abs(A) < 1e-9) continue; if (A < 0) { q = [q[0], q[3], q[2], q[1]]; t = [t[3], t[2], t[1], t[0]]; }
    const s = prism(q, x0, x1); s.tag = [0, 1, ...t]; if (!holes.length && i === 0) s.tag = s.tag.map((x) => (x === seams[0] ? 2 : x)); if (!holes.length && i + 2 === pairs.length) s.tag = s.tag.map((x) => (x === seams[i + 1] ? 2 : x)); out.push(s);
  }
  return out;
}
// A patch of roof tiles: every tile a piece of its own, `nz` across and as many up the slope as fit at `pitch`.
export function tiling(outer: number[][], x0: number, x1: number, nz: number, pitch: number): Cell[] {
  const nx = Math.max(1, Math.round((x1 - x0) / pitch)), zs = outer.map((p) => p[1]), ys = outer.map((p) => p[0]), z0 = Math.min(...zs), z1 = Math.max(...zs), y0 = Math.min(...ys), y1 = Math.max(...ys), out: Cell[] = [], xi = Array.from({ length: nx + 1 }, () => ++crackId), zi = Array.from({ length: nz + 1 }, () => ++crackId);
  for (let j = 0; j < nz; j++) {
    const a = z0 + (z1 - z0) * j / nz, b = z0 + (z1 - z0) * (j + 1) / nz, pts: P2[] = []; for (let i = 0; i < outer.length; i++) { const p = outer[i], q = outer[(i + 1) % outer.length]; if (p[1] >= a && p[1] <= b) pts.push([p[0], p[1]]); for (const z of [a, b]) if ((p[1] - z) * (q[1] - z) < 0) pts.push([p[0] + (q[0] - p[0]) * (z - p[1]) / (q[1] - p[1]), z]); }
    const h = hullOf(pts); if (h.length < 3) continue;
    for (let i = 0; i < nx; i++) {
      const xa = x0 + (x1 - x0) * i / nx, xb = x0 + (x1 - x0) * (i + 1) / nx, s = prism(h, xa, xb), z = box([(xb - xa) / 2, (y1 - y0) / 2 + 0.01, (b - a) / 2], [(xa + xb) / 2, (y0 + y1) / 2, (a + b) / 2]); s.tag = [i === nx - 1 ? 0 : xi[i + 1], i ? xi[i] : 1, ...h.map((p, k) => { const q = h[(k + 1) % h.length]; return Math.abs(p[1] - a) + Math.abs(q[1] - a) < 1e-6 && j ? zi[j] : Math.abs(p[1] - b) + Math.abs(q[1] - b) < 1e-6 && j < nz - 1 ? zi[j + 1] : 2; })];
      z.tag = [i === nx - 1 ? 0 : xi[i + 1], i ? xi[i] : 1, 2, 3, j === nz - 1 ? 4 : zi[j + 1], j ? zi[j] : 5]; out.push(cellOf(s, z));
    }
  }
  return out;
}

// ---------- bonds ----------
type P2 = [number, number];
const area2 = (p: P2[]) => { let A = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; A += a[0] * b[1] - a[1] * b[0]; } return A / 2; };
function clip2(poly: P2[], by: P2[]): P2[] {                 // both anticlockwise and convex
  let p = poly;
  for (let i = 0; i < by.length && p.length; i++) {
    const a = by[i], b = by[(i + 1) % by.length], ex = b[0] - a[0], ey = b[1] - a[1], out: P2[] = [];
    for (let j = 0; j < p.length; j++) { const c = p[j], d = p[(j + 1) % p.length], x = ex * (c[1] - a[1]) - ey * (c[0] - a[0]), y = ex * (d[1] - a[1]) - ey * (d[0] - a[0]); if (x >= 0) out.push(c); if ((x >= 0) !== (y >= 0)) { const t = x / (x - y); out.push([c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]); } }
    p = out;
  }
  return p;
}
const second = (pts: Vec3[], c: Vec3): number[] => {         // xx, yy, zz, xy, yz, zx about c
  const S = [0, 0, 0, 0, 0, 0], a = sub(pts[0], c);
  for (let i = 1; i + 1 < pts.length; i++) {
    const b = sub(pts[i], c), d = sub(pts[i + 1], c), w = len(cross(sub(b, a), sub(d, a))) / 2 / 12, t = [a[0] + b[0] + d[0], a[1] + b[1] + d[1], a[2] + b[2] + d[2]];
    const q = (i2: number, j: number) => w * (a[i2] * a[j] + b[i2] * b[j] + d[i2] * d[j] + t[i2] * t[j]); S[0] += q(0, 0); S[1] += q(1, 1); S[2] += q(2, 2); S[3] += q(0, 1); S[4] += q(1, 2); S[5] += q(2, 0);
  }
  return S;
};
// Which cells share a face, and how much of it. Faces carry the number of the crack that made them, so only the two sides of the same crack are compared.
export function bond(cells: Cell[], strength: (a: number, b: number, tag: number) => number = () => 1): Bond[] {
  interface Side { i: number; f: number[]; A: number; c: Vec3; n: Vec3; r: number }
  const by = new Map<number, Side[]>(), out: Bond[] = [];
  cells.forEach((q, i) => q.s.f.forEach((f, j) => {
    const t = q.s.tag[j]; if (t < CRACK) return; const v = q.s.v, w = faceArea(q.s, f); if (w.A < 1e-7) return; let r = 0; for (const k of f) r = Math.max(r, len(sub(v[k], w.c)));
    const side: Side = { i, f, A: w.A, c: w.c, n: faceNormal(q.s, f), r }, l = by.get(t); if (l) l.push(side); else by.set(t, [side]);
  }));
  by.forEach((list, tag) => {
    for (let x = 0; x < list.length; x++) for (let y = 0; y < x; y++) {
      const p = list[x], q = list[y]; if (p.i === q.i || dot(p.n, q.n) > -0.9 || len(sub(p.c, q.c)) > p.r + q.r) continue;
      const A = cells[p.i].s, B = cells[q.i].s, f = p.f, na = p.n; let pts: Vec3[], c: Vec3, area: number;
      if (Math.abs(p.A - q.A) < 0.02 * p.A && len(sub(p.c, q.c)) < 1e-3) { pts = f.map((k) => A.v[k]); c = p.c; area = p.A; }      // the two sides of a fresh crack match
      else {
        const t = unit(sub(A.v[f[1]], A.v[f[0]])), s = cross(na, t), o = A.v[f[0]], flat = (v: Vec3): P2 => { const d = sub(v, o); return [dot(d, t), dot(d, s)]; };
        const poly = clip2(f.map((k) => flat(A.v[k])), q.f.map((k) => flat(B.v[k])).reverse()); if (poly.length < 3) continue; area = area2(poly); if (area < 1e-6) continue;
        let cx = 0, cy = 0; for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length], w = a[0] * b[1] - a[1] * b[0]; cx += (a[0] + b[0]) * w; cy += (a[1] + b[1]) * w; }
        const up = (u: number, v: number): Vec3 => [o[0] + t[0] * u + s[0] * v, o[1] + t[1] * u + s[1] * v, o[2] + t[2] * u + s[2] * v]; pts = poly.map(([u, v]) => up(u, v)); c = up(cx / (6 * area), cy / (6 * area));
      }
      out.push({ a: p.i, b: q.i, A: area, c, n: na, S: second(pts, c), pts, k: strength(p.i, q.i, tag), k0: strength(p.i, q.i, tag), tag, fast: cells[p.i].zone === cells[q.i].zone });
    }
  });
  return out;
}
// which cells still hang together: a list of groups of cell numbers, biggest first
export function groups(cells: Cell[], bonds: Bond[]): number[][] {
  const up = cells.map((_, i) => i), top = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (const b of bonds) if (b.k > 0) up[top(b.a)] = top(b.b);
  const g = new Map<number, number[]>(); cells.forEach((_, i) => { const t = top(i), l = g.get(t); if (l) l.push(i); else g.set(t, [i]); });
  const vol = (l: number[]) => l.reduce((a, i) => a + cells[i].vol, 0); return Array.from(g.values()).sort((a, b) => vol(b) - vol(a));
}

// ---------- where the pieces are ----------
export interface Blow { P: Vec3; n: Vec3; r: number; x: number }          // where it was hit (in its own frame), which way the push goes, how big a patch, and how far past what it can take
const axes = [0, 1, 2] as const;
export const thinAxis = (e: Vec3) => (e[0] <= e[1] && e[0] <= e[2] ? 0 : e[1] <= e[2] ? 1 : 2);
// is it a sheet, a slab or a wall, rather than a beam or a lump? (half sizes)
export function isPlate(e: Vec3): boolean { const s = [...e].sort((a, b) => a - b); return s[0] < 0.36 * s[1] && s[1] >= 0.15 && s[2] < 5.2 * s[1]; }

// Rings of points round the blow, each further out and further apart than the last: the cracks between them run outwards and round.
export function ringSeeds(e: { lo: Vec3; hi: Vec3 }, blow: Blow, size: number, grain: number, grow: number, max: number, rand: () => number): { seeds: Vec3[]; k: Vec3 } {
  const h: Vec3 = [e.hi[0] - e.lo[0], e.hi[1] - e.lo[1], e.hi[2] - e.lo[2]], thin = thinAxis(h), [u, v] = axes.filter((a) => a !== thin), gu = u === 0 ? grain : 1, gv = 1, seeds: Vec3[] = [], P = blow.P.map((x, i) => clamp(x, e.lo[i], e.hi[i])) as Vec3;
  const put = (x: number, y: number, depth = 0.5, tilt = 0.25) => {
    const p: Vec3 = [0, 0, 0]; p[u] = P[u] + x * gu; p[v] = P[v] + y * gv; p[thin] = e.lo[thin] + h[thin] * (depth + (rand() - 0.5) * tilt); const m = 0.25 * size;
    if (p[u] > e.lo[u] - m && p[u] < e.hi[u] + m && p[v] > e.lo[v] - m && p[v] < e.hi[v] + m) seeds.push(p);
  };
  const deep = h[thin] > 0.09 && h[thin] > 0.8 * size, one = (x: number, y: number, core: boolean) => { if (core && deep) { put(x, y, 0.24, 0.12); put(x + (rand() - 0.5) * size * 0.8, y + (rand() - 0.5) * size * 0.8, 0.76, 0.12); } else put(x, y); };
  let rho = 0, a0 = rand() * 6.28; one((rand() - 0.5) * size * 0.3, (rand() - 0.5) * size * 0.3, true); const far = Math.max(h[u] / gu, h[v]) * 1.5;
  for (let ring = 1; ring < 14 && rho < far && seeds.length < max; ring++) {
    const s = size + grow * rho; rho += s * (ring === 1 ? 0.95 : 1); const n = clamp(Math.round(2 * Math.PI * rho / (1.25 * (size + grow * rho))), 5, 14); a0 += Math.PI / n + (rand() - 0.5) * 0.5;
    for (let i = 0; i < n; i++) { const a = a0 + (i + (rand() - 0.5) * 0.55) * 2 * Math.PI / n, r = rho * (1 + (rand() - 0.5) * 0.34); one(r * Math.cos(a), r * Math.sin(a), ring === 1); }
  }
  const k: Vec3 = [1, 1, 1]; k[u] = 1 / gu; k[thin] = 0.75; return { seeds: seeds.slice(0, max), k };
}
// Points inside a lump, crowding towards where it was struck the harder it was struck.
export function lumpSeeds(s: Solid, blow: Blow, n: number, rand: () => number): Vec3[] {
  const e = extent(s), c = weigh(s).c, seeds: Vec3[] = [], pull = clamp(0.25 + 0.12 * Math.log(Math.max(1, blow.x)) * 2, 0.2, 0.75); let gap = 0.62 * Math.cbrt((e.hi[0] - e.lo[0]) * (e.hi[1] - e.lo[1]) * (e.hi[2] - e.lo[2]) / n);
  for (let tries = 0; seeds.length < n && tries < n * 30; tries++) {
    const p = axes.map((i) => e.lo[i] + (e.hi[i] - e.lo[i]) * rand()) as Vec3, t = pull * rand(); for (let i = 0; i < 3; i++) p[i] = p[i] + (blow.P[i] - p[i]) * t; for (let i = 0; i < 3; i++) p[i] += (c[i] - p[i]) * 0.06;
    const near = Math.hypot(p[0] - blow.P[0], p[1] - blow.P[1], p[2] - blow.P[2]) / Math.max(1e-6, Math.hypot(e.hi[0] - e.lo[0], e.hi[1] - e.lo[1], e.hi[2] - e.lo[2]));
    if (seeds.every((q) => len(sub(p, q)) > gap * (0.45 + 0.9 * near))) seeds.push(p); else if (tries % n === n - 1) gap *= 0.85;
  }
  return seeds;
}
// A cube squeezed past its strength fails in two cones, top and bottom, with the sides bursting off round them.
export function squashSeeds(s: Solid, up: Vec3, rand: () => number): Vec3[] {
  const e = extent(s), c: Vec3 = [(e.lo[0] + e.hi[0]) / 2, (e.lo[1] + e.hi[1]) / 2, (e.lo[2] + e.hi[2]) / 2], h: Vec3 = [(e.hi[0] - e.lo[0]) / 2, (e.hi[1] - e.lo[1]) / 2, (e.hi[2] - e.lo[2]) / 2], ax = Math.abs(up[0]) > 0.7 ? 0 : Math.abs(up[1]) > 0.7 ? 1 : 2, [u, v] = axes.filter((a) => a !== ax), out: Vec3[] = [];
  const put = (a: number, b: number, d: number) => { const p: Vec3 = [0, 0, 0]; p[ax] = c[ax] + d * h[ax]; p[u] = c[u] + a * h[u]; p[v] = c[v] + b * h[v]; out.push(p); }, j = () => (rand() - 0.5) * 0.22;
  put(j(), j(), 0.55); put(j(), j(), -0.55); const n = 4 + Math.round(rand() * 2), a0 = rand() * 6.28; for (let i = 0; i < n; i++) { const a = a0 + i * 2 * Math.PI / n; put(0.86 * Math.cos(a) + j(), 0.86 * Math.sin(a) + j(), j() * 2); } return out;
}
// A wall of bricks or blocks: every course a row of units, the next one shifted by half. Close to the blow each unit is a piece of its own;
// further off runs of them stay in one. The joints between them are weaker than the units.
export interface Masonry { l: number; h: number; run: number }                                        // one unit with its joint, and how many stay together away from the blow
export function courses(e: Vec3, blow: Blow, m: Masonry, near: number, rand: () => number): Solid[] {
  const rows = Math.max(1, Math.round(2 * e[1] / m.h)), hh = 2 * e[1] / rows, out: Solid[] = [], bed = Array.from({ length: rows + 1 }, () => ++crackId);
  for (let r = 0; r < rows; r++) {
    const y0 = -e[1] + r * hh, joints: number[] = [-e[0]]; for (let x = -e[0] + (r % 2 ? m.l / 2 : m.l); x < e[0] - 0.02; x += m.l) joints.push(x); joints.push(e[0]);
    const cuts = [0], dy = Math.max(0, Math.abs(y0 + hh / 2 - blow.P[1]) - hh / 2); let since = 0;
    for (let i = 1; i < joints.length - 1; i++) { since++; const d = Math.hypot(joints[i] - blow.P[0], dy); if (d < near || since >= (d < 2 * near ? 2 : m.run + Math.floor(rand() * 2))) { cuts.push(i); since = 0; } } cuts.push(joints.length - 1);
    let left = 1;
    for (let i = 0; i + 1 < cuts.length; i++) {
      const x0 = joints[cuts[i]], x1 = joints[cuts[i + 1]], s = box([(x1 - x0) / 2, hh / 2, e[2]], [(x0 + x1) / 2, y0 + hh / 2, 0]), end = i + 2 === cuts.length, right = end ? 0 : ++crackId;
      s.tag = [end ? 0 : right, i ? left : 1, r === rows - 1 ? 2 : bed[r + 1], r ? bed[r] : 3, 4, 5]; left = right; out.push(s);
    }
  }
  return out;
}

// ---------- sections through what is left ----------
// Up to `n` straight cuts across each way it is long, as beam theory needs them: the area of bond across each, where its middle is, and
// how that area is spread (which is what resists bending).
export function sections(cells: Cell[], bonds: Bond[], ways: Vec3[], n: number): Cut[] {
  const out: Cut[] = [], live = bonds.filter((b) => b.k > 0); if (cells.length < 2 || !live.length) return out;
  for (const ax of ways) {
    const at = live.map((b) => dot(b.c, ax)).sort((a, b) => a - b), taken: number[] = []; let lo = Infinity, hi = -Infinity; for (const c of cells) { const x = dot(c.c, ax); lo = Math.min(lo, x); hi = Math.max(hi, x); }
    for (let i = 0; i < n; i++) { const x = at[Math.floor((i + 0.5) / n * at.length)]; if (x > lo + 1e-4 && x < hi - 1e-4 && taken.every((t) => Math.abs(t - x) > 0.04 * (hi - lo))) taken.push(x); }
    for (const x of taken) { const c = section(cells, live, ax, x); if (c) out.push(c); }
  }
  return out;
}
export function section(cells: Cell[], live: Bond[], ax: Vec3, at: number): Cut | null {
  const near = Uint8Array.from(cells, (c) => (dot(c.c, ax) < at ? 1 : 0)), over = live.filter((b) => near[b.a] !== near[b.b]); if (!over.length) return null;
  let A = 0, m = 0; const c: Vec3 = [0, 0, 0], mc: Vec3 = [0, 0, 0]; for (const b of over) { const w = Math.abs(dot(b.n, ax)) * b.A * b.k + 1e-9; A += w; for (let i = 0; i < 3; i++) c[i] += w * b.c[i]; } for (let i = 0; i < 3; i++) c[i] /= A;
  cells.forEach((q, i) => { if (near[i]) { const w = q.vol * (q.rho ?? 1); m += w; for (let k = 0; k < 3; k++) mc[k] += w * q.c[k]; } }); for (let k = 0; k < 3; k++) mc[k] /= m || 1;
  const J = [0, 0, 0, 0, 0, 0, 0, 0, 0]; cells.forEach((q, i) => { if (!near[i]) return; const d = sub(q.c, mc), d2 = dot(d, d); for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) J[3 * r + s] += (q.rho ?? 1) * (q.I[3 * r + s] + q.vol * ((r === s ? d2 : 0) - d[r] * d[s])); });
  const t1 = unit(Math.abs(ax[1]) < 0.8 ? cross([0, 1, 0], ax) : cross([0, 0, 1], ax)), t2 = cross(ax, t1); let q11 = 0, q12 = 0, q22 = 0, k = 0; const pts: [number, number][] = [];
  const on = (S: number[], a: Vec3, b: Vec3) => a[0] * (S[0] * b[0] + S[3] * b[1] + S[5] * b[2]) + a[1] * (S[3] * b[0] + S[1] * b[1] + S[4] * b[2]) + a[2] * (S[5] * b[0] + S[4] * b[1] + S[2] * b[2]);
  for (const b of over) { const f = Math.abs(dot(b.n, ax)) * b.k + 1e-9 / b.A, d = sub(b.c, c), u = dot(d, t1), v = dot(d, t2), w = f * b.A; q11 += f * on(b.S, t1, t1) + w * u * u; q12 += f * on(b.S, t1, t2) + w * u * v; q22 += f * on(b.S, t2, t2) + w * v * v; k += b.A; for (const p of b.pts) { const e = sub(p, c); pts.push([dot(e, t1), dot(e, t2)]); } }
  return { ax, at, near, m, mc, J, A, c, t1, t2, Q: [q11, q12, q22], pts: outline(pts), k: A / k, bonds: over, hot: 0, u: 0, s: 0, how: 0 };
}
// The same for a part that has not cracked anywhere yet: a plain box, cut at a few places across each way it is long. (half sizes)
export function boxCuts(h: Vec3): Cut[] {
  const out: Cut[] = [];
  for (const a of axes) {
    const [u, v] = axes.filter((x) => x !== a); if (h[a] < 2.2 * Math.min(h[u], h[v])) continue; const ax: Vec3 = [0, 0, 0], t1: Vec3 = [0, 0, 0]; ax[a] = 1; t1[u] = 1; const t2 = cross(ax, t1), A = 4 * h[u] * h[v];
    for (const f of [-0.5, -0.2, 0.2, 0.5]) {
      const at = f * h[a], l = h[a] + at, m = A * l, c: Vec3 = [0, 0, 0], mc: Vec3 = [0, 0, 0]; c[a] = at; mc[a] = (at - h[a]) / 2; const J = [0, 0, 0, 0, 0, 0, 0, 0, 0], d2: Vec3 = [0, 0, 0]; d2[a] = l * l; d2[u] = 4 * h[u] * h[u]; d2[v] = 4 * h[v] * h[v];
      for (const i of axes) J[4 * i] = m * (d2[0] + d2[1] + d2[2] - d2[i]) / 12;
      out.push({ ax, at, near: new Uint8Array(0), m, mc, J, A, c, t1, t2, Q: [A * h[u] * h[u] / 3, 0, A * h[v] * h[v] / 3], pts: [[-h[u], -h[v]], [h[u], -h[v]], [h[u], h[v]], [-h[u], h[v]]], k: 1, bonds: [], hot: 0, u: 0, s: 0, how: 0 });
    }
  }
  return out;
}
const outline = (p: P2[]) => (p.length < 6 ? p : hullOf(p));     // only the outermost points can be the most stressed
function hullOf(p: P2[]): P2[] {
  const q = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), t = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (l: P2[]) => { const h: P2[] = []; for (const x of l) { while (h.length > 1 && t(h[h.length - 2], h[h.length - 1], x) <= 1e-9) h.pop(); h.push(x); } h.pop(); return h; }; return [...half(q), ...half(q.reverse())];
}
// The stress across a cut, from the force and the moment (about its middle) that the near side is loaded with: the greatest pull, the greatest push, the shear.
export function across(c: Cut, F: Vec3, M: Vec3): { pull: number; press: number; shear: number } {
  const N = -dot(F, c.ax), m1 = -dot(M, c.t1), m2 = -dot(M, c.t2), [a, b, d] = c.Q, D = a * d - b * b || 1e-30, p = -m2, q = m1, x = (p * d - q * b) / D, y = (a * q - b * p) / D, n0 = N / c.A; let pull = 0, press = 0;
  for (const [u, v] of c.pts) { const s = n0 + x * u + y * v; if (s > pull) pull = s; if (-s > press) press = -s; }
  const s: Vec3 = [F[0] + c.ax[0] * N, F[1] + c.ax[1] * N, F[2] + c.ax[2] * N]; return { pull, press, shear: 1.2 * len(s) / c.A };
}

// ---------- a blow ----------
// What a blow does to a part: the cells it leaves, and which bonds between them are gone. `room`: how many pieces there is room for.
export interface Broken { cells: Cell[]; bonds: Bond[] }
export function strike(bases: Solid[], r: Rule, blow: Blow, room: number, seed: number, wall: Masonry | null = null, tiles: Cell[] | null = null): Broken {
  const rand = rng(seed), frame = bases.length === 1 ? bases[0] : around(bases), e = extent(frame), half: Vec3 = [(e.hi[0] - e.lo[0]) / 2, (e.hi[1] - e.lo[1]) / 2, (e.hi[2] - e.lo[2]) / 2], h = Math.min(half[0], half[1], half[2]) * 2;
  if (tiles) {                                               // tiles lie side by side: those that are hit go, and the rest stay where they are nailed
    const bonds = bond(tiles, () => 0.05), core = blow.r + 0.09 + 0.05 * Math.sqrt(blow.x); loosen(bonds, blow, core, core * 1.5, 0, rand); return { cells: tiles, bonds };
  }
  if (wall) {
    const core = Math.min(1.2, 0.9 * blow.r + 0.05 + 0.09 * Math.sqrt(blow.x)), cells = courses(half, blow, wall, core * 1.15, rand).map((s) => cellOf(s)), bonds = bond(cells, () => MORTAR);
    loosen(bonds, blow, core, core * 1.8 + 0.1, 0, rand); return { cells, bonds };
  }
  const hard = Math.log2(Math.max(1, blow.x));
  if (isPlate(half)) {
    const dice = r.way === 'dice', size = clamp(Math.max(r.size, 0.9 * h, 0.55 * blow.r) * (1.25 - 0.13 * hard), 0.35 * r.size, 0.5) * (dice ? 1.6 : 1), want = clamp(Math.round(16 + 7 * hard), 6, Math.max(6, Math.min(44, room)));
    const { seeds, k } = ringSeeds(e, blow, size, r.grain, dice ? 0.12 : 0.46, want, rand), cells = divide(bases, seeds, k), bonds = bond(cells);
    const core = dice ? 1e3 : blow.r + h * 0.5 + size * (0.55 + 0.35 * hard); loosen(bonds, blow, core, core * (1.5 + 0.4 * hard), r.tie, rand, r.grain); return { cells, bonds };
  }
  const n = clamp(Math.round(2 + 2.6 * (blow.x - 1) ** 0.62), 2, Math.max(2, Math.min(18, room))), cells = divide(bases, lumpSeeds(frame, blow, n, rand), [1 / Math.sqrt(r.grain), 1, 1]), bonds = bond(cells); for (const b of bonds) if (!b.fast) b.k = 0; return { cells, bonds };
}
export const MORTAR = 0.14;                                  // a mortar joint against the brick: about 0.5 MPa in bending against 4
// Bonds within `core` of the blow are gone; from there out to `far` fewer and fewer have cracked, and those that have hold on by what bridges them.
export function loosen(bonds: Bond[], blow: Blow, core: number, far: number, tie: number, rand: () => number, grain = 1): number {
  let gone = 0; const n = blow.n;
  for (const b of bonds) {
    if (b.fast) continue; const d = sub(b.c, blow.P), a = dot(d, n), q: Vec3 = [(d[0] - a * n[0]) / Math.sqrt(grain), d[1] - a * n[1], d[2] - a * n[2]], r = len(q);
    if (r < core) { if (b.k > 0) gone += b.A; b.k = 0; } else if (r < far && rand() < 1 - (r - core) / (far - core)) { if (b.k > tie) gone += b.A; b.k = Math.min(b.k, tie); }
  }
  return gone;
}
