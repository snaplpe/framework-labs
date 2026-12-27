// Vehicles: how they fold up, what that does to their shape, and how they roll.
//
// A car is a kit (pieces.ts) like any other thing made of parts, but nobody bumps into its parts. What is run into is a set of blocks fitted to its skin. Each free
// side of a block pushes back with so much, and with more the further it has been driven in: F = area x (p0 + p1 x depth), the way the stiffness of cars is given
// by those who work out crashes from the wrecks. Pressed harder than that, the side gives way (sim.ts works out how fast), and the energy is gone.
//
// Everything else follows from how far the sides have gone in: a field of displacement that every point of the car can be asked for (a sum of so much of every
// depth), and from how that field is stretched, how much the metal there has been hurt: which joints let go, which glass goes, where the paint is off.
//
// Nothing here knows about the physics library or the page.
import type { CarSpec, KitSpec } from './pieces.ts';
import { clamp, rng, type Vec3 } from './math.ts';

export const enumSides = ['front', 'back', 'top', 'under', 'right', 'left'] as const;
const AXIS = [0, 0, 1, 1, 2, 2], SIGN = [1, -1, 1, -1, 1, -1], G = 9.81;
// One block. b: its six sides at rest (x0, x1, y0, y1, z0, z1), in the kit's own axes; free: which sides can be pressed; d: how far each has been driven in.
export interface Crush { b: number[]; free: number; slab: number; row: number; col: number; piece: number; sort: number; d: number[]; most: number[]; p0: number[]; p1: number[]; gap: number[]; gone: boolean }
// p: the middle of its hub at rest; give: how far its spring is pressed in by the car standing on it, m; m: the share of the car it carries, kg; up: how far it is
// above that place now; turn: steered so far, rad; spin and rate: how far round it is and how fast it turns; push: how far the car has been bent there.
export interface Wheel { p: Vec3; r: number; w: number; piece: number; steers: boolean; m: number; give: number; up: number; turn: number; spin: number; rate: number; locked: boolean; gone: boolean; on: boolean; push: Vec3; bump: number }
// What drives it until it hits something: how fast, and along which line.
export interface Way { v: number; d: Vec3; from: Vec3 }
export interface Car {
  kind: string; spec: CarSpec; dims: Vec3; mass: number; core: number; seed: number; cells: Crush[]; wheels: Wheel[]; left: Map<number, number>; pressed: boolean;
  way: Way | null; brake: number; paint: number; hit: number;                    // paint: its colour; hit: the hardest it has been closing on anything it crumpled against, m/s
  base: Basis; u: Float32Array; hurt: Float32Array; ver: number; fresh: boolean; burst: number;     // the field on a net of points; ver goes up with every change; burst: airbags, 0 to 1
}
// The net of points the field is worked out on, and for each of them which depths move it, and how much. The same for every car of a kind.
export interface Basis { lo: Vec3; size: Vec3; n: Vec3; at: Int32Array; key: Uint16Array; c: Float32Array; jit: Float32Array }
// A piece that has come off keeps the shape it had then
export interface Dent { base: Basis; u: Float32Array; hurt: Float32Array; paint: number; ver: number; wheels: Pick<Wheel, 'p' | 'r' | 'spin' | 'turn' | 'up' | 'push'>[] }

const softer: Record<string, number> = { car_truck: 0.6, car_bus: 0.55, car_van: 0.9 }, bases = new Map<string, Basis>();

export function newCar(kind: string, kit: KitSpec, seed: number, cm: Vec3): Car {
  const spec = kit.car!, H = kit.dims[1], M = kit.mass, up = (y: number) => y - H / 2, k0 = Math.pow(M / 1550, 0.85) * (softer[kind] ?? 1), hard = spec.hard, nose = spec.cells.filter((q) => q[11] === 0), wide = Math.max(...nose.map((q) => q[5])) - Math.min(...nose.map((q) => q[4])), tall = Math.max(...nose.map((q) => q[3])) - Math.min(...nose.map((q) => q[2])), k = k0 * 1.74 / wide;
  const rows = (s: number) => Math.max(...spec.cells.filter((q) => q[7] === s).map((q) => q[8])) + 1, cols = (s: number) => Math.max(...spec.cells.filter((q) => q[7] === s).map((q) => q[9])) + 1;
  const cells = spec.cells.map((q): Crush => {
    const [x0, x1, y0, y1, z0, z1, free, slab, row, col, piece, sort] = q, b = [x0, x1, up(y0), up(y1), z0, z1], e = [x1 - x0, y1 - y0, z1 - z0], p0 = [0, 0, 0, 0, 0, 0], p1 = [0, 0, 0, 0, 0, 0], most = [0, 0, 0, 0, 0, 0], gap = [1e9, 1e9, 1e9, 1e9, 1e9, 1e9], nr = rows(slab), nc = cols(slab), low = nr === 1 ? 1 : nr === 2 ? [1.35, 0.65][row] : [1.6, 0.9, 0.5][row], rail = nc === 5 ? [0.72, 1.3, 0.96, 1.3, 0.72][col] : nc === 4 ? [0.85, 1.15, 1.15, 0.85][col] : 1;
    for (let s = 0; s < 6; s++) {
      const a = AXIS[s], A = e[(a + 1) % 3] * e[(a + 2) % 3]; if (!(free & (1 << s))) { p0[s] = 7e4 * A * k; p1[s] = 1.2e6 * A * k; most[s] = 0.35 * e[a]; continue; }       // (a side with a neighbour: something may get in between once the neighbour has gone in)
      let q0 = 0, q1 = 0, m = 0;       // pressure to start with, Pa; how it grows, Pa/m; how deep it can go, m
      if (sort === 5) { q0 = 2.5e6; q1 = 2e7; m = 0.12; }                                                                                  // the channels of a frame
      else if (s === 3) { q0 = 4e4; q1 = 9e5; m = 0.16; }                                                                                  // the floor pan
      else if (sort === 4) { q0 = 2.5e3; q1 = 2.2e4; m = 0.75 * Math.min(e[a], 1.4); }                                                     // sheets on a light frame
      else if (sort === 3) { if (s === 2) { q0 = 6e3; q1 = 9.5e4; m = 0.82 * e[a]; } else if (a === 0) { q0 = 9e3; q1 = 1.1e5; m = 0.55 * e[a]; } else { q0 = 9e3; q1 = 1.5e5; m = 0.6 * e[a]; } }       // the cabin: posts and glass
      else if (a === 0) { const f = sort === 0 || s === 0, w = (f ? 1 : 0.9) * low * rail / tall; q0 = (f ? 52e3 : 58e3) * w; q1 = (f ? 372e3 : 262e3) * w; m = 0.94 * e[0]; if (sort === 1) { q0 *= 1.5; q1 *= 2; m = 0.4 * e[0]; } }
      else if (a === 2) { q0 = 17.5e3; q1 = 3.1e5; m = 0.62 * Math.min(e[2], 1.0); if (sort !== 1) { q0 *= 1.25; q1 *= 1.25; } }
      else { q0 = 12e3; q1 = 2.6e5; m = Math.min(0.26, 0.6 * e[1]); }                                                                       // lids
      if (sort === 0 && s === 0 && hard[1] > x0 && Math.min(hard[5], z1) - Math.max(hard[4], z0) > 0.3 * (z1 - z0) && Math.min(hard[3], y1) - Math.max(hard[2], y0) > 0.2 * (y1 - y0)) gap[s] = Math.max(0.1, x1 - hard[1]);       // the engine is behind it
      p0[s] = q0 * A * (sort === 5 ? 1 : k); p1[s] = q1 * A * (sort === 5 ? 1 : k); most[s] = m;
    }
    return { b, free, slab, row, col, piece, sort, d: [0, 0, 0, 0, 0, 0], most, p0, p1, gap, gone: false };
  });
  // what every wheel carries: by where the weight lies between the axles
  const xs = spec.wheels.map((w) => w[0]), f = Math.max(...xs), r = Math.min(...xs), front = clamp((cm[0] - r) / (f - r), 0.2, 0.8), hz = kind === 'car_truck' || kind === 'car_bus' ? 1.75 : kind === 'car_van' || kind === 'car_pickup' ? 1.6 : 1.4, give = G / (2 * Math.PI * hz) ** 2;
  const wheels = spec.wheels.map(([x, y, z, R, w, piece, steers]): Wheel => ({ p: [x, up(y), z], r: R, w, piece, steers: !!steers, m: M * (x > (f + r) / 2 ? front : 1 - front) / 2, give, up: 0, turn: 0, spin: 0, rate: 0, locked: false, gone: false, on: true, push: [0, 0, 0], bump: 0 }));
  let base = bases.get(kind); if (!base) bases.set(kind, (base = basisOf(cells, kit.dims))); const N = base.n[0] * base.n[1] * base.n[2];
  return { kind, spec, dims: [...kit.dims] as Vec3, mass: M, core: spec.core, seed, cells, wheels, left: new Map(), pressed: false, way: null, brake: 0, paint: 0xb0b4b8, hit: 0, base, u: new Float32Array(3 * N), hurt: new Float32Array(N), ver: 0, fresh: false, burst: 0 };
}

// What a side pushes back with at a depth of `more` beyond what it has now, N. share: how much of its face is pressed.
export function holds(c: Crush, s: number, share = 1, more = 0): number {
  if (!(c.most[s] > 0)) return Infinity; const D = c.d[s] + more, x = (D / c.most[s] - 0.7) / 0.3; let F = c.p0[s] + c.p1[s] * D;
  if (x > 0) F *= 1 + 8 * x * x + (x > 1 ? 80 * (x - 1) : 0); if (D > c.gap[s]) F *= 1 + Math.min(0.8, 5 * (D - c.gap[s])); return F * share;
}
// Which side a push comes through: `n` is the way it pushes the car, in the car's own axes. -1: none that gives.
export function sideOf(c: Crush, n: Vec3): number { let best = -1, x = 0.35; for (let s = 0; s < 6; s++) if (c.most[s] > 0) { const y = -SIGN[s] * n[AXIS[s]]; if (y > x) { x = y; best = s; } } return best; }
export const axisOf = (s: number) => AXIS[s];
// a block as it is now: its middle and its half sizes
export function boxOf(c: Crush): { p: Vec3; h: Vec3 } { const lo: Vec3 = [c.b[0] + c.d[1], c.b[2] + c.d[3], c.b[4] + c.d[5]], hi: Vec3 = [c.b[1] - c.d[0], c.b[3] - c.d[2], c.b[5] - c.d[4]]; return { p: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], h: [Math.max(0.01, (hi[0] - lo[0]) / 2), Math.max(0.01, (hi[1] - lo[1]) / 2), Math.max(0.01, (hi[2] - lo[2]) / 2)] }; }

// ---------- the field ----------
// How a point moves when a side goes in by one metre: whatever lies in front of the back of the block is squeezed up towards it, most at the face. Where several
// blocks stand side by side the point goes with each of them by how near it is. A nose that is driven in throws its bonnet up and its wings out; a roof its windows.
function pull(cells: Crush[], p: Vec3): [number, Vec3][] {
  const out: [number, Vec3][] = [];
  for (let s = 0; s < 6; s++) {
    const a = AXIS[s], sg = SIGN[s], u = (a + 1) % 3, v = (a + 2) % 3, list: { i: number; t: number; w: number }[] = []; let sum = 0;
    cells.forEach((c, i) => {
      if (!(c.free & (1 << s))) return; const base = sg > 0 ? c.b[2 * a] : c.b[2 * a + 1], l = c.b[2 * a + 1] - c.b[2 * a], t = sg * (p[a] - base) / l; if (t <= 0) return;
      const over = Math.max(0, (t - 1) * l - 0.12), du = Math.max(c.b[2 * u] - p[u], 0, p[u] - c.b[2 * u + 1]), dv = Math.max(c.b[2 * v] - p[v], 0, p[v] - c.b[2 * v + 1]), w = Math.exp(-(du * du + dv * dv) / 0.0095 - over * over / 0.03); if (w > 1e-5) { list.push({ i, t, w }); sum += w; }
    });
    if (!list.length) continue; const lone = Math.max(sum, 0.25);
    for (const { i, t, w } of list) {
      const c = cells[i], k = w / lone, q = Math.min(1, t), g: Vec3 = [0, 0, 0]; if (k < 0.004) continue; g[a] = -sg * k * Math.pow(q, 1.35);
      const bow = k * Math.sin(Math.PI * q);
      if (a === 0 && (c.sort === 0 || c.sort === 2)) { const mid = (c.b[2] + c.b[3]) / 2, y = clamp((p[1] - mid) / Math.max(0.05, c.b[3] - mid), 0, 1), z = Math.max(-c.b[4], c.b[5]); if (c.b[3] < 0.6 * Math.max(...cells.map((x) => x.b[3]))) g[1] += (c.sort === 0 ? 0.40 : 0.28) * bow * y * y; if (z > 0.6) g[2] += Math.sign(p[2]) * 0.12 * bow * clamp(Math.abs(p[2]) / z, 0, 1) ** 4; }
      if (s === 2 && c.sort === 3) g[2] += Math.sign(p[2]) * 0.28 * bow * clamp(Math.abs(p[2]) / 0.7, 0, 1) ** 2;
      if (a === 2 && c.sort === 1) g[1] += 0.10 * bow * clamp((p[1] - c.b[2]) / (c.b[3] - c.b[2]), 0, 1);
      out.push([6 * i + s, g]);
    }
  }
  return out;
}
function basisOf(cells: Crush[], dims: Vec3): Basis {
  const step = dims[0] > 6 ? 0.24 : 0.155, m = 0.06, lo: Vec3 = [-dims[0] / 2 - m, -dims[1] / 2 - m, -dims[2] / 2 - m], size: Vec3 = [dims[0] + 2 * m, dims[1] + 2 * m, dims[2] + 2 * m], n = size.map((x) => Math.max(4, Math.ceil(x / step) + 1)) as Vec3, N = n[0] * n[1] * n[2], at = new Int32Array(N + 1), key: number[] = [], c: number[] = [], rand = rng(77), jit = new Float32Array(3 * N); let i = 0;
  for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++, i++) { at[i] = key.length; for (const [k, g] of pull(cells, [lo[0] + size[0] * x / (n[0] - 1), lo[1] + size[1] * y / (n[1] - 1), lo[2] + size[2] * z / (n[2] - 1)])) { key.push(k); c.push(g[0], g[1], g[2]); } for (let k = 0; k < 3; k++) jit[3 * i + k] = 2 * rand() - 1; } at[N] = key.length;
  return { lo, size, n, at, key: Uint16Array.from(key), c: Float32Array.from(c), jit };
}
// The field, worked out anew from how deep the sides are in now, and how much the metal is stretched by it. Where it is folded it is also crumpled: every point is a
// little out of place, one way or another.
export function reshape(car: Car): void {
  const { n, at, key, c, jit, size } = car.base, N = n[0] * n[1] * n[2], u = car.u, d = new Float32Array(6 * car.cells.length); car.cells.forEach((q, i) => { for (let s = 0; s < 6; s++) d[6 * i + s] = q.d[s]; });
  for (let i = 0; i < N; i++) { let x = 0, y = 0, z = 0; for (let k = at[i]; k < at[i + 1]; k++) { const w = d[key[k]]; if (w === 0) continue; x += c[3 * k] * w; y += c[3 * k + 1] * w; z += c[3 * k + 2] * w; } u[3 * i] = x; u[3 * i + 1] = y; u[3 * i + 2] = z; }
  const st = [1, n[0], n[0] * n[1]], h = [size[0] / (n[0] - 1), size[1] / (n[1] - 1), size[2] / (n[2] - 1)], g = new Float64Array(9), hurt = car.hurt;
  for (let z = 0, i = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++, i++) {
    for (let a = 0; a < 3; a++) { const at4 = a === 0 ? x : a === 1 ? y : z, l = at4 > 0 ? i - st[a] : i, r = at4 < n[a] - 1 ? i + st[a] : i, w = 1 / ((r - l) / st[a] * h[a]); for (let k = 0; k < 3; k++) g[3 * k + a] = (u[3 * r + k] - u[3 * l + k]) * w; }
    const e = Math.sqrt(g[0] * g[0] + g[4] * g[4] + g[8] * g[8] + 0.5 * ((g[1] + g[3]) ** 2 + (g[2] + g[6]) ** 2 + (g[5] + g[7]) ** 2)); hurt[i] = Math.max(hurt[i], Math.min(2, e));       // (what has been bent stays bent, however it is bent back)
  }
  const s = Math.min(h[0], h[1], h[2]), seed = car.seed % 97; for (let i = 0; i < N; i++) { const a = Math.min(0.05, 0.30 * s * Math.min(1, hurt[i])); if (a < 1e-4) continue; const j = 3 * ((i + 31 * seed) % N); for (let k = 0; k < 3; k++) u[3 * i + k] += a * jit[j + k]; }
  for (const w of car.wheels) if (!w.gone) w.push = shiftAt(car, w.p); car.ver++;
}
function spots(b: Basis, p: Vec3): { i: number; w: number }[] {
  const o: number[] = [], f: number[] = []; for (let k = 0; k < 3; k++) { const x = clamp((p[k] - b.lo[k]) / b.size[k] * (b.n[k] - 1), 0, b.n[k] - 1.001), j = Math.floor(x); o.push(j); f.push(x - j); }
  const out: { i: number; w: number }[] = []; for (let q = 0; q < 8; q++) { const a = q & 1, c = (q >> 1) & 1, e = q >> 2, w = (a ? f[0] : 1 - f[0]) * (c ? f[1] : 1 - f[1]) * (e ? f[2] : 1 - f[2]); if (w > 0) out.push({ i: o[0] + a + b.n[0] * (o[1] + c + b.n[1] * (o[2] + e)), w }); } return out;
}
// how far a point of the car (in the kit's axes, as it was built) has been moved, and how badly it has been bent there: 0 not at all, 1 folded flat
export function shiftAt(o: { base: Basis; u: Float32Array }, p: Vec3): Vec3 { const r: Vec3 = [0, 0, 0]; for (const { i, w } of spots(o.base, p)) for (let k = 0; k < 3; k++) r[k] += w * o.u[3 * i + k]; return r; }
export function hurtAt(o: { base: Basis; hurt: Float32Array }, p: Vec3): number { let r = 0; for (const { i, w } of spots(o.base, p)) r += w * o.hurt[i]; return r; }
export const dentOf = (car: Car): Dent => ({ base: car.base, u: car.u.slice(), hurt: car.hurt.slice(), paint: car.paint, ver: car.ver, wheels: car.wheels.map((w) => ({ p: w.p, r: w.r, spin: w.spin, turn: w.turn, up: 0, push: [...w.push] as Vec3 })) });

// ---------- what lets go ----------
// How much of its strength a joint keeps when the metal round it is bent so far. Every one has its own luck.
const LIMIT: [RegExp, number][] = [[/^glass_|^backlight/, 0.6], [/^windscreen/, 0.95], [/^lamp|^tail/, 0.5], [/^mirror/, 0.35], [/^bumper/, 0.62], [/^bonnet/, 0.95], [/^gate|^boot|^back_/, 0.7], [/^door|^slide/, 0.75], [/^wheel/, 1.6], [/^engine/, 3], [/^exhaust/, 0.7], [/^box_|^crate/, 0.9]];
export const limitOf = (name: string) => LIMIT.find(([r]) => r.test(name))?.[1] ?? 1.2;
export const luck = (car: Car, i: number) => { const x = Math.sin((car.seed * 12.9898 + i * 78.233) % 6283) * 43758.5453; return x - Math.floor(x); };
// The bend at which a pane, a lamp goes to pieces
export const shatters = (name: string) => (/^glass_|^backlight/.test(name) ? 0.09 : /^lamp|^tail/.test(name) ? 0.26 : Infinity);
