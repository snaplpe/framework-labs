// The tools of the trade for building out of catalogue parts: walls with openings, floors, roofs of every pitch, porches, chimneys, fences. The architect (architect.ts) draws with them,
// and so does the big building (tower.ts). Everything they put up is an ordinary part, standing where it would on site and near enough to its neighbours to be fixed to them.
import { SOLIDS, type SolidKind } from './parts.ts';
import type { Coat, Coats } from './coat.ts';
import type { Placed } from './prebuilt.ts';

export type V3 = [number, number, number];
export const UP: V3 = [0, 1, 0], X: V3 = [1, 0, 0], Z: V3 = [0, 0, 1], BACK: V3 = [0, 0, -1], LEFT: V3 = [-1, 0, 0];
/** T: how thick a wall panel is; S: how high the ground floor lies; F: how thick an upper floor is; M: the length of a brick, which every opening keeps to; R: how thick the roof is. */
export const T = 0.14, S = 0.2, F = 0.16, M = 0.24, R = 0.16;

export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
// the turn that takes a part's own axes (length, up, width) to the given directions
export function basis(ex: V3, ey: V3): Placed['quat'] {
  const ez = cross(ex, ey), m00 = ex[0], m11 = ey[1], m22 = ez[2], t = m00 + m11 + m22;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return { w: s / 4, x: (ey[2] - ez[1]) / s, y: (ez[0] - ex[2]) / s, z: (ex[1] - ey[0]) / s }; }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return { w: (ey[2] - ez[1]) / s, x: s / 4, y: (ey[0] + ex[1]) / s, z: (ez[0] + ex[2]) / s }; }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return { w: (ez[0] - ex[2]) / s, x: (ey[0] + ex[1]) / s, y: s / 4, z: (ez[1] + ey[2]) / s }; }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2; return { w: (ex[1] - ey[0]) / s, x: (ez[0] + ex[2]) / s, y: (ez[1] + ey[2]) / s, z: s / 4 };
}

/** The same seed always gives the same numbers. */
export function chance(seed: number) {
  let s = (seed * 2654435761) >>> 0; const r = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; for (let i = 0; i < 4; i++) r();
  return { r, pick: <A>(l: readonly A[]): A => l[Math.min(l.length - 1, Math.floor(r() * l.length))], odds: (p: number) => r() < p, from: (a: number, b: number) => a + (b - a) * r(), whole: (a: number, b: number) => a + Math.floor(r() * (b - a + 1)) };
}
export type Chance = ReturnType<typeof chance>;

/** What a wall is faced with, what is on it outside and in. */
export interface Skin { kind: 'wall_render' | 'wall_clad' | 'wall_brick' | 'core_wall'; out?: Coat; in?: Coat }
const GABLES = { wall_render: 'gable', wall_clad: 'gable_clad', wall_brick: 'gable_brick', core_wall: 'gable' } as const;
/** A box of walls: from x0 to x1 and z0 to z1 outside to outside, its foot at y0, H high. */
export interface Vol { x0: number; x1: number; z0: number; z1: number; y0: number; H: number }
export type Side = 'front' | 'back' | 'left' | 'right';
/** An opening: how far along the wall, how wide, how high up and how tall, and what stands in it. */
export interface Hole { s: number; w: number; y: number; h: number; kind?: SolidKind; coats?: Coats; lintel?: boolean; bare?: boolean }

export interface Roof {
  x0: number; x1: number; z0: number; z1: number; top: number;      // the walls it stands on, outside to outside, and how high they are
  pitch: number; eaves: number;                                     // in degrees; how far it hangs over in front, measured level
  cover: 'pantiles' | 'tiles' | 'metal' | 'corrugated'; coat?: Coat; ridge?: Coat; trim?: Coat;       // trim: the boards round its edges
  skin?: Skin; ends?: [boolean, boolean];                           // the gables; false where it runs into something higher
  verge?: number | [number, number];                                // how far it hangs over at the gables
  stacks?: { end: -1 | 1; z: number; half: number }[];              // chimneys standing against a gable: the roof is let in round them
  gutters?: boolean; gutter?: Coat; pipes?: [number, number][];     // where the rain goes down: which side, and where along it
  bays?: { x: number; w: number }[]; holes?: { x: number; w: number; a: number; b: number }[];
}

export class Works {
  parts: Placed[] = [];
  private o: V3; private q = 0; private open: { v: Vol; f: Side; h: Hole[] }[] = [];      // (what is open in which wall)
  constructor(at: V3) { this.o = at; }
  /** Work somewhere else for a while: from `o`, turned by so many quarter turns (one: what looked towards us looks right). */
  within(o: V3, q: number, f: () => void) { const was: [V3, number] = [this.o, this.q], t = this.turn(o); this.o = [this.o[0] + t[0], this.o[1] + t[1], this.o[2] + t[2]]; this.q = (this.q + q + 4) % 4; f(); [this.o, this.q] = was; }
  private turn(v: V3): V3 { return this.q === 0 ? v : this.q === 1 ? [v[2], v[1], -v[0]] : this.q === 2 ? [-v[0], v[1], -v[2]] : [-v[2], v[1], v[0]]; }
  put(kind: string, c: V3, ex: V3, ey: V3, more: Partial<Placed> = {}) { const t = this.turn(c); this.parts.push({ kind, pos: [this.o[0] + t[0], this.o[1] + t[1], this.o[2] + t[2]], quat: basis(this.turn(ex), this.turn(ey)), ...more }); }
  /** Something standing on its foot at (x, y, z), looking the way `face` points. */
  stand(kind: SolidKind, x: number, y: number, z: number, face: V3 = Z, more: Partial<Placed> = {}) { const d = SOLIDS[kind].dims, k = more.scale?.[1] ?? 1; this.put(kind, [x, y + d[1] * k / 2, z], cross(UP, face), UP, more); }
  /** Furniture and the like: it stands there, fixed to nothing. */
  loose(kind: SolidKind, x: number, y: number, z: number, face: V3 = Z, more: Partial<Placed> = {}) { this.stand(kind, x, y + 0.001, z, face, { loose: true, ...more }); }
  /** A bar, post or beam from a to b, `ey` the way its depth goes. */
  bar(kind: string, a: V3, b: V3, ey: V3, more: Partial<Placed> = {}) { const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]); this.put(kind, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [d[0] / l, d[1] / l, d[2] / l], ey, { L: l, ...more }); }

  // ---------- walls ----------
  /** The ground slab, cast in pieces no longer than a lorry. */
  /** The slab it all stands on, poured in lengths of five metres at most. joint: a gap left between them, so that each can settle by itself under a heavy building. */
  slab(x0: number, x1: number, z0: number, z1: number, y = 0, h = S, joint = 0) { const n = Math.ceil((x1 - x0) / 5.01), w = (x1 - x0) / n; for (let i = 0; i < n; i++) this.put('floor_slab', [x0 + w * (i + 0.5), y + h / 2, (z0 + z1) / 2], X, UP, { founded: true, scale: [(w - joint) / 4, h / 0.2, (z1 - z0) / 2.7] }); }
  frame(v: Vol, f: Side): { n: V3; len: number; at(s: number): [number, number] } {
    return f === 'front' ? { n: Z, len: v.x1 - v.x0, at: (s) => [v.x0 + s, v.z1 - T / 2] } : f === 'back' ? { n: BACK, len: v.x1 - v.x0, at: (s) => [v.x0 + s, v.z0 + T / 2] }
      : f === 'left' ? { n: LEFT, len: v.z1 - v.z0 - 2 * T, at: (s) => [v.x0 + T / 2, v.z0 + T + s] } : { n: X, len: v.z1 - v.z0 - 2 * T, at: (s) => [v.x1 - T / 2, v.z0 + T + s] };
  }
  /** One wall, foot to top, with its openings: whole panels between them, short ones under and over. */
  wall(v: Vol, f: Side, skin: Skin, holes: Hole[] = [], from = 0, to = Infinity) {
    this.open.push({ v, f, h: holes }); const w = this.frame(v, f), end = Math.min(to, w.len), groups: { a: number; b: number; l: Hole[] }[] = []; for (const h of holes.slice().sort((p, q) => p.s - q.s)) { const g = groups[groups.length - 1]; if (g && h.s < g.b - 0.001) { g.b = Math.max(g.b, h.s + h.w); g.l.push(h); } else groups.push({ a: h.s, b: h.s + h.w, l: [h] }); }
    let s = from; for (const { a, b, l } of groups) {                     // (openings over one another, wide or narrow, share a strip of wall)
      this.panels(w, skin, s, a, v.y0, v.y0 + v.H); let y = 0;
      for (const h of l.sort((p, q) => p.y - q.y)) { this.panels(w, skin, a, b, v.y0 + y, v.y0 + h.y, true); y = h.y + h.h + (h.lintel ? 0.15 : 0); this.panels(w, skin, a, h.s, v.y0 + h.y, v.y0 + y); this.panels(w, skin, h.s + h.w, b, v.y0 + h.y, v.y0 + y); if (h.kind) this.unit(w, h, v.y0); if (h.lintel) { const [x, z] = w.at(h.s + h.w / 2); this.put('stone_lintel', [x, v.y0 + y - 0.075, z], cross(UP, w.n), UP, { L: h.w - 0.002, scale: [1, 1, 0.7] }); } }
      this.panels(w, skin, a, b, v.y0 + y, v.y0 + v.H, true); s = b;
    }
    this.panels(w, skin, s, end, v.y0, v.y0 + v.H);
  }
  /** Panels from s0 to s1 along a wall and y0 to y1 up it. Boards and bricks run the way they should, so those always stand; a short rendered one over an opening lies across it, the way it is strongest. */
  panels(w: { n: V3; at(s: number): [number, number] }, skin: Skin, s0: number, s1: number, y0: number, y1: number, short = false) {
    if (s1 - s0 < 0.02 || y1 - y0 < 0.02) return; const coats: Coats = {}; if (skin.out) coats.face = skin.out; if (skin.in) coats.back = skin.in; const more = Object.keys(coats).length ? { coats } : {}, lie = short && skin.kind === 'wall_render' && s1 - s0 > y1 - y0, n = lie ? 1 : Math.ceil((s1 - s0 - 0.01) / 2.4);
    for (let i = 0, a = s0; i < n; i++) { const b = i === n - 1 ? s1 : s0 + Math.round((s1 - s0) * (i + 1) / n / M) * M, [x, z] = w.at((a + b) / 2), th = skin.kind === 'core_wall' ? T / 0.2 : 1; if (lie) this.put(skin.kind, [x, (y0 + y1) / 2, z], cross(UP, w.n), w.n, { L: b - a, scale: [1, th, (y1 - y0) / 1.2], ...more }); else this.put(skin.kind, [x, (y0 + y1) / 2, z], UP, w.n, { L: y1 - y0, scale: [1, th, (b - a) / 1.2], ...more }); a = b; }
  }
  /** What stands in an opening. */
  unit(w: { n: V3; at(s: number): [number, number] }, h: Hole, y0: number) { const d = SOLIDS[h.kind!].dims, [x, z] = w.at(h.s + h.w / 2); this.put(h.kind!, [x, y0 + h.y + h.h / 2, z], cross(UP, w.n), UP, { scale: [h.w / d[0], h.h / d[1], 1], ...(h.coats ? { coats: h.coats } : {}) }); }
  /** Is there nothing but wall from s0 to s1 along it and y0 to y1 up it (y: from the ground)? */
  bare(v: Vol, f: Side, s0: number, s1: number, y0: number, y1: number) { return s0 > -0.01 && s1 < this.frame(v, f).len + 0.01 && !this.open.some((o) => o.v === v && o.f === f && o.h.some((h) => h.kind !== undefined && h.s < s1 - 0.004 && h.s + h.w > s0 + 0.004 && v.y0 + h.y < y1 && v.y0 + h.y + h.h > y0)); }
  /** Something fixed to the outside of a wall: its middle at s, its foot at height y. Where there is no wall behind it it is left out. */
  onWall(v: Vol, f: Side, kind: SolidKind, s: number, y: number, more: Partial<Placed> = {}, sure = false): boolean {
    const w = this.frame(v, f), [x, z] = w.at(s), d = SOLIDS[kind].dims, k = more.scale ?? [1, 1, 1], half = d[0] * k[0] / 2; if (!sure && !this.bare(v, f, s - half, s + half, y, y + d[1] * k[1])) return false;
    this.put(kind, [x + w.n[0] * (T / 2 + d[2] * k[2] / 2 + 0.001), y + d[1] * k[1] / 2, z + w.n[2] * (T / 2 + d[2] * k[2] / 2 + 0.001)], cross(UP, w.n), UP, more); return true;
  }
  /** A lamp by a door: `off` from the middle of it, on whichever side there is wall for it. */
  lamp(v: Vol, f: Side, s: number, off: number, y: number, first: -1 | 1 = -1) { return this.onWall(v, f, 'wall_light', s + first * off, y) || this.onWall(v, f, 'wall_light', s - first * off, y); }
  /** A pair of shutters to every one of these windows, or to none of them: a house has them all along its front or not at all. */
  shutters(v: Vol, f: Side, windows: Hole[], coats: Coats): boolean {
    const w = 0.42, gap = 0.015, all = windows.flatMap((h) => [h.s - gap - w / 2, h.s + h.w + gap + w / 2].map((s) => ({ s, h }))); if (!all.length) return false;
    for (const { s, h } of all) if (!this.bare(v, f, s - w / 2, s + w / 2, v.y0 + h.y, v.y0 + h.y + h.h) || all.some((q) => q.s !== s && q.h !== h && Math.abs(q.s - s) < w + 0.03 && q.h.y < h.y + h.h && q.h.y + q.h.h > h.y)) return false;
    for (const { s, h } of all) this.onWall(v, f, 'shutter', s, v.y0 + h.y + 0.05, { scale: [1, (h.h - 0.1) / 1.2, 1], coats }, true); return true;
  }
  /** Boards up the four corners of a boarded house, one on each face. */
  corners(v: Vol, coat: Coat, which: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]], foot = 0.0) {
    const w = 0.145, t = 0.028, L = v.H - foot - 0.036, y = v.y0 + foot + L / 2, more = { L, coats: { face: coat } };
    for (const [a, b] of which) { const x = a < 0 ? v.x0 : v.x1, z = b < 0 ? v.z0 : v.z1; this.put('decking', [x - a * (w / 2 - t - 0.001), y, z + b * (t / 2 + 0.0015)], UP, [0, 0, b], more); this.put('decking', [x + a * (t / 2 + 0.0015), y, z - b * (w / 2 + 0.0005)], UP, [a, 0, 0], more); }
  }
  /** Brick from the ground to just over the floor, on the sides asked for, with gaps where there are doors and steps. */
  plinth(v: Vol, f: Side, gaps: [number, number][] = [], brick?: Coat) {
    const w = this.frame(v, f), side = f === 'left' || f === 'right', a0 = side ? -T : -0.047, a1 = side ? w.len + T : w.len + 0.047, L = gaps.slice().sort((a, b) => a[0] - b[0]); let s = a0; const run = (p: number, q: number) => { if (q - p < 0.08) return; const n = Math.ceil((q - p) / 4.2); for (let i = 0; i < n; i++) { const l = (q - p) / n, [x, z] = w.at(p + l * (i + 0.5)); this.put('plinth', [x + w.n[0] * (T / 2 + 0.0253), 0.1424, z + w.n[2] * (T / 2 + 0.0253)], cross(UP, w.n), UP, { founded: true, L: l - 0.002, ...(brick ? { coats: { face: brick } } : {}) }); } };
    for (const [p, q] of L) { run(s, p); s = q; } run(s, a1);
  }
  // ---------- floors ----------
  /** An upper floor of timber panels between the front and the back wall, its top at y. `well`: where the stairs come up. */
  floor(v: Vol, y: number, well?: { x0: number; x1: number; z0: number; z1: number }, coat?: Coat) {
    const xa = v.x0 + T + 0.001, xb = v.x1 - T - 0.001, za = v.z0 + T + 0.001, zb = v.z1 - T - 0.001, lay = (p: number, q: number, c: number, d: number) => { if (q - p > 0.05 && d - c > 0.05) this.put('clt', [(p + q) / 2, y - F / 2, (c + d) / 2], Z, UP, { L: d - c, scale: [1, F / 0.1, (q - p - 0.001) / 1.2], ...(coat ? { coats: { face: coat } } : {}) }); };
    const across = (p: number, q: number) => { const n = Math.max(1, Math.round((q - p) / 1.5)); for (let i = 0; i < n; i++) lay(p + (q - p) * i / n, p + (q - p) * (i + 1) / n, za, zb); };
    if (!well) { across(xa, xb); return; } across(xa, well.x0); lay(well.x0, well.x1, za, well.z0); lay(well.x0, well.x1, well.z1, zb); across(well.x1, xb);
  }
  /** A flight of stairs along the left wall and the floor it leads to, y the floor it starts from. Returns how far the stairs reach into the room. */
  flight(v: Vol, y: number, rise = 2.7, coat?: Coat): number { const x0 = v.x0 + T + 0.001, zc = v.z0 + T + 0.90 + 1.655; this.floor(v, y + rise, { x0, x1: x0 + 0.939, z0: zc - 1.652, z1: zc + 0.97 }, coat); this.stand('stairs', x0 + 0.4605, y, zc, Z); return x0 + 0.94; }
  /** A light wall inside, from a to b along x or z, with a door in it if wanted. */
  partition(a: [number, number], b: [number, number], y: number, h: number, door?: number, coat?: Coat) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), d: V3 = [(b[0] - a[0]) / L, 0, (b[1] - a[1]) / L], n = cross(d, UP), P = (s: number): [number, number] => [a[0] + d[0] * s, a[1] + d[2] * s], more = coat ? { coats: { face: coat } } : {}; const piece = (s0: number, s1: number, y0: number, y1: number) => { if (s1 - s0 < 0.05 || y1 - y0 < 0.05) return; const m = Math.ceil((s1 - s0) / 2.4); for (let i = 0; i < m; i++) { const l = (s1 - s0) / m, [x, z] = P(s0 + l * (i + 0.5)); this.put('partition', [x, y + (y0 + y1) / 2, z], UP, n, { L: y1 - y0, scale: [1, 1, l / 1.2], ...more }); } };
    if (door === undefined) { piece(0, L, 0, h); return; } piece(0, door - 0.42, 0, h); piece(door + 0.42, L, 0, h); piece(door - 0.42, door + 0.42, 2.04, h); const [x, z] = P(door); this.put('inner_door', [x, y + 1.02, z], d, UP);
  }

  // ---------- roofs ----------
  /** A pitched roof, its ridge along x. Panels lie on the walls and meet over the middle, tiles or sheets on them, boards round the edges, gutters under the eaves. */
  gabled(o: Roof) {
    const { x0, x1, z0, z1, top } = o, W = x1 - x0, D = z1 - z0, xc = (x0 + x1) / 2, zc = (z0 + z1) / 2, a = o.pitch * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), tan = Math.tan(a), rise = D / 2 * tan, len = (D / 2 + o.eaves) / c, mid = (D / 2 + o.eaves) / 2, ends = o.ends ?? [true, true], hang = typeof o.verge === 'object' ? o.verge : [o.verge ?? 0.25, o.verge ?? 0.25], out = [ends[0] ? hang[0] : 0, ends[1] ? hang[1] : 0], xa = x0 - out[0], xb = x1 + out[1], steep = o.pitch > 36, trim = o.trim ? { coats: { face: o.trim } } : {}, tiled = o.cover === 'tiles';
    const skin = o.skin; if (skin) for (const e of [0, 1]) if (ends[e]) { const coats: Coats = {}; if (skin.out) coats.face = skin.out; if (skin.in) coats.back = skin.in; this.put(GABLES[skin.kind], [e ? x1 - T / 2 : x0 + T / 2, top + rise / 3, zc], e ? X : LEFT, UP, { scale: [1, rise / 1.2, D / 4.8], ...(Object.keys(coats).length ? { coats } : {}) }); }
    for (const sg of [1, -1]) {
      const n: V3 = [0, c, sg * sn], down: V3 = [0, -sn, sg * c], on = (off: number, along = 0): [number, number] => [top + rise - mid * tan + n[1] * off + down[1] * along, zc + sg * mid + n[2] * off + down[2] * along];
      // a length of roof from a to b down the slope
      const strip = (kind: string, off: number, x: number, p: number, q: number, more: Partial<Placed> = {}) => { if (q - p < 0.05) return; const [y, z] = on(off, (p + q - len) / 2); this.put(kind, [x, y, z], down, n, { L: q - p, ...more }); };
      // where it is let in round a chimney: so far down the slope from the ridge
      const cuts = (e: number): [number, number][] => { let free: [number, number][] = [[0, len]]; for (const s of o.stacks ?? []) if (s.end === e) { const zr = sg * (s.z - zc), p = (zr - s.half - (R + 0.058) * sn - 0.006) / c, q = (zr + s.half + 0.022 * sn + 0.006) / c; free = free.flatMap(([u, v]): [number, number][] => (q <= u || p >= v ? [[u, v]] : [[u, Math.max(u, p)], [Math.min(v, q), v]])).filter(([u, v]) => v - u > 0.12); } return free; };
      const top_ = tiled ? 'roof_tiles' : 'roof_panel', coat = tiled && o.coat ? { coats: { face: o.coat } } : {}, deck = (p: number, q: number, u: number, v: number) => strip(top_, R / 2 + 0.002, (p + q) / 2, u, v, { scale: [1, 1, (q - p) / 1.2], ...coat });
      const holes = (o.holes ?? []).filter((h) => (sg > 0 ? h.a > 0 : h.a < 0)), cutL = (o.stacks ?? []).some((s) => s.end < 0), cutR = (o.stacks ?? []).some((s) => s.end > 0), da = cutL ? x0 : xa, db = cutR ? x1 : xb, m = Math.max(1, Math.ceil((db - da) / 2.52)); void holes;
      for (let i = 0; i < m; i++) deck(da + (db - da) * i / m, da + (db - da) * (i + 1) / m - 0.001, 0, len);
      if (cutL) for (const [u, v] of cuts(-1)) deck(xa, x0 - 0.001, u, v); if (cutR) for (const [u, v] of cuts(1)) deck(x1 + 0.001, xb, u, v);
      if (o.cover === 'pantiles') {
        const f = W / 2 - 0.003, cols = Math.max(1, Math.round(2 * f / 1.2)), tw = 2 * f / cols, rows = Math.max(1, Math.round(len / 1.9)), run = len / rows, clay = o.coat ? { coats: { face: o.coat } } : {}, bay = (x: number) => (o.bays ?? []).some((b) => sg > 0 && Math.abs(x - b.x) < (b.w + tw) / 2 - 0.02); void bay;
        for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) strip('pantiles', R + 0.005 + 0.0261, xc - f + tw * (i + 0.5), r * run, (r + 1) * run - 0.004, { scale: [1, 1, (tw - 0.004) / 1.2], ...clay });
        for (const e of [0, 1]) if (ends[e]) for (const [u, v] of cuts(e ? 1 : -1)) { const k = Math.max(1, Math.round((v - u) / 1.9)); for (let i = 0; i < k; i++) strip('ridge_clay', R + 0.0555, e ? x1 + 0.124 : x0 - 0.124, u + (v - u) * i / k + 0.002, u + (v - u) * (i + 1) / k - 0.002, clay); }
      } else if (o.cover !== 'tiles') {
        const kind = o.cover === 'metal' ? 'roof_deck' : 'corrugated', hw = o.cover === 'metal' ? 0.5 : 0.495, lift = o.cover === 'metal' ? 0.0115 : 0.0095, lip = steep ? 0 : 0.03, nS = Math.max(1, Math.round((db - da) / (2 * hw))), sw = (db - da) / nS, sheet = o.coat ? { coats: { face: o.coat } } : {}; for (let i = 0; i < nS; i++) strip(kind, R + 0.002 + lift + 0.001, da + sw * (i + 0.5), 0.004, len + lip, { scale: [1, 1, (sw - 0.002) / (2 * hw)], ...sheet });
        if (cutL) for (const [u, v] of cuts(-1)) strip(kind, R + 0.002 + lift + 0.001, (xa + x0) / 2, u + 0.004, v + (v > len - 0.01 ? lip : 0), { scale: [1, 1, (x0 - xa - 0.002) / (2 * hw)], ...sheet }); if (cutR) for (const [u, v] of cuts(1)) strip(kind, R + 0.002 + lift + 0.001, (xb + x1) / 2, u + 0.004, v + (v > len - 0.01 ? lip : 0), { scale: [1, 1, (xb - x1 - 0.002) / (2 * hw)], ...sheet });
      }
      // the boards along the eaves and up the verges; on a steep roof the one along the eaves hangs plumb
      const [ye, ze] = on(R, len / 2), k = Math.max(1, Math.ceil((xb - xa) / 5.2)), l = (xb - xa) / k;
      for (let i = 0; i < k; i++) { const x = xa + l * (i + 0.5); if (steep) this.put('barge', [x, ye - 0.106, ze + sg * 0.0152], X, UP, { L: l - 0.002, ...trim }); else { const [y, z] = on(0.050, len / 2 + 0.0152); this.put('barge', [x, y, z], X, n, { L: l - 0.002, ...trim }); } }
      for (const e of [0, 1]) if (ends[e] && out[e] > 0.03) cuts(e ? 1 : -1).forEach(([u, v]) => strip('barge', 0.092, e ? xb + 0.0152 : xa - 0.0152, u + 0.015, v + (v > len - 0.01 && !steep ? 0.030 : 0), trim));
      if (o.gutters !== false) {
        const g: [number, number] = steep ? [ye - 0.040, ze + sg * (0.0294 + 0.0585)] : [top - o.eaves * tan - 0.032, zc + sg * (D / 2 + o.eaves + 0.0925)], cg = o.gutter ? { coats: { face: o.gutter } } : {}; for (let i = 0; i < k; i++) this.put('gutter', [xa + l * (i + 0.5), g[0], g[1]], X, UP, { L: l - 0.004, ...cg });
        for (const [s, x] of o.pipes ?? []) if (s === sg) { const wallZ = sg > 0 ? z1 : z0, kz = (Math.abs(g[1] - wallZ) + 0.0405) / 0.583, low = 0.294, foot = g[0] - 0.025 - 0.6 - (steep ? 0.17 : 0); if (steep) this.put('downpipe', [x, g[0] - 0.024 - 0.085, g[1]], UP, [0, 0, sg], { L: 0.168, ...cg }); this.put('swan_neck', [x, foot + 0.3, wallZ + sg * (0.2915 * kz - 0.0035)], cross(UP, [0, 0, sg]), UP, { scale: [1, 1, kz], ...(o.gutter ? { coats: { plastic: o.gutter } } : {}) }); this.put('downpipe', [x, (low + foot) / 2, wallZ + sg * 0.036], UP, [0, 0, sg], { L: foot - low - 0.002, ...cg }); }
      }
    }
    // the ridge
    const at = (e: number) => (o.stacks ?? []).some((q) => q.end === e && Math.abs(q.z - zc) < q.half + 0.13), ra = at(-1) ? x0 + 0.004 : xa, rb = at(1) ? x1 - 0.004 : xb, clay = o.cover === 'pantiles', kr = Math.max(1, Math.round((rb - ra) / 2.6)), lr = (rb - ra) / kr, t = clay ? 0.0867 : tiled ? 0.004 : o.cover === 'metal' ? 0.040 : 0.022, wide = Math.max(1, clay ? (R * sn + 0.035) / 0.11 : ((R + t) * sn + 0.012) / 0.097), y = clay ? top + rise + (R + t) / c - 0.11 * wide * tan : top + rise + (R + t) / c - 0.097 * wide * tan + 0.049, cr = o.ridge ?? o.coat;      // (between the panels of a steep roof the gap is wider)
    for (let i = 0; i < kr; i++) this.put(clay ? 'ridge_clay' : 'ridge', [ra + lr * (i + 0.5), y, zc], X, UP, { L: lr - 0.004, scale: [1, 1, wide], ...(cr ? { coats: { face: cr } } : {}) });
    return { ridge: y, rise, len, clear: (z: number) => { const d = Math.max(0, Math.abs(z - zc) - 0.33); return d < 0.12 ? y + 0.04 : top + rise - d * tan + (R + t) / c + 0.02; }, slope: (sg: number, x: number, down: number, off: number): V3 => { const n: V3 = [0, c, sg * sn], d: V3 = [0, -sn, sg * c]; return [x, top + rise + n[1] * (R + off) + d[1] * down, zc + n[2] * (R + off) + d[2] * down]; }, normal: (sg: number): V3 => [0, c, sg * sn], down: (sg: number): V3 => [0, -sn, sg * c] };
  }
  /** A roof leaning against a wall: from (yw, zw) on the wall down to a beam `run` in front of it (towards +z), over posts standing at `posts`. */
  lean(o: { x0: number; x1: number; zw: number; yw: number; run: number; pitch: number; foot: number; posts: number[]; cover: 'tiles' | 'metal' | 'corrugated'; coat?: Coat; trim?: Coat; post?: Coat; thick?: number }) {
    const a = o.pitch * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), n: V3 = [0, c, sn], down: V3 = [0, -sn, c], r = o.cover === 'tiles' ? R : 0.10, over = 0.22, len = (o.run + over) / c, W = o.x1 - o.x0, m = Math.max(1, Math.ceil(W / 2.52)), w = W / m, trim = o.trim ? { coats: { face: o.trim } } : {}, wood = o.post ? { coats: { face: o.post } } : {};
    const zs = o.zw + 0.002 + sn * r, P = (off: number, d: number): [number, number] => [o.yw - sn * d + c * off, zs + c * d + sn * off];
    for (let i = 0; i < m; i++) { const x = o.x0 + w * (i + 0.5), [y, z] = P(-r / 2, len / 2); if (o.cover === 'tiles') this.put('roof_tiles', [x, y, z], down, n, { L: len, scale: [1, 1, (w - 0.001) / 1.2], ...(o.coat ? { coats: { face: o.coat } } : {}) }); else this.put('clt', [x, y, z], down, n, { L: len, scale: [1, 1, (w - 0.001) / 1.2] }); }
    if (o.cover !== 'tiles') { const kind = o.cover === 'metal' ? 'roof_deck' : 'corrugated', hw = o.cover === 'metal' ? 0.5 : 0.495, lift = o.cover === 'metal' ? 0.0125 : 0.0105, k = Math.max(1, Math.round(W / (2 * hw))), sw = W / k; for (let i = 0; i < k; i++) { const [y, z] = P(lift, (len + 0.03 + 0.05) / 2); this.put(kind, [o.x0 + sw * (i + 0.5), y, z], down, n, { L: len - 0.02, scale: [1, 1, (sw - 0.002) / (2 * hw)], ...(o.coat ? { coats: { face: o.coat } } : {}) }); } }
    // the beam over the posts, and the posts
    const under = (z: number) => o.yw - (z - zs) * Math.tan(a) - r / c, zb = o.zw + o.run - 0.07, h = 0.20, over_ = under(zb + 0.07) - 0.001, k = Math.max(1, Math.ceil(W / 5.2)), l = (W - 0.1) / k; for (let i = 0; i < k; i++) this.put('glulam', [o.x0 + 0.05 + l * (i + 0.5), over_ - h / 2, zb], X, UP, { L: l - 0.002, scale: [1, h / 0.315, 0.14 / 0.09], ...wood });
    const top = over_ - h; for (const x of o.posts) this.put('post', [x, (o.foot + top) / 2, zb], UP, Z, { L: top - o.foot - 0.001, scale: [1, 1.4, 1.4], ...wood });
    const [ye, ze] = P(-0.0835, len + 0.0152); for (let i = 0; i < k; i++) this.put('barge', [o.x0 + W / k * (i + 0.5), ye, ze], X, n, { L: W / k - 0.002, scale: [1, 0.75, 1], ...trim });
    return { beam: top, zb };
  }
  /** A flat roof of timber panels, its top at y + R, with a metal edge round it. */
  flat(x0: number, x1: number, z0: number, z1: number, y: number, edge?: Coat, sides: Side[] = ['front', 'back', 'left', 'right'], along: 'x' | 'z' = 'z') {
    const lay = along === 'z', a0 = lay ? x0 : z0, a1 = lay ? x1 : z1, m = Math.max(1, Math.ceil((a1 - a0) / 2.52)), w = (a1 - a0) / m, more = edge ? { coats: { face: edge } } : {};
    for (let i = 0; i < m; i++) { const p = a0 + w * (i + 0.5); this.put('roof_panel', lay ? [p, y + R / 2, (z0 + z1) / 2] : [(x0 + x1) / 2, y + R / 2, p], lay ? Z : X, UP, { L: lay ? z1 - z0 : x1 - x0, scale: [1, 1, (w - 0.001) / 1.2] }); }
    const h = y + R - 0.106, run = (a: V3, b: V3, n: V3) => { const L = Math.hypot(b[0] - a[0], b[2] - a[2]), k = Math.ceil(L / 5.2), d: V3 = [(b[0] - a[0]) / L, 0, (b[2] - a[2]) / L]; for (let i = 0; i < k; i++) { const s = L / k * (i + 0.5); this.put('barge', [a[0] + d[0] * s + n[0] * 0.0155, h, a[2] + d[2] * s + n[2] * 0.0155], cross(UP, n), UP, { L: L / k - 0.002, ...more }); } };
    if (sides.includes('front')) run([x0 - 0.0295, 0, z1], [x1 + 0.0295, 0, z1], Z); if (sides.includes('back')) run([x0 - 0.0295, 0, z0], [x1 + 0.0295, 0, z0], BACK); if (sides.includes('left')) run([x0, 0, z0 + 0.002], [x0, 0, z1 - 0.002], LEFT); if (sides.includes('right')) run([x1, 0, z0 + 0.002], [x1, 0, z1 - 0.002], X);
  }
  /** One storey of a steel frame: columns standing at every crossing of `xs` and `zs`, beams along x over them, floor planks across those. y is the floor it stands on; h from floor to floor. */
  storey(xs: number[], zs: number[], x0: number, x1: number, z0: number, z1: number, y: number, h: number, o: { steel?: Coat; col?: number; plank?: number; deep?: number; roof?: boolean; span?: [number, number]; skip?(x: number, z: number): boolean; well?: { x0: number; x1: number; z0: number; z1: number } } = {}) {
    const paint = o.steel ? { coats: { face: o.steel } } : {}, k = o.col ?? 1, top = y + h - 0.2, beam = o.deep ?? 0.2, mid = (a: number, b: number) => (a + b) / 2;
    for (const x of xs) for (const z of zs) if (!o.skip?.(x, z)) this.put('heb200', [x, y + (h - 0.2 - beam) / 2, z], UP, Z, { L: h - 0.2 - beam - 0.002, scale: [1, k, k], ...paint, ...(y < S + 0.01 && y > S - 0.01 ? {} : {}) });
    for (const z of zs) for (let i = 1; i < xs.length; i++) { const a = i === 1 ? (o.span?.[0] ?? x0) + 0.02 : xs[i - 1], b = i === xs.length - 1 ? (o.span?.[1] ?? x1) - 0.02 : xs[i]; this.put('ipe200', [mid(a, b), top - beam / 2, z], X, UP, { L: b - a - 0.003, scale: [1, beam / 0.2, k], ...paint }); }
    const n = Math.max(1, Math.round((x1 - x0) / (o.plank ?? 1.2))), w = (x1 - x0) / n, gap = o.plank ? 0.008 : 0.002, lay = (a: number, b: number, p: number, q: number) => { if (q - p > 0.1) this.put('hollowcore', [(a + b) / 2, top + 0.1, (p + q) / 2], Z, UP, { L: q - p - 0.002, scale: [1, 1, (b - a) / 1.196] }); };
    for (let i = 0; i < n; i++) { const a = x0 + w * i + (i ? gap / 2 : 0.001), b = x0 + w * (i + 1) - (i < n - 1 ? gap / 2 : 0.001), W = o.well;      // (their outer edges are the edge of the floor)
      if (W && a < W.x1 - 0.05 && b > W.x0 + 0.05) { lay(a, b, z0, W.z0); lay(a, b, W.z1, z1); } else lay(a, b, z0, z1); }
  }
  /** A brick chimney standing against a gable, from the ground to over the ridge. */
  chimney(x: number, z: number, end: -1 | 1, over: number, brick?: Coat, y0 = 0) {
    const face: V3 = [end, 0, 0], c = brick ? { coats: { brick: brick, brick_dark: brick, brick_light: brick } } : {}, need = over - 1.505 - y0, n = Math.max(1, Math.round(need / 1.2)), k = need / n / 1.2; for (let i = 0; i < n; i++) this.stand('stack', x, y0 + 1.2 * k * i, z, face, { scale: [1, k, 1], founded: i === 0 && y0 === 0, ...c }); this.stand('chimney', x, y0 + 1.2 * k * n, z, face, c); return (over - y0);
  }
  /** A path of paving flags from (x, z0) to (x, z1), laid a hand apart. */
  path(x: number, z0: number, z1: number, w = 0.9) { const n = Math.max(1, Math.floor((z1 - z0) / 0.64)), g = (z1 - z0) / n; for (let i = 0; i < n; i++) this.put('flag', [x + (i % 2 ? 0.02 : -0.02), 0.0252, z0 + g * (i + 0.5)], X, UP, { L: w, founded: true }); }
}

/** Openings spread evenly along a wall W long, their edges on whole bricks and, if the numbers allow it, the same at both ends (a brick more at the far end if they do not: see `whole`). */
export function spread(W: number, widths: number[], m = M): number[] {
  const u = Math.round(W / m), w = widths.map((x) => Math.round(x / m)), left = u - w.reduce((a, b) => a + b, 0), n = widths.length; let g = Math.floor(left / (n + 1)); if ((left - g * (n - 1)) % 2 && (n - 1) % 2 && g > 0) g--;
  const out: number[] = []; let s = Math.floor((left - g * (n - 1)) / 2); for (const x of w) { out.push(s * m); s += x + g; } return out;
}
/** The length nearest to W, a brick longer if need be, along which these openings can stand symmetrically with whole bricks between them. */
export function whole(W: number, widths: number[], m = M): number { const u = Math.round(W / m), left = u - widths.reduce((a, x) => a + Math.round(x / m), 0); return ((widths.length - 1) % 2 === 0 && left % 2 ? u + 1 : u) * m; }
export const rot = neg;
