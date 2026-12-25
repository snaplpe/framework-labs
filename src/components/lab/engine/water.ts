// Moving water, and mud, round the things in the scene. The flow itself is worked out by the kernel in tools/lab/wasm/water.c (the shallow-water
// equations on a grid that lies along the current); this file puts the scene into it and gets the forces out:
//
//   what stands      walls, doors, windows, cars at rest are barriers on the lines between the cells, as high as they reach without a gap from the ground up.
//                    The water piles up on one side and drops on the other, and the wall carries the difference, down its whole wet height.
//                    A door leaks round its edges; where a window has gone the wall ends at its sill, and the house fills
//   what floats      every piece of it is lifted by the water it displaces and dragged by the current where it is, and holds the water back as much
//   what is thin     posts and rails only drag
//   slow floods     come up everywhere at once outside, first in the hollows of the ground (which is never quite flat), and find their own way indoors
//
// Nothing here knows about the page. It runs the same under Node.
import type { Block, Contact, Member, Part, Sim } from './sim';
import { WATER_WASM } from './kernels.ts';
import { clamp, qrot, type Vec3 } from './math.ts';

const G = 9.81;
interface Kernel { memory: WebAssembly.Memory; init(nx: number, ny: number, dx: number): void; ground(n2: number, turb: number, mu: number, plastic: number): void; edges(h: number, u: number, foam: number, far: number, side: number): void; step(T: number, most: number): number; where(i: number): number; fastest(): number }
let kernel: WebAssembly.Module | null = null;
const bytes = (b64: string) => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };

export interface WaterSpec { centre: Vec3; dir: Vec3; floor: number; rho: number; mud?: { turb: number; mu: number; plastic: number }; volume(o: Part): number; ragged?: number; rise?: boolean; sea?: boolean; still?(x: number, z: number): number; up?: number; down?: number; across?: number; cell?: number }
// what the page draws: the grid, and its surface, speeds and foam as they are now
export interface Water {
  nx: number; ny: number; dx: number; s0: number; t0: number; centre: Vec3; dir: Vec3; side: Vec3; floor: number;
  eta: Float32Array; U: Float32Array; V: Float32Array; foam: Float32Array; zb: Float32Array;
  sea: boolean;                                                 // sea water, not a river's
  hits: { p: Vec3; n: Vec3; v: number; h: number }[];           // where it is breaking against something, for the spray
  frame(dt: number, now: (t: number) => { h: number; u: number; foam: number; far: number; side: number }): void;
  at(x: number, z: number): { eta: number; h: number; u: number; v: number; foam: number; lie: number };      // lie: out in the open, where the land falls away and the water with it: how far
  still(x: number, z: number): number;
  afloat: number; push: number; high: number; time: number;     // things floating; the push on everything that stands in it, N; how high it stands against a wall, m
}

interface Bar { o: Part; lo: number; hi: number; open: number }
const OPENS = /^(window|door|slider|garage|inner_door|gate|skylight|fence)$/;    // what lets a little water through even when it is shut (between the boards of a fence, a good deal of it)
export function createWater(sim: Sim, w: WaterSpec): Water {
  if (!kernel) kernel = new WebAssembly.Module(bytes(WATER_WASM)); const K = new WebAssembly.Instance(kernel, {}).exports as unknown as Kernel;
  const dx = w.cell ?? 0.4, up = w.up ?? 30, nx = Math.round((up + (w.down ?? 26)) / dx), ny = Math.round((w.across ?? 44) / dx), N = nx * ny, s0 = -up, t0 = -ny * dx / 2, { dir, centre, floor, rho } = w, side: Vec3 = [-dir[2], 0, dir[0]];
  K.init(nx, ny, dx); const F = (i: number) => new Float32Array(K.memory.buffer, K.where(i), N), eta = F(0), hu = F(1), hv = F(2), zb = F(3), bx = F(4), by = F(5), gx = F(6), gy = F(7), svx = F(8), svy = F(9), svk = F(10), foam = F(11), U = F(16), V = F(17), row = new Float32Array(K.memory.buffer, K.where(18), ny);
  if (w.mud) K.ground(0.0016, w.mud.turb, w.mud.mu, w.mud.plastic); else K.ground(0.0009, 0, 0, 0);
  // the lie of the land: a few centimetres of hollows, so that a rising flood starts as puddles that join up
  const bed0 = new Float32Array(N); if (w.rise) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = i * dx, y = j * dx; bed0[j * nx + i] = 0.02 + 0.010 * Math.sin(0.55 * x + 1.3 * Math.sin(0.4 * y)) + 0.008 * Math.sin(0.9 * y + 1.1 * Math.sin(0.62 * x + 1)) + 0.005 * Math.sin(1.7 * x - 1.3 * y + 2); } zb.set(bed0); eta.set(bed0);
  const out0 = new Uint8Array(N), heap = new Int32Array(N); let outAt = -1;
  // which cells the flood can come up in by itself: those outside, that is, those that can be reached from the edge without going through a wall that still stands clear of the water
  function outside(level: number) {
    out0.fill(0); let n = 0; const go = (k: number) => { if (!out0[k]) { out0[k] = 1; heap[n++] = k; } }; for (let i = 0; i < nx; i++) { go(i); go((ny - 1) * nx + i); } for (let j = 0; j < ny; j++) { go(j * nx); go(j * nx + nx - 1); }
    while (n) { const k = heap[--n], i = k % nx, j = (k - i) / nx; if (i > 0 && bx[k] < level) go(k - 1); if (i < nx - 1 && bx[k + 1] < level) go(k + 1); if (j > 0 && by[k] < level) go(k - nx); if (j < ny - 1 && by[k + nx] < level) go(k + nx); }
  }
  function swell(dt: number, level: number, u: number) {
    if (out.time - outAt > 0.4) { outAt = out.time; outside(level); } const q = 1 - Math.exp(-dt / 0.7); for (let k = 0; k < N; k++) { if (!out0[k]) continue; const d = level - eta[k]; if (level <= zb[k]) continue; if (d < -0.02) { const q2 = 1 - (1 - Math.exp(-dt / 5)) * (-d - 0.02) / Math.max(0.05, eta[k] - zb[k]); eta[k] = zb[k] + (eta[k] - zb[k]) * q2; hu[k] *= q2; hv[k] *= q2; continue; } if (d <= 0) continue; const add = Math.min(d * q, 0.25 * dt); eta[k] += add; hu[k] += add * u; }
  }
  const was = new Float32Array(N), wet = new Map<Part, number>(), sOf = (x: number, z: number) => (x - centre[0]) * dir[0] + (z - centre[2]) * dir[2] - s0, tOf = (x: number, z: number) => (x - centre[0]) * side[0] + (z - centre[2]) * side[2] - t0;
  const xz = (s: number, t: number): [number, number] => [centre[0] + dir[0] * (s + s0) + side[0] * (t + t0), centre[2] + dir[2] * (s + s0) + side[2] * (t + t0)];
  const mix = (A: Float32Array, s: number, t: number) => { const x = clamp(s / dx - 0.5, 0, nx - 1.001), y = clamp(t / dx - 0.5, 0, ny - 1.001), i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, k = j * nx + i; return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + nx] * (1 - a) + A[k + nx + 1] * a) * b; };
  // Out in the open the land falls away from where things are built. The water is worked out as if it were level, and laid over it: what stands or floats there is brought up by as much.
  const still = w.still ?? (() => 0);
  const cell = (s: number, t: number) => clamp(Math.floor(t / dx), 0, ny - 1) * nx + clamp(Math.floor(s / dx), 0, nx - 1);
  const isMember = (o: Part): o is Member => 'sec' in o;

  // ---- what stands in the way: for every line between two cells, what crosses it and between which heights
  let bars = [new Map<number, Bar[]>(), new Map<number, Bar[]>()], beds: number[] = [], stamp = '', count = 0, under: number[] = []; const wx = new Float32Array(N).fill(-1e3), wy = new Float32Array(N).fill(-1e3), lev = new Float32Array(N).fill(-9), old = new Float32Array(N).fill(-9), tmp = new Float32Array(N), inside = new Uint8Array(N); let walls: [Float32Array, number][] = [];
  // (a door or a window that is still whole fills its opening from edge to edge, however slender the pieces of its frame are)
  const whole = (o: Part) => !isMember(o) && !('cells' in o && o.cells) && 'kit' in o && !!o.kit && OPENS.test(o.kind);
  // (nor does anybody miss, among hundreds of pieces adrift, how each corner of every one of them lies in the water: there a loose one is the box round it)
  let many = false; const adrift = (o: Part) => many && !o.cl.anchored && o.feel.length > 2;
  const boxes = (o: Part) => { const g = still(o.wp[0], o.wp[2]); return (whole(o) ? [{ c: [0, 0, 0] as Vec3, q: { x: 0, y: 0, z: 0, w: 1 }, h: o.half as Vec3 }] : adrift(o) ? [{ c: o.off as Vec3, q: { x: 0, y: 0, z: 0, w: 1 }, h: o.half as Vec3 }] : o.feel).map((f) => { const c = qrot(o.wr, f.c), ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a, i) => { const e = qrot(o.wr, qrot(f.q, a as Vec3)); return [e[0] * f.h[i], e[1] * f.h[i], e[2] * f.h[i]] as Vec3; }), y = Math.abs(ax[0][1]) + Math.abs(ax[1][1]) + Math.abs(ax[2][1]); return { c: [o.wp[0] + c[0], o.wp[1] + c[1] - g, o.wp[2] + c[2]] as Vec3, ax, lo: o.wp[1] + c[1] - y - g, hi: o.wp[1] + c[1] + y - g, g }; }); };
  // the outline of a box seen from above, along the grid
  function outline(b: ReturnType<typeof boxes>[number]): [number, number][] {
    const pts: [number, number][] = []; for (let k = 0; k < 8; k++) { const x = b.c[0] + (k & 1 ? 1 : -1) * b.ax[0][0] + (k & 2 ? 1 : -1) * b.ax[1][0] + (k & 4 ? 1 : -1) * b.ax[2][0], z = b.c[2] + (k & 1 ? 1 : -1) * b.ax[0][2] + (k & 2 ? 1 : -1) * b.ax[1][2] + (k & 4 ? 1 : -1) * b.ax[2][2]; pts.push([sOf(x, z), tOf(x, z)]); }
    pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]); const half = (l: [number, number][]) => { const h: [number, number][] = []; for (const p of l) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 1e-9) h.pop(); h.push(p); } h.pop(); return h; };
    return [...half(pts), ...half([...pts].reverse())];
  }
  const span = (P: [number, number][], a: 0 | 1, at: number): [number, number] | null => {         // where the line x[1 - a] = at runs through it
    let lo = Infinity, hi = -Infinity; const b = 1 - a; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; if ((p[b] <= at) !== (q[b] <= at)) { const x = p[a] + (q[a] - p[a]) * (at - p[b]) / (q[b] - p[b]); lo = Math.min(lo, x); hi = Math.max(hi, x); } } return hi >= lo ? [lo, hi] : null;
  };
  // (a cupboard or a machine does not hold water back: it comes in at every gap, as high inside as outside)
  const HOLDS = /^(chimney|stack|steps|planter|fireplace|bath|hedge|skylight)$/, leaky = (o: Part) => !isMember(o) && ('cells' in o && o.cells ? !o.cl.anchored && !!o.from.kit : 'kit' in o && !!o.kit && !OPENS.test(o.kind) && !HOLDS.test(o.kind));
  const stands = (o: Part) => o.cl.anchored || (Math.hypot(...velocity(o)) < 0.4 && o.mass > 0.6 * rho * w.volume(o) && o.mass > 60);          // part of a building, or too heavy to be moved
  const velocity = (o: Part): Vec3 => { const v = o.body.linvel(); return [v.x, v.y, v.z]; };
  function place() {
    // (worked out again only when something in the way has moved, gone or broken)
    let key = ''; const list: Part[] = []; for (const o of sim.objects) { if (o.held || o.ghost || o.wp[1] - Math.hypot(...o.half) > floor + 9 || leaky(o) || !stands(o)) continue; list.push(o); key += `${o.id},${Math.round(o.wp[0] * 20)},${Math.round(o.wp[1] * 20)},${Math.round(o.wp[2] * 20)}${(o as Block).broken ? 'b' : ''};`; }
    if (key === stamp) return; stamp = key; for (const k of beds) { const h = eta[k] - zb[k]; zb[k] = bed0[k]; if (h <= 0.004) eta[k] = zb[k]; } bars[0].forEach((_, m) => { bx[m] = -1e3; gx[m] = 0; }); bars[1].forEach((_, m) => { by[m] = -1e3; gy[m] = 0; }); bars = [new Map(), new Map()]; beds = []; for (const [W, k] of walls) W[k] = -1e3; walls = []; for (const k of under) inside[k] = 0; under = [];
    for (const o of list) for (const b of boxes(o)) {
      if (b.hi < floor + 0.03) continue; const P = outline(b); let s1 = Infinity, s2 = -Infinity, t1 = Infinity, t2 = -Infinity; for (const [s, t] of P) { s1 = Math.min(s1, s); s2 = Math.max(s2, s); t1 = Math.min(t1, t); t2 = Math.max(t2, t); }
      if (s2 < 0 || s1 > nx * dx || t2 < 0 || t1 > ny * dx) continue; if (Math.max(s2 - s1, t2 - t1) < 0.25) continue;                  // a post: it only drags
      if (!o.cl.anchored) for (let j = Math.max(0, Math.floor(t1 / dx)); j <= Math.min(ny - 1, Math.floor(t2 / dx)); j++) { const r = span(P, 0, (j + 0.5) * dx); if (!r) continue; for (let i = Math.max(0, Math.ceil(r[0] / dx - 0.5)); i <= Math.min(nx - 1, Math.floor(r[1] / dx - 0.5)); i++) { const k = j * nx + i; if (!inside[k]) { inside[k] = 1; under.push(k); } } }
      const low = b.hi - floor < 0.6 && b.lo < floor + 0.06, bar: Bar = { o, lo: b.lo, hi: b.hi, open: 'breaks' in o && o.breaks ? (o.broken ? 1 : 0.012) : OPENS.test('sec' in o ? '' : o.kind) ? (/^(fence|gate)$/.test((o as Block).kind) ? 0.12 : 0.012) : 0 };
      if (low) { for (let j = Math.max(0, Math.floor(t1 / dx)); j <= Math.min(ny - 1, Math.floor(t2 / dx)); j++) { const r = span(P, 0, (j + 0.5) * dx); if (!r) continue; for (let i = Math.max(0, Math.ceil(r[0] / dx - 0.5)); i <= Math.min(nx - 1, Math.floor(r[1] / dx - 0.5)); i++) { const k = j * nx + i; if (b.hi - floor > zb[k]) { zb[k] = b.hi - floor; beds.push(k); } } } continue; }        // a slab or a step: the ground is higher there
      if (bar.open === 1) continue;                          // an empty frame lets the water through
      const cross = (a: 0 | 1) => { const m = bars[a], n1 = a ? ny : nx, n2 = a ? nx : ny, [p1, p2] = a ? [s1, s2] : [t1, t2]; for (let j = Math.max(0, Math.floor(p1 / dx)); j <= Math.min(n2 - 1, Math.floor(p2 / dx)); j++) { const r = span(P, a, (j + 0.5) * dx); if (!r) continue; for (let i = Math.max(1, Math.ceil(r[0] / dx - 0.5)); i <= Math.min(n1 - 1, Math.floor(r[1] / dx - 0.5) + 1); i++) { const k = a ? i * nx + j : j * nx + i, l = m.get(k); if (l) l.push(bar); else m.set(k, [bar]); } } }; cross(0); cross(1);
    }
    // a barrier counts as far up as it goes without a gap; under a deck or through an empty window the water has its way
    for (const a of [0, 1] as const) { const B = a ? by : bx, L = a ? gy : gx; bars[a].forEach((l, k) => { l.sort((p, q) => p.lo - q.lo); let top = floor + Math.max(zb[k], zb[k - (a ? nx : 1)]) + 0.12, leak = 0; const base = top; for (const b of l) if (b.lo <= top + 0.03 && b.hi > top) { top = b.hi; leak = Math.max(leak, b.open); } if (top > base) { B[k] = top - floor; L[k] = leak; }
      const W = a ? wy : wx; top = base; for (const b of l) if (b.o.cl.anchored && b.lo <= top + 0.03 && b.hi > top) top = b.hi; if (top > base) { W[k] = top - floor; walls.push([W, k]); } }); }
  }

  // How high the water stands at a place, for what floats in it. What is loose and stands in the water keeps the water out of its own footprint, but it is
  // borne up by the water round it: so those cells take their level from their neighbours, not through a wall that is still standing. DRY where there is none.
  const DRY = -9;
  function levels() {
    old.set(lev); for (let k = 0; k < N; k++) lev[k] = eta[k] - zb[k] > 0.004 ? eta[k] : DRY; if (!under.length) return; for (const k of under) { tmp[k] = lev[k]; lev[k] = DRY; } let left = under;
    for (let go = 0; go < 12 && left.length; go++) {
      const next: number[] = [], set: [number, number][] = [];
      for (const k of left) { const i = k % nx, j = (k - i) / nx; let n = 0, h = 0; const add = (m: number, wall: number) => { if (lev[m] > DRY && lev[m] > wall) { h += lev[m]; n++; } }; if (i > 0) add(k - 1, wx[k]); if (i < nx - 1) add(k + 1, wx[k + 1]); if (j > 0) add(k - nx, wy[k]); if (j < ny - 1) add(k + nx, wy[k + nx]); if (n) set.push([k, h / n]); else next.push(k); }
      if (!set.length) break; for (const [k, h] of set) lev[k] = h; left = next;
    }
    for (const k of left) lev[k] = tmp[k];
  }
  function level(s: number, t: number): number {
    const i = clamp(Math.floor(s / dx), 0, nx - 1), j = clamp(Math.floor(t / dx), 0, ny - 1), k = j * nx + i, L = lev[k]; if (L <= DRY) return DRY; const a = clamp(s / dx - i - 0.5, -0.5, 0.5), b = clamp(t / dx - j - 0.5, -0.5, 0.5); let out = L;
    const m = a < 0 ? k - 1 : k + 1, q = b < 0 ? k - nx : k + nx; if ((a < 0 ? i > 0 : i < nx - 1) && lev[m] > DRY && wx[a < 0 ? k : m] < Math.max(L, lev[m])) out += Math.abs(a) * (lev[m] - L); if ((b < 0 ? j > 0 : j < ny - 1) && lev[q] > DRY && wy[b < 0 ? k : q] < Math.max(L, lev[q])) out += Math.abs(b) * (lev[q] - L); return out;
  }
  // ---- forces
  const give = (o: Part, p: Vec3, f: Vec3) => { const S = Math.hypot(f[0], f[1], f[2]); if (S < 0.05) return; const c: Contact = { p, f, F: S, other: -3 }; o.ext.push(c); if (!o.cl.anchored) o.body.addForceAtPoint({ x: f[0], y: f[1], z: f[2] }, { x: p[0], y: p[1], z: p[2] }, true); };
  function press() {
    out.push = 0; out.hits.length = 0; let high = 0; const alive = new Set(sim.objects);
    for (const a of [0, 1] as const) bars[a].forEach((l, k) => {
      const m = k - (a ? nx : 1), e1 = eta[m] - zb[m] > 0.01 ? eta[m] : -1, e2 = eta[k] - zb[k] > 0.01 ? eta[k] : -1; if (e1 < 0 && e2 < 0) return; const i = k % nx, j = (k - i) / nx, s = a ? (i + 0.5) * dx : i * dx, t = a ? j * dx : (j + 0.5) * dx, [x, z] = xz(s, t), d = a ? side : dir;
      for (const b of l) {
        if (!alive.has(b.o)) continue; const lo = b.lo - floor, hi = b.hi - floor; let f = 0, my = 0; for (const [e, sg] of [[e1, 1], [e2, -1]]) { const y1 = Math.max(lo, zb[sg > 0 ? m : k]), y2 = Math.min(hi, e); if (y2 <= y1) continue; const q = rho * G * dx * ((e - y1) ** 2 - (e - y2) ** 2) / 2, y = y1 + (y2 - y1) * (e - (y1 + 2 * y2) / 3) / Math.max(1e-6, 2 * (e - (y1 + y2) / 2)); high = Math.max(high, e); f += sg * q; my += sg * q * y; }
        if (Math.abs(f) < 1) continue; const y = clamp(my / f, Math.max(lo, 0), Math.max(lo + 0.02, Math.min(hi, Math.max(e1, e2)))); give(b.o, [x, floor + y, z], [d[0] * f, 0, d[2] * f]); out.push += Math.abs(f);
      }
      // where it runs into something and throws spray
      const un = a ? V[m] : U[m], ub = a ? -V[k] : -U[k], v = Math.max(un, ub), h = un > ub ? e1 - zb[m] : e2 - zb[k], rise = un > ub ? (eta[m] - was[m]) : (eta[k] - was[k]); let top = -1; for (const b of l) if (alive.has(b.o)) top = Math.max(top, b.hi - floor); if (v > 1.2 && h > 0.05 && rise > 0 && top > (un > ub ? e1 : e2) - 0.25) out.hits.push({ p: [x, floor + (un > ub ? e1 : e2), z], n: un > ub ? [-d[0], 0, -d[2]] : [d[0], 0, d[2]], v, h });
    }); out.high += (high - out.high) * 0.1;
  }
  function carry(dt: number) {
    svk.fill(0); svx.fill(0); svy.fill(0); out.afloat = 0; levels(); many = sim.objects.length > 350;
    for (const o of sim.objects) {
      if (o.held || o.ghost) continue; const still = o.cl.anchored, bs = boxes(o); let lo = Infinity, hi = -Infinity; for (const b of bs) { lo = Math.min(lo, b.lo); hi = Math.max(hi, b.hi); }
      const st = sOf(o.wp[0], o.wp[2]), tt = tOf(o.wp[0], o.wp[2]); if (st < -3 || st > nx * dx + 3 || tt < -3 || tt > ny * dx + 3) continue; let deep = 0; const R = Math.hypot(o.half[0], o.half[1], o.half[2]);
      for (const [a, b] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]]) deep = Math.max(deep, mix(eta, st + a, tt + b)); if (floor + deep < lo) { wet.delete(o); continue; }
      const vol = w.volume(o), total = bs.reduce((s, b) => s + 8 * Math.hypot(...b.ax[0]) * Math.hypot(...b.ax[1]) * Math.hypot(...b.ax[2]), 0), solid = stands(o), v0 = o.body.linvel(), w0 = o.body.angvel(); let lift = 0, under = 0;
      for (const b of bs) {
        // the box in pieces no longer than about half a metre, each in its own water (two across at least, or it would float at any angle and not turn flat)
        const L = b.ax.map((a) => Math.hypot(...a)), least = o.mass > 4 || Math.max(...L) > 0.4 ? 2 : 1, n = L.map((l) => clamp(Math.round(l / 0.35), l > 0.02 ? least : 1, 6)); while (n[0] * n[1] * n[2] > (many ? 6 : 16)) { const k = n.indexOf(Math.max(...n)); n[k]--; } const cells = n[0] * n[1] * n[2], V1 = 8 * L[0] * L[1] * L[2] / cells / total * vol, half = b.ax.map((a, i) => [a[0] / n[i], a[1] / n[i], a[2] / n[i]] as Vec3), hy = Math.abs(half[0][1]) + Math.abs(half[1][1]) + Math.abs(half[2][1]);
        for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
          const e = [2 * i + 1 - n[0], 2 * j + 1 - n[1], 2 * k + 1 - n[2]], p: Vec3 = [0, 1, 2].map((q) => b.c[q] + e[0] * half[0][q] + e[1] * half[1][q] + e[2] * half[2][q]) as Vec3, s = sOf(p[0], p[2]), t = tOf(p[0], p[2]); if (s < 0 || t < 0 || s > nx * dx || t > ny * dx) continue;
          const lvl = floor + level(s, t), wetted = clamp((lvl - (p[1] - hy)) / (2 * hy), 0, 1); if (wetted <= 0 || lvl - floor < 0.004) continue; const y = p[1] - hy + wetted * hy, up2 = rho * G * V1 * wetted; lift += up2; under += wetted / cells; const f: Vec3 = [0, up2, 0];
          if (!solid || !still) {
            const r: Vec3 = [p[0] - o.wp[0], p[1] + b.g - o.wp[1], p[2] - o.wp[2]], vp: Vec3 = [v0.x + w0.y * r[2] - w0.z * r[1], v0.y + w0.z * r[0] - w0.x * r[2], v0.z + w0.x * r[1] - w0.y * r[0]], uu = mix(U, s, t), vv = mix(V, s, t), k1 = cell(s, t), wv = lev[k1] > DRY && old[k1] > DRY ? (lev[k1] - old[k1]) / Math.max(dt, 1e-3) : 0;
            const rel: Vec3 = [dir[0] * uu + side[0] * vv - vp[0], clamp(wv, -4, 4) - vp[1], dir[2] * uu + side[2] * vv - vp[2]], sp = Math.hypot(...rel);
            if (sp > 0.02) {
              // drag on the faces it shows to the current, and no more than would stop it against the water in this frame
              const area = [0, 1, 2].reduce((sum, q) => { const g = half[(q + 1) % 3], c = half[(q + 2) % 3]; return sum + 4 * Math.abs(rel[0] * (g[1] * c[2] - g[2] * c[1]) + rel[1] * (g[2] * c[0] - g[0] * c[2]) + rel[2] * (g[0] * c[1] - g[1] * c[0])) / sp; }, 0) * wetted, share = 1 / (cells * bs.length);
              const D = 0.5 * rho * (w.mud ? 2.4 : 1.4) * area * sp, most = 0.45 * o.mass * share / Math.max(dt, 1 / 120), c = Math.min(D + (w.mud ? 3 * o.mass * share : 0), most), heave = wetted < 1 ? Math.sqrt(rho * G * V1 / (2 * hy) * o.mass * share) : 0; f[0] += c * rel[0]; f[1] += Math.min(c + heave, most) * rel[1]; f[2] += c * rel[2];      // (bobbing at the surface it makes waves, which carry its energy away)
              const kk = 0.5 * 1.4 * area / Math.max(dx * dx * Math.max(eta[k1] - zb[k1], 0.05), 1e-3), us = vp[0] * dir[0] + vp[2] * dir[2], vs = vp[0] * side[0] + vp[2] * side[2], K0 = svk[k1]; svk[k1] = K0 + kk; svx[k1] = (svx[k1] * K0 + us * kk) / (K0 + kk); svy[k1] = (svy[k1] * K0 + vs * kk) / (K0 + kk);
            }
          }
          give(o, [p[0], y + b.g, p[2]], f);
        }
      }
      if (lift > 0.97 * o.mass * G && under / bs.length < 0.999) out.afloat++; if (under > 0) wet.set(o, (wet.get(o) ?? 0) + dt);
    }
  }
  const out: Water = {
    nx, ny, dx, s0, t0, centre, dir, side, floor, eta, U, V, foam, zb, sea: !!w.sea, hits: [], afloat: 0, push: 0, high: 0, time: 0,
    frame(dt, now) {
      out.time += dt; if (count++ % 3 === 0) place(); was.set(eta); const e = now(out.time), a = w.ragged ?? 0, t = out.time; if (a) for (let j = 0; j < ny; j++) { const y = j * dx; row[j] = 1 + a * (0.5 * Math.sin(0.31 * y + 1.1 * t) + 0.35 * Math.sin(0.83 * y - 1.7 * t + 2) + 0.25 * Math.sin(1.9 * y + 2.6 * t + 4)); }      // no wave comes in dead straight
      if (w.rise) swell(dt, e.h, e.u); K.edges(e.h, e.u, e.foam, e.far, e.side); K.step(dt, 14); press(); carry(dt);
    },
    at(x, z) { const s = sOf(x, z), t = tOf(x, z), k = cell(s, t), e = mix(eta, s, t); return { eta: e, h: Math.max(0, e - zb[k]), u: mix(U, s, t), v: mix(V, s, t), foam: mix(foam, s, t), lie: still(x, z) }; }, still,
  };
  return out;
}
