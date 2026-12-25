// The structural solver: what passes through every fixing of an assembly, and how the assembly moves under it.
//
// Parts fixed together are nodes, each with six degrees of freedom (movement and turn). Every fixing is a spring between two of
// them, or between one and the ground, with
//   a stiffness   the slip modulus of its fasteners, along it, across it and in rotation
//   a strength    tension, shear and moment together, with friction and bearing taking their share first
//   a limit       how far it can be dragged before it lets go
// This is the displacement method that frame-analysis programs use, integrated in time:
//   M a + C v + P(q) = f
// so an assembly sways at its own natural frequency when the ground shakes it, load finds its way round a fixing that has started
// to give, and one failing passes its share to its neighbours. Implicit Newmark steps; Newton iterations for the fixings that
// yield; the equations are solved with a block-sparse Cholesky factorisation ordered to keep it small.
//
// Pure arithmetic: nothing here knows about the physics library or the page. The heavy loops also exist in C (tools/lab/wasm/frame.c), which every browser with
// WebAssembly SIMD uses; what is written out here is what it does, and what the others run. The tests hold the two against each other.

import { FRAME_WASM } from './kernels.ts';

export type Vec3 = [number, number, number];

export interface Node {
  m: number;                      // mass, kg
  I: ArrayLike<number>;           // its inertia about its own centre, 3 x 3, in the assembly's frame, kg m2
  q: Float64Array;                // where it has moved to and turned, against where it was built (6)
  v: Float64Array;                // how fast (6)
  a: Float64Array;                // and that is changing (6)
}
export const node = (m: number, I: ArrayLike<number>): Node => ({ m, I, q: new Float64Array(6), v: new Float64Array(6), a: new Float64Array(6) });

export interface Joint {
  a: number; b: number;           // the two nodes it joins (b = -1: the ground)
  ra: Vec3; rb: Vec3;             // from each node's centre to the fixing (for the ground: anything)
  n: Vec3; t: Vec3;               // the way it faces, from a towards b; the way it runs, along the two parts
  kn: number; ks: number;         // stiffness along n (pull and push), and across it, N/m
  len: number; wide: number;      // how long and how wide a patch it holds, m
  T: number; V: number;           // what it carries, pulled and across, N (its strength against being levered follows from its size)
  grip: number;                   // friction between the two where they are pressed together
  give: number;                   // how far it can be dragged before it lets go, m
  left: number;                   // what is left of its strength, 0..1 (fire, wear)
  last?: boolean;                 // put in when all the others were there and had settled: none of that is in it
  foot: boolean;                  // not a fixing: something standing on the ground. It presses and grips, and lifts off freely
  // ---- state, carried from step to step
  p: Float64Array;                // permanent set, in its own axes: 3 of movement, 3 of turn
  slip: number;                   // how far the worst-off fastener has been dragged in all, m
  press: number;                  // how hard the two were pressed together at the end of the last step, N: what friction and bearing go by
  // ---- results
  F: Vec3; Mo: Vec3;              // force and moment it puts on a, in the assembly's frame
  tension: number; shear: number; moment: number; util: number;
  pull: number; push: number;     // tension and shear as shares of its strength (what is left of `util` is levering)
  gone: boolean;                  // it has let go (the caller takes it out)
}
export const joint = (j: Pick<Joint, 'a' | 'b' | 'ra' | 'rb' | 'n' | 't' | 'kn' | 'ks' | 'len' | 'wide' | 'T' | 'V' | 'grip' | 'give'> & Partial<Joint>): Joint =>
  ({ left: 1, foot: false, ...j, p: new Float64Array(6), slip: 0, press: 0, F: [0, 0, 0], Mo: [0, 0, 0], tension: 0, shear: 0, moment: 0, util: 0, pull: 0, push: 0, gone: false });

const G = 9.81;
// Newmark: a little numerical damping (about 3% at 6 Hz), so that what is too quick for the time step dies away instead of ringing
const GAMMA = 0.6, BETA = 0.3025;
const VISCOUS = 0.0021;           // stiffness-proportional damping, s: 4% of critical at 6 Hz, as measured in timber houses
const AIRY = 0.4;                 // mass-proportional damping, 1/s
const SOFT = 0.02, OPEN = 1e-4;   // the stiffness left in a fixing the way it is giving, and in a foot that has lifted off, as a share of what it had
export const LEVER = 0.42;           // the lever arm of a yielding fixing, as a share of the size of the patch
const EASE = 0.4;                 // a pressed joint resists being levered open up to its pressure times this share of its length

export interface Structure {
  nodes: Node[]; joints: Joint[]; dt: number;
  settle(f: Float64Array): void;                      // as built: at rest under these loads, nothing in motion
  ease(e: number): void;                              // a fixing put in just now, between parts that may already have moved: it carries nothing yet
  step(f: Float64Array): boolean;                     // one step of dt under these loads; true if a fixing let go
  // The same in three parts, for when the loads depend on the outcome: a step is tried, perhaps again and again with other loads (each time from the same state), and then it stands.
  // Until then only the speeds of the nodes are up to date.
  begin(f: Float64Array): void; again(f: Float64Array): void; finish(): boolean;
  retime(dt: number): void;                           // steps of another length from here on
  // how readily node i gives when it is struck: the change of speed within a step (movement, turn) for a unit of impulse, 6 x 6. With what
  // it is fixed to behind it a heavy panel hardly gives; hanging by one screw it gives as easily as if it were loose.
  gives(i: number): Float64Array;
  drop(): void;                                       // it is not needed any more
  stats: { blocks: number; factors: number; its: number };
}

// ---------- the C version, and the memory its assemblies live in: blocks that are handed out, given back and used again ----------
interface Kern { memory: WebAssembly.Memory; __heap_base: WebAssembly.Global; settle(p: number): void; step(p: number, again: number): number; gives(p: number, i: number, C: number): void }
let kern: Kern | null | undefined, top = 0; const pool = new Map<number, number[]>();
export const FAST = { on: true };       // (the tests switch it off to compare)
function kernel(): Kern | null {
  if (kern !== undefined) return kern; kern = null;
  try { const s = atob(FRAME_WASM), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); kern = new WebAssembly.Instance(new WebAssembly.Module(b), {}).exports as unknown as Kern; top = (kern.__heap_base.value + 15) & ~15; } catch { /* no SIMD here: the loops below do it */ }
  return kern;
}
function take(size: number): [number, number] {
  let c = 2048; while (c < size) c *= c & (c - 1) ? 4 / 3 : 1.5; const l = pool.get(c); if (l?.length) return [l.pop()!, c];
  const p = top; top += c; const short = top - kern!.memory.buffer.byteLength; if (short > 0) kern!.memory.grow(Math.ceil(short / 65536) + 32); return [p, c];
}
const back = (p: number, c: number) => { const l = pool.get(c); if (l) l.push(p); else pool.set(c, [p]); };

export function createStructure(nodes: Node[], joints: Joint[], dt: number): Structure {
  const n = nodes.length, m = joints.length;

  // ---------- the order in which to eliminate the nodes: always the one with fewest neighbours left (minimum degree) ----------
  const near: Set<number>[] = nodes.map(() => new Set());
  for (const j of joints) if (j.b >= 0 && j.a !== j.b) { near[j.a].add(j.b); near[j.b].add(j.a); }
  const order = new Int32Array(n), place = new Int32Array(n).fill(-1);
  const cols: number[][] = [];                        // for each step, the nodes still to come that it touches
  {
    const live = near.map((s) => new Set(s)), buckets: Set<number>[] = [];
    const put = (i: number) => { const d = live[i].size; (buckets[d] ??= new Set()).add(i); }, take = (i: number, d: number) => { buckets[d]?.delete(i); };
    for (let i = 0; i < n; i++) put(i);
    for (let k = 0; k < n; k++) {
      let d = 0; while (!buckets[d]?.size) d++;
      const i = buckets[d].values().next().value as number; take(i, d); order[k] = i; place[i] = k;
      const nb = Array.from(live[i]);
      for (const a of nb) { take(a, live[a].size); live[a].delete(i); }
      for (let x = 0; x < nb.length; x++) for (let y = x + 1; y < nb.length; y++) { live[nb[x]].add(nb[y]); live[nb[y]].add(nb[x]); }
      for (const a of nb) put(a);
      cols.push(nb);
    }
  }
  // where every block below the diagonal is kept, column by column, and the list of updates the factorisation makes
  const at = new Map<number, number>(), colPtr = new Int32Array(n + 1), rowOf: number[] = [];
  for (let k = 0; k < n; k++) {
    const rows = cols[k].map((i) => place[i]).sort((x, y) => x - y);
    for (const r of rows) { at.set(r * n + k, rowOf.length); rowOf.push(r); }
    colPtr[k + 1] = rowOf.length;
  }
  const nb = rowOf.length, rows = Int32Array.from(rowOf);
  const upd: number[] = [], updPtr = new Int32Array(n + 1);      // [target block or -1 - diagonal, block i, block j]
  for (let k = 0; k < n; k++) {
    for (let x = colPtr[k]; x < colPtr[k + 1]; x++) for (let y = colPtr[k]; y <= x; y++) upd.push(x === y ? -1 - rows[x] : at.get(rows[x] * n + rows[y])!, x, y);
    updPtr[k + 1] = upd.length / 3;
  }
  const up = Int32Array.from(upd), Lo = new Float64Array(36 * nb), Dg = new Float64Array(36 * n);

  // ---------- each fixing's geometry: G takes the movement of its two nodes to its own stretch and turn (6 x 6 each) ----------
  const Ga = new Float64Array(36 * m), Gb = new Float64Array(36 * m), D = new Float64Array(6 * m), R = new Float64Array(9 * m), cap = new Float64Array(3 * m), soft = new Uint8Array(m), inK = new Uint8Array(m).fill(255), Dt = new Float64Array(36 * m);      // Dt: how a fixing that is giving still resists a further movement
  const pa = new Int32Array(m), pb = new Int32Array(m), off = new Int32Array(m);
  joints.forEach((j, e) => {
    const [nx, ny, nz] = j.n; let [tx, ty, tz] = j.t;
    const d = nx * tx + ny * ty + nz * tz; tx -= d * nx; ty -= d * ny; tz -= d * nz; let l = Math.hypot(tx, ty, tz);
    if (l < 1e-6) { if (Math.abs(nx) < 0.8) { tx = 0; ty = nz; tz = -ny; } else { tx = -nz; ty = 0; tz = nx; } l = Math.hypot(tx, ty, tz); }
    tx /= l; ty /= l; tz /= l;
    const ax = [nx, ny, nz, tx, ty, tz, ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx];
    R.set(ax, 9 * e);
    for (let r = 0; r < 3; r++) {
      const [x, y, z] = [ax[3 * r], ax[3 * r + 1], ax[3 * r + 2]];
      for (let c = 0; c < 3; c++) { Ga[36 * e + 6 * r + c] = -ax[3 * r + c]; Gb[36 * e + 6 * r + c] = ax[3 * r + c]; Ga[36 * e + 6 * (r + 3) + c + 3] = -ax[3 * r + c]; Gb[36 * e + 6 * (r + 3) + c + 3] = ax[3 * r + c]; }
      // row . (theta x r) = theta . (r x row)
      const w = (g: Float64Array, q: Vec3, s: number) => { g[36 * e + 6 * r + 3] = s * (q[1] * z - q[2] * y); g[36 * e + 6 * r + 4] = s * (q[2] * x - q[0] * z); g[36 * e + 6 * r + 5] = s * (q[0] * y - q[1] * x); };
      w(Ga, j.ra, -1); w(Gb, j.rb, 1);
    }
    // turning about n twists it (across the patch, in shear); about t opens it across its width; about s opens it along its length
    const L2 = j.len * j.len / 12, W2 = j.wide * j.wide / 12;
    D.set(j.foot ? [j.kn, j.ks, j.ks, 0, 0, 0] : [j.kn, j.ks, j.ks, j.ks * (L2 + W2), j.kn * W2, j.kn * L2], 6 * e);
    // levered along its length, across its width, or twisted. It turns about the edge that is pressed together, and the fasteners yield one
    // after another until all of them are pulling: a lever arm of nearly half the patch.
    cap.set([j.V * Math.max(Math.hypot(j.len, j.wide) / 3, 0.03), j.T * Math.max(LEVER * j.wide, 0.02), j.T * Math.max(LEVER * j.len, 0.04)], 3 * e);
    pa[e] = place[j.a]; pb[e] = j.b >= 0 ? place[j.b] : -1;
    off[e] = j.b >= 0 ? (pa[e] > pb[e] ? at.get(pa[e] * n + pb[e])! : at.get(pb[e] * n + pa[e])!) : -1;
  });

  let cm = 0, ck = 0; const pace = () => { cm = 1 / (BETA * dt * dt) + AIRY * GAMMA / (BETA * dt); ck = 1 + VISCOUS * GAMMA / (BETA * dt); }; pace();
  const stats = { blocks: nb + n, factors: 0, its: 0 };

  // ---------- assemble and factorise: L Lt = M cm + K ck ----------
  let moving = false;                                       // is the factorisation at hand the one for a step in motion?
  function factor(inertia: number, viscous: number) {
    stats.factors++; moving = inertia === cm;
    Lo.fill(0); Dg.fill(0);
    for (let k = 0; k < n; k++) {
      const o = nodes[order[k]], d = 36 * k;
      Dg[d] = Dg[d + 7] = Dg[d + 14] = o.m * inertia;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) Dg[d + 6 * (r + 3) + c + 3] = o.I[3 * r + c] * inertia;
    }
    const K = new Float64Array(6), KA = new Float64Array(36), KB = new Float64Array(36);
    for (let e = 0; e < m; e++) {
      const g = 36 * e, da = 36 * pa[e], two = pb[e] >= 0, db = 36 * pb[e], o = 36 * off[e], flip = pa[e] <= pb[e];
      if (soft[e] === 1 || soft[e] === 3) {
        // giving: soft the way it is being dragged, and still stiff every other way
        KA.fill(0); KB.fill(0);
        for (let r = 0; r < 6; r++) for (let k = 0; k < 6; k++) { const x = Dt[g + 6 * r + k] * viscous; if (x) for (let j = 0; j < 6; j++) { KA[6 * r + j] += x * Ga[g + 6 * k + j]; KB[6 * r + j] += x * Gb[g + 6 * k + j]; } }
        for (let r = 0; r < 6; r++) for (let i = 0; i < 6; i++) {
          const x = Ga[g + 6 * r + i], y = Gb[g + 6 * r + i];
          for (let j = 0; j < 6; j++) { Dg[da + 6 * i + j] += x * KA[6 * r + j]; if (two) { Dg[db + 6 * i + j] += y * KB[6 * r + j]; Lo[o + 6 * i + j] += flip ? y * KA[6 * r + j] : x * KB[6 * r + j]; } }
        }
        continue;
      }
      const s = (soft[e] === 2 ? OPEN : 1) * viscous; for (let r = 0; r < 6; r++) K[r] = D[6 * e + r] * s;
      for (let r = 0; r < 6; r++) { const k = K[r]; for (let i = 0; i < 6; i++) { const x = k * Ga[g + 6 * r + i]; if (x) for (let j = 0; j < 6; j++) Dg[da + 6 * i + j] += x * Ga[g + 6 * r + j]; } }
      if (!two) continue;
      const hi = flip ? Gb : Ga, lo = flip ? Ga : Gb;
      for (let r = 0; r < 6; r++) { const k = K[r]; for (let i = 0; i < 6; i++) {
        const x = k * Gb[g + 6 * r + i], y = k * hi[g + 6 * r + i];
        for (let j = 0; j < 6; j++) { Dg[db + 6 * i + j] += x * Gb[g + 6 * r + j]; Lo[o + 6 * i + j] += y * lo[g + 6 * r + j]; }
      } }
    }
    for (let k = 0; k < n; k++) {
      const d = 36 * k;
      for (let c = 0; c < 6; c++) {                   // the diagonal block, in place
        let s = Dg[d + 7 * c]; for (let j = 0; j < c; j++) s -= Dg[d + 6 * c + j] * Dg[d + 6 * c + j];
        const l = Math.sqrt(s > 1e-9 ? s : 1e-9); Dg[d + 7 * c] = l;
        for (let r = c + 1; r < 6; r++) { let t = Dg[d + 6 * r + c]; for (let j = 0; j < c; j++) t -= Dg[d + 6 * r + j] * Dg[d + 6 * c + j]; Dg[d + 6 * r + c] = t / l; }
      }
      const l00 = 1 / Dg[d], l10 = Dg[d + 6], l11 = 1 / Dg[d + 7], l20 = Dg[d + 12], l21 = Dg[d + 13], l22 = 1 / Dg[d + 14], l30 = Dg[d + 18], l31 = Dg[d + 19], l32 = Dg[d + 20], l33 = 1 / Dg[d + 21],
        l40 = Dg[d + 24], l41 = Dg[d + 25], l42 = Dg[d + 26], l43 = Dg[d + 27], l44 = 1 / Dg[d + 28], l50 = Dg[d + 30], l51 = Dg[d + 31], l52 = Dg[d + 32], l53 = Dg[d + 33], l54 = Dg[d + 34], l55 = 1 / Dg[d + 35];
      for (let b = 36 * colPtr[k], end = 36 * colPtr[k + 1]; b < end; b += 6) {      // each row of the blocks under it
        const x0 = Lo[b] * l00, x1 = (Lo[b + 1] - x0 * l10) * l11, x2 = (Lo[b + 2] - x0 * l20 - x1 * l21) * l22, x3 = (Lo[b + 3] - x0 * l30 - x1 * l31 - x2 * l32) * l33,
          x4 = (Lo[b + 4] - x0 * l40 - x1 * l41 - x2 * l42 - x3 * l43) * l44;
        Lo[b] = x0; Lo[b + 1] = x1; Lo[b + 2] = x2; Lo[b + 3] = x3; Lo[b + 4] = x4; Lo[b + 5] = (Lo[b + 5] - x0 * l50 - x1 * l51 - x2 * l52 - x3 * l53 - x4 * l54) * l55;
      }
      for (let u = updPtr[k]; u < updPtr[k + 1]; u++) {
        const t = up[3 * u], x = 36 * up[3 * u + 1], y = 36 * up[3 * u + 2], T = t < 0 ? Dg : Lo, o = t < 0 ? 36 * (-1 - t) : 36 * t;
        for (let r = 0; r < 6; r++) {
          const i = x + 6 * r, w = o + 6 * r, a0 = Lo[i], a1 = Lo[i + 1], a2 = Lo[i + 2], a3 = Lo[i + 3], a4 = Lo[i + 4], a5 = Lo[i + 5];
          T[w] -= a0 * Lo[y] + a1 * Lo[y + 1] + a2 * Lo[y + 2] + a3 * Lo[y + 3] + a4 * Lo[y + 4] + a5 * Lo[y + 5];
          T[w + 1] -= a0 * Lo[y + 6] + a1 * Lo[y + 7] + a2 * Lo[y + 8] + a3 * Lo[y + 9] + a4 * Lo[y + 10] + a5 * Lo[y + 11];
          T[w + 2] -= a0 * Lo[y + 12] + a1 * Lo[y + 13] + a2 * Lo[y + 14] + a3 * Lo[y + 15] + a4 * Lo[y + 16] + a5 * Lo[y + 17];
          T[w + 3] -= a0 * Lo[y + 18] + a1 * Lo[y + 19] + a2 * Lo[y + 20] + a3 * Lo[y + 21] + a4 * Lo[y + 22] + a5 * Lo[y + 23];
          T[w + 4] -= a0 * Lo[y + 24] + a1 * Lo[y + 25] + a2 * Lo[y + 26] + a3 * Lo[y + 27] + a4 * Lo[y + 28] + a5 * Lo[y + 29];
          T[w + 5] -= a0 * Lo[y + 30] + a1 * Lo[y + 31] + a2 * Lo[y + 32] + a3 * Lo[y + 33] + a4 * Lo[y + 34] + a5 * Lo[y + 35];
        }
      }
    }
    inK.set(soft);
  }
  const y = new Float64Array(6 * n);
  function solve(r: Float64Array, x: Float64Array) {        // r and x are in the nodes' own order
    for (let k = 0; k < n; k++) { const o = 6 * order[k]; for (let c = 0; c < 6; c++) y[6 * k + c] = r[o + c]; }
    for (let k = 0; k < n; k++) {
      const d = 36 * k, o = 6 * k;
      for (let c = 0; c < 6; c++) { let s = y[o + c]; for (let j = 0; j < c; j++) s -= Dg[d + 6 * c + j] * y[o + j]; y[o + c] = s / Dg[d + 7 * c]; }
      for (let b = colPtr[k]; b < colPtr[k + 1]; b++) { const w = 6 * rows[b], l = 36 * b; for (let r2 = 0; r2 < 6; r2++) { const i = l + 6 * r2; y[w + r2] -= Lo[i] * y[o] + Lo[i + 1] * y[o + 1] + Lo[i + 2] * y[o + 2] + Lo[i + 3] * y[o + 3] + Lo[i + 4] * y[o + 4] + Lo[i + 5] * y[o + 5]; } }
    }
    for (let k = n - 1; k >= 0; k--) {
      const d = 36 * k, o = 6 * k;
      for (let b = colPtr[k]; b < colPtr[k + 1]; b++) { const w = 6 * rows[b], l = 36 * b; for (let r2 = 0; r2 < 6; r2++) { const v = y[w + r2], i = l + 6 * r2; y[o] -= Lo[i] * v; y[o + 1] -= Lo[i + 1] * v; y[o + 2] -= Lo[i + 2] * v; y[o + 3] -= Lo[i + 3] * v; y[o + 4] -= Lo[i + 4] * v; y[o + 5] -= Lo[i + 5] * v; } }
      for (let c = 5; c >= 0; c--) { let s = y[o + c]; for (let j = c + 1; j < 6; j++) s -= Dg[d + 6 * j + c] * y[o + j]; y[o + c] = s / Dg[d + 7 * c]; }
    }
    for (let k = 0; k < n; k++) { const o = 6 * order[k]; for (let c = 0; c < 6; c++) x[o + c] = y[6 * k + c]; }
  }

  // ---------- what every fixing carries for a given movement; past its strength it gives ----------
  const q = new Float64Array(6 * n), v = new Float64Array(6 * n), acc = new Float64Array(6 * n), res = new Float64Array(6 * n), dq = new Float64Array(6 * n), q0 = new Float64Array(6 * n), v0 = new Float64Array(6 * n);
  const loc = new Float64Array(6 * m), set = new Float64Array(6 * m), drag = new Float64Array(m);       // forces in each fixing's own axes, its set, how far it was dragged this step
  // `s`: what is left of each component's stiffness after it has been brought back to its strength; `g`: which way that strength is exceeded
  const gd = new Float64Array(6), sc = new Float64Array(6);
  function tangent(e: number) {
    const o = 6 * e, t = 36 * e; let gg = 0; for (let r = 0; r < 6; r++) { sc[r] = D[o + r] * Math.max(sc[r], SOFT); gd[r] *= sc[r]; }
    for (let r = 0; r < 6; r++) if (sc[r] > 0) gg += gd[r] * gd[r] / sc[r];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) Dt[t + 6 * r + c] = (r === c ? sc[r] : 0) - (gg > 0 ? (1 - SOFT) * gd[r] * gd[c] / gg : 0);
  }
  function forces(damped: boolean, give: boolean) {
    for (let e = 0; e < m; e++) {
      const j = joints[e], ia = 6 * j.a, ib = 6 * j.b, g = 36 * e, o = 6 * e;
      let f0 = 0, f1 = 0, f2 = 0, f3 = 0, f4 = 0, f5 = 0;
      for (let r = 0; r < 6; r++) {
        let s = 0, w = 0;
        for (let c = 0; c < 6; c++) { s += Ga[g + 6 * r + c] * q[ia + c]; if (damped) w += Ga[g + 6 * r + c] * v[ia + c]; }
        if (ib >= 0) for (let c = 0; c < 6; c++) { s += Gb[g + 6 * r + c] * q[ib + c]; if (damped) w += Gb[g + 6 * r + c] * v[ib + c]; }
        const f = D[o + r] * (s - j.p[r] + VISCOUS * w);
        if (r === 0) f0 = f; else if (r === 1) f1 = f; else if (r === 2) f2 = f; else if (r === 3) f3 = f; else if (r === 4) f4 = f; else f5 = f;
      }
      if (j.foot) {
        // standing on the ground: it can only press, and it slides when pushed across harder than it grips
        soft[e] = 0; drag[e] = 0; for (let r = 0; r < 6; r++) set[o + r] = 0;
        if (f0 >= 0) { set[o + 1] = f1 / D[o + 1]; set[o + 2] = f2 / D[o + 2]; f0 = f1 = f2 = 0; soft[e] = 2; }
        else { const sh = Math.hypot(f1, f2), most = j.press * j.grip; if (sh > most) { const k = most / sh; set[o + 1] = f1 * (1 - k) / D[o + 1]; set[o + 2] = f2 * (1 - k) / D[o + 2]; gd.fill(0); gd[1] = f1 / sh; gd[2] = f2 / sh; sc.fill(0); sc[0] = 1; sc[1] = sc[2] = k; tangent(e); f1 *= k; f2 *= k; soft[e] = 3; } }
        loc[o] = f0; loc[o + 1] = f1; loc[o + 2] = f2; loc[o + 3] = loc[o + 4] = loc[o + 5] = 0; continue;
      }
      // Pressed together, the two parts bear on each other and grip: friction takes shear first, and the pressure can shift
      // towards one edge to resist a moment before any fastener is pulled. What is left over falls to the fasteners.
      const press = j.press, sh = Math.hypot(f1, f2), hold = j.grip * press, e3 = hold * (j.len + j.wide) / 4, e4 = EASE * j.wide * press, e5 = EASE * j.len * press;
      const a3 = Math.abs(f3), a4 = Math.abs(f4), a5 = Math.abs(f5), te = f0 > 0 ? f0 : 0, ve = sh > hold ? sh - hold : 0, m3 = a3 > e3 ? a3 - e3 : 0, m4 = a4 > e4 ? a4 - e4 : 0, m5 = a5 > e5 ? a5 - e5 : 0;
      const worn = j.left * (1 - 0.5 * Math.min(1, j.slip / j.give) ** 2);       // a fastener that has been dragged holds less
      const u = (Math.hypot(te / j.T, ve / j.V) + m3 / cap[3 * e] + m4 / cap[3 * e + 1] + m5 / cap[3 * e + 2]) / Math.max(worn, 1e-3);
      j.util = u; soft[e] = 0; drag[e] = 0; for (let r = 0; r < 6; r++) set[o + r] = 0;
      let t1 = te, v1 = ve, x3 = m3, x4 = m4, x5 = m5;
      if (u > 1 && give) {
        // It gives. What it carries is brought back to its strength by the shortest way there is, measured in the energy it takes, which is
        // the way a yielding fixing really goes; the difference has gone into dragging it.
        const d0 = D[o], d1 = D[o + 1], d3 = D[o + 3], d4 = D[o + 4], d5 = D[o + 5], w = Math.max(worn, 1e-3), c3 = cap[3 * e], c4 = cap[3 * e + 1], c5 = cap[3 * e + 2];
        let g0 = 0, gv = 0, g3 = 0, g4 = 0, g5 = 0, dd = 1;
        for (let it = 0; it < 12; it++) {
          const h = Math.hypot(t1 / j.T, v1 / j.V), over = (h + x3 / c3 + x4 / c4 + x5 / c5) / w - 1; if (it && over < 1e-6) break;
          g0 = h > 0 ? t1 / (j.T * j.T * h) / w : 0; gv = h > 0 ? v1 / (j.V * j.V * h) / w : 0; g3 = x3 > 0 ? 1 / c3 / w : 0; g4 = x4 > 0 ? 1 / c4 / w : 0; g5 = x5 > 0 ? 1 / c5 / w : 0;
          dd = d0 * g0 * g0 + d1 * gv * gv + d3 * g3 * g3 + d4 * g4 * g4 + d5 * g5 * g5; const l = over / dd;
          t1 = Math.max(0, t1 - l * d0 * g0); v1 = Math.max(0, v1 - l * d1 * gv); x3 = Math.max(0, x3 - l * d3 * g3); x4 = Math.max(0, x4 - l * d4 * g4); x5 = Math.max(0, x5 - l * d5 * g5);
        }
        const ks = sh > 0 ? (v1 + Math.min(sh, hold)) / sh : 1, n0 = te ? t1 : f0, n1 = f1 * ks, n2 = f2 * ks, n3 = Math.sign(f3) * (x3 + Math.min(a3, e3)), n4 = Math.sign(f4) * (x4 + Math.min(a4, e4)), n5 = Math.sign(f5) * (x5 + Math.min(a5, e5));
        set[o] = (f0 - n0) / d0; set[o + 1] = (f1 - n1) / d1; set[o + 2] = (f2 - n2) / d1; set[o + 3] = (f3 - n3) / d3; set[o + 4] = (f4 - n4) / d4; set[o + 5] = (f5 - n5) / d5;
        gd[0] = g0; gd[1] = sh > 0 ? gv * f1 / sh : 0; gd[2] = sh > 0 ? gv * f2 / sh : 0; gd[3] = g3 * Math.sign(f3); gd[4] = g4 * Math.sign(f4); gd[5] = g5 * Math.sign(f5);
        sc[0] = sc[3] = sc[4] = sc[5] = 1; sc[1] = sc[2] = ks; tangent(e);
        f0 = n0; f1 = n1; f2 = n2; f3 = n3; f4 = n4; f5 = n5; soft[e] = 1;
        drag[e] = Math.hypot(set[o], set[o + 1], set[o + 2]) + Math.hypot(set[o + 3] * j.len / 2, set[o + 4] * j.wide / 2, set[o + 5] * j.len / 2);
      }
      j.tension = t1; j.shear = v1; j.moment = Math.hypot(x3, x4, x5); j.pull = t1 / j.T; j.push = v1 / j.V;
      loc[o] = f0; loc[o + 1] = f1; loc[o + 2] = f2; loc[o + 3] = f3; loc[o + 4] = f4; loc[o + 5] = f5;
    }
  }
  // the loads less the inertia plus what the fixings put on each node: nothing, when the step is solved
  function residual(f: Float64Array, moving: boolean) {
    for (let i = 0; i < n; i++) {
      const o = nodes[i], k = 6 * i, I = o.I;
      if (!moving) { for (let c = 0; c < 6; c++) res[k + c] = f[k + c]; continue; }
      const a = [0, 0, 0, 0, 0, 0]; for (let c = 0; c < 6; c++) a[c] = acc[k + c] + AIRY * v[k + c];
      res[k] = f[k] - o.m * a[0]; res[k + 1] = f[k + 1] - o.m * a[1]; res[k + 2] = f[k + 2] - o.m * a[2];
      res[k + 3] = f[k + 3] - I[0] * a[3] - I[1] * a[4] - I[2] * a[5]; res[k + 4] = f[k + 4] - I[3] * a[3] - I[4] * a[4] - I[5] * a[5]; res[k + 5] = f[k + 5] - I[6] * a[3] - I[7] * a[4] - I[8] * a[5];
    }
    // the force on a node is minus the gradient of the stretch it causes, times the force in the fixing
    for (let e = 0; e < m; e++) {
      const ia = 6 * joints[e].a, ib = 6 * joints[e].b, g = 36 * e, o = 6 * e;
      for (let r = 0; r < 6; r++) { const s = loc[o + r]; if (!s) continue; for (let c = 0; c < 6; c++) { res[ia + c] -= Ga[g + 6 * r + c] * s; if (ib >= 0) res[ib + c] -= Gb[g + 6 * r + c] * s; } }
    }
  }
  function out() {                                          // the forces back in the assembly's frame, for whoever wants them
    for (let e = 0; e < m; e++) {
      const j = joints[e], o = 6 * e, r = 9 * e;
      for (let c = 0; c < 3; c++) { j.F[c] = R[r + c] * loc[o] + R[r + 3 + c] * loc[o + 1] + R[r + 6 + c] * loc[o + 2]; j.Mo[c] = R[r + c] * loc[o + 3] + R[r + 3 + c] * loc[o + 4] + R[r + 6 + c] * loc[o + 5]; }
    }
  }
  const bear = () => { for (let e = 0; e < m; e++) joints[e].press = Math.max(0, -loc[6 * e]); };
  const load = (from: 'q' | 'v' | 'a', to: Float64Array) => { for (let i = 0; i < n; i++) to.set(nodes[i][from], 6 * i); };
  const small = (f: Float64Array, tight: number) => {                      // is what is left over nothing to speak of?
    for (let i = 0; i < n; i++) { const k = 6 * i, w = tight * (nodes[i].m * G + Math.abs(f[k]) + Math.abs(f[k + 1]) + Math.abs(f[k + 2])) + 100 * tight; for (let c = 0; c < 6; c++) if (Math.abs(res[k + c]) > w) return false; }
    return true;
  };

  function settle(f: Float64Array) {
    // As it stands when it has been built and left: the loads are on, nothing is moving. A trace of inertia keeps an assembly that is
    // not held to the ground from drifting off (its loads add up to nothing anyway).
    soft.fill(0); for (let i = 0; i < n; i++) { nodes[i].v.fill(0); nodes[i].a.fill(0); }
    load('q', q); v.fill(0); acc.fill(0);
    for (let it = 0; it < 16; it++) {
      forces(false, true); bear(); forces(false, true); residual(f, false); if (it && small(f, 1e-6)) break;
      let same = true; for (let e = 0; e < m; e++) if (soft[e] !== inK[e]) { same = false; break; }
      if (!it || !same) factor(20, 1);
      solve(res, dq); for (let k = 0; k < q.length; k++) q[k] += dq[k];
    }
    forces(false, true);
    for (let e = 0; e < m; e++) for (let r = 0; r < 6; r++) joints[e].p[r] += set[6 * e + r];        // (settling in does not wear a fixing)
    bear();
    for (let i = 0; i < n; i++) for (let c = 0; c < 6; c++) nodes[i].q[c] = q[6 * i + c];
    out(); inK.fill(255); moving = false;
  }

  function ease(e: number) {
    const j = joints[e], g = 36 * e;
    for (let r = 0; r < 6; r++) { let s = 0; for (let c = 0; c < 6; c++) { s += Ga[g + 6 * r + c] * nodes[j.a].q[c]; if (j.b >= 0) s += Gb[g + 6 * r + c] * nodes[j.b].q[c]; } j.p[r] = s; }
  }

  const kp = new Float64Array(6 * m), kslip = new Float64Array(m), kpress = new Float64Array(m); let begun = 0;
  function go(f: Float64Array, again: boolean) {
    if (again) joints.forEach((j, e) => { for (let r = 0; r < 6; r++) j.p[r] = kp[6 * e + r]; j.slip = kslip[e]; j.press = kpress[e]; });
    else {
      joints.forEach((j, e) => { for (let r = 0; r < 6; r++) kp[6 * e + r] = j.p[r]; kslip[e] = j.slip; kpress[e] = j.press; }); load('q', q0); load('v', v0); load('a', acc);
      // where it would get to with no change of acceleration forced on it: Newmark's history terms
      for (let k = 0; k < q.length; k++) { q0[k] += dt * v0[k] + dt * dt * (0.5 - BETA) * acc[k]; v0[k] += dt * (1 - GAMMA) * acc[k]; } load('q', q);
    }
    const move = () => { for (let k = 0; k < q.length; k++) { acc[k] = (q[k] - q0[k]) / (BETA * dt * dt); v[k] = v0[k] + GAMMA * dt * acc[k]; } };
    // Newton's method: move by what the present stiffness says is missing, look at what is left, and again. Where that overshoots (a
    // fixing has just begun to give, a foot has come down) only part of the way is taken. Working the stiffness out afresh is most of the
    // work, so it is kept, from step to step too, for as long as it does its job: until more than one fixing in a hundred has begun or ceased to give, or it leaves more than a fifth over.
    const missing = () => { let x = 0; for (let i = 0; i < n; i++) { const k = 6 * i, o = nodes[i], J = (o.I[0] + o.I[4] + o.I[8]) / 3; x += (res[k] * res[k] + res[k + 1] * res[k + 1] + res[k + 2] * res[k + 2]) / o.m + (res[k + 3] * res[k + 3] + res[k + 4] * res[k + 4] + res[k + 5] * res[k + 5]) / J; } return x; };
    const look = () => { move(); forces(true, true); residual(f, true); return missing(); }, by = (w: number) => { for (let k = 0; k < q.length; k++) q[k] += w * dq[k]; };
    let it = 0, poor = false, left = look(); if (!again) begun = left; const most = n > 200 ? 6 : n > 100 ? 9 : 12;      // (a big one that is coming apart all over: what is still missing then is made up for in the next step)
    for (; it < most; it++) {
      let giving = false, few = 0; for (let e = 0; e < m; e++) { if (soft[e] === 1 || soft[e] === 3) giving = true; if (soft[e] !== inK[e]) few++; }
      if (it && (small(f, giving ? 1e-3 : 2e-4) || (giving && left < 1e-3 * begun))) break;         // (coming apart, it is near enough when a thirtieth of what was missing is left)
      const fresh = !moving || few > m / 100 || poor; if (fresh) factor(cm, ck);
      solve(res, dq); by(1); let now = look();
      if (!fresh && now > 0.25 * left) { by(-1); look(); factor(cm, ck); solve(res, dq); by(1); now = look(); }
      let part = 1, best = now, at = 1;
      for (let h = 0; h < 4 && now > 0.9 * left; h++) { const to = part / 2; by(to - part); part = to; now = look(); if (now < best) { best = now; at = part; } }
      if (at !== part) { by(at - part); now = look(); }
      poor = now > 0.04 * left; left = now;
    }
    stats.its = it; bear();
    for (let e = 0; e < m; e++) {
      const j = joints[e]; if (!soft[e]) continue;
      if (j.foot) { for (let r = 0; r < 3; r++) j.p[r] += set[6 * e + r]; continue; }
      for (let r = 0; r < 6; r++) j.p[r] += set[6 * e + r];
      j.slip += drag[e];
    }
    for (let i = 0; i < n; i++) for (let c = 0; c < 6; c++) nodes[i].v[c] = v[6 * i + c];
  }
  function finish(): boolean {
    let gone = false; for (const j of joints) if (!j.foot && j.slip > j.give) { j.gone = true; gone = true; } out();
    for (let i = 0; i < n; i++) { const o = nodes[i], k = 6 * i; for (let c = 0; c < 6; c++) { o.q[c] = q[k + c]; o.v[c] = v[k + c]; o.a[c] = acc[k + c]; } }
    return gone;
  }
  const begin = (f: Float64Array) => go(f, false), again = (f: Float64Array) => go(f, true), step = (f: Float64Array) => { begin(f); return finish(); };
  const unit = new Float64Array(6 * n), got = new Float64Array(6 * n);
  function gives(i: number) {
    if (!moving) factor(cm, ck); const C = new Float64Array(36), k = GAMMA / (BETA * dt * dt);
    for (let c = 0; c < 6; c++) { unit.fill(0); unit[6 * i + c] = 1; solve(unit, got); for (let r = 0; r < 6; r++) C[6 * r + c] = got[6 * i + r] * k; }
    return C;
  }
  // Finding at one go how a thing comes to rest can fail where a fixing or two are asked for more than they hold: the answer runs away. It is then let down slowly instead, the loads
  // coming on bit by bit and what has started to move being stopped again and again.
  const sound = () => nodes.every((o) => { for (let r = 0; r < 6; r++) if (!(Math.abs(o.q[r]) < (r < 3 ? 0.5 : 0.7))) return false; return true; });
  function rest(f: Float64Array, once: (f: Float64Array) => void, by: (f: Float64Array) => boolean) {
    const q1 = nodes.map((o) => Float64Array.from(o.q)), p1 = joints.map((j) => Float64Array.from(j.p)), s1 = joints.map((j) => j.slip), still = () => { for (const o of nodes) { o.v.fill(0); o.a.fill(0); } joints.forEach((j, e) => { j.slip = s1[e]; j.gone = false; }); }; once(f); if (sound()) return;
    nodes.forEach((o, i) => o.q.set(q1[i])); joints.forEach((j, e) => { j.p.set(p1[e]); j.press = 0; }); still(); const g = new Float64Array(f.length), N = 120; for (let k = 1; k <= N; k++) { const w = Math.min(1, k / (0.6 * N)); for (let i = 0; i < f.length; i++) g[i] = f[i] * w; by(g); still(); }
    if (!sound()) { nodes.forEach((o, i) => o.q.set(q1[i])); joints.forEach((j, e) => { j.p.set(p1[e]); j.press = 0; j.util = 0; j.F = [0, 0, 0]; j.Mo = [0, 0, 0]; }); still(); }      // (then it simply starts from where it was built)
  }
  // As it is built: first the frame and the floors, which settle under their own weight; then the windows and the façade, set into that as it stands.
  const late = joints.flatMap((j, e) => (j.last ? [e] : [])), built = (once: () => void) => { once(); if (late.length) for (let k = 0; k < 2; k++) { for (const e of late) { ease(e); joints[e].press = 0; } once(); } };
  // ---------- the same in C: everything it needs in one block of its memory ----------
  const k = FAST.on ? kernel() : null; if (k) {
    const I32 = ['order', 'colPtr', 'rows', 'updPtr', 'up', 'ia', 'ib', 'pa', 'pb', 'off'], U8 = ['soft', 'inK', 'foot'], F64 = ['Ga', 'Gb', 'D', 'Dt', 'cap', 'Lo', 'Dg', 'Lt', 'mass', 'I', 'q', 'v', 'acc', 'res', 'dq', 'q0', 'v0', 'f', 'y', 'loc', 'set', 'drag', 'p', 'slip', 'press', 'T', 'V', 'grip', 'give', 'left', 'len', 'wide', 'util', 'tension', 'shear', 'moment', 'pull', 'push', 'kp', 'kslip', 'kpress'];
    let widest = 1; for (let c = 0; c < n; c++) widest = Math.max(widest, colPtr[c + 1] - colPtr[c]);
    const size: Record<string, number> = { order: n, colPtr: n + 1, rows: nb, updPtr: n + 1, up: up.length, ia: m, ib: m, pa: m, pb: m, off: m, soft: m, inK: m, foot: m, Ga: 36 * m, Gb: 36 * m, D: 6 * m, Dt: 36 * m, cap: 3 * m, Lo: 36 * nb, Dg: 36 * n, Lt: 36 * widest, mass: n, I: 9 * n, loc: 6 * m, set: 6 * m, p: 6 * m, kp: 6 * m };
    for (const x of ['q', 'v', 'acc', 'res', 'dq', 'q0', 'v0', 'f', 'y']) size[x] = 6 * n; const len = (x: string) => size[x] ?? m, head = 352, at0: Record<string, number> = {}; let end = head;
    for (const x of F64) { at0[x] = end; end += 8 * len(x); } for (const x of I32) { at0[x] = end; end += 4 * len(x); } for (const x of U8) { at0[x] = end; end += len(x); } const got36 = (end + 7) & ~7; end = got36 + 288;
    const [P, room] = take(end); let buf: ArrayBufferLike | null = null, H: Int32Array, W: Float64Array, B: Uint8Array; const F: Record<string, Float64Array> = {};
    const see = () => { if (buf === k.memory.buffer) return; buf = k.memory.buffer; H = new Int32Array(buf, P, 62); W = new Float64Array(buf, P + 248, 12); B = new Uint8Array(buf, P + at0.inK, m); for (const x of F64) F[x] = new Float64Array(buf, P + at0[x], len(x)); };
    see(); new Uint8Array(k.memory.buffer, P, end).fill(0); H![0] = n; H![1] = m; H![2] = nb; [...I32, ...U8, ...F64].forEach((x, i) => { H[8 + i] = P + at0[x]; });
    const ints: Record<string, ArrayLike<number>> = { order, colPtr, rows, updPtr, up, ia: joints.map((j) => j.a), ib: joints.map((j) => j.b), pa, pb, off }; for (const x of I32) new Int32Array(k.memory.buffer, P + at0[x], len(x)).set(ints[x]);
    B!.fill(255); new Uint8Array(k.memory.buffer, P + at0.foot, m).set(joints.map((j) => +j.foot)); F.Ga.set(Ga); F.Gb.set(Gb); F.D.set(D); F.cap.set(cap); nodes.forEach((o, i) => { F.mass[i] = o.m; for (let c = 0; c < 9; c++) F.I[9 * i + c] = o.I[c]; });
    joints.forEach((j, e) => { F.give[e] = j.give; F.len[e] = j.len; F.wide[e] = j.wide; });
    const timing = () => { W[0] = dt; W[1] = cm; W[2] = ck; W[3] = GAMMA; W[4] = BETA; W[5] = VISCOUS; W[6] = AIRY; W[7] = SOFT; W[8] = OPEN; W[9] = EASE; W[10] = G; }; timing();
    const enter = (f: Float64Array) => { see(); const { q: a, v: b, acc: c } = F; nodes.forEach((o, i) => { const s = 6 * i; for (let r = 0; r < 6; r++) { a[s + r] = o.q[r]; b[s + r] = o.v[r]; c[s + r] = o.a[r]; } }); F.f.set(f); for (let e = 0; e < m; e++) { const j = joints[e]; F.T[e] = j.T; F.V[e] = j.V; F.grip[e] = j.grip; F.left[e] = j.left; F.press[e] = j.press; F.slip[e] = j.slip; for (let r = 0; r < 6; r++) F.p[6 * e + r] = j.p[r]; } };
    const leave = () => {
      const { q: a, v: b, acc: c, loc: l } = F; for (let i = 0; i < n; i++) { const o = nodes[i], s = 6 * i; for (let r = 0; r < 6; r++) { o.q[r] = a[s + r]; o.v[r] = b[s + r]; o.a[r] = c[s + r]; } }
      for (let e = 0; e < m; e++) {
        const j = joints[e], o = 6 * e, r = 9 * e; for (let x = 0; x < 6; x++) j.p[x] = F.p[o + x]; j.slip = F.slip[e]; j.press = F.press[e]; if (!j.foot) { j.util = F.util[e]; j.tension = F.tension[e]; j.shear = F.shear[e]; j.moment = F.moment[e]; j.pull = F.pull[e]; j.push = F.push[e]; if (j.slip > j.give) j.gone = true; }
        for (let x = 0; x < 3; x++) { j.F[x] = R[r + x] * l[o] + R[r + 3 + x] * l[o + 1] + R[r + 6 + x] * l[o + 2]; j.Mo[x] = R[r + x] * l[o + 3] + R[r + 3 + x] * l[o + 4] + R[r + 6 + x] * l[o + 5]; }
      } stats.factors = H[4]; stats.its = H[5];
    };
    // (only the speeds are copied out until the step stands: the memory of the C version keeps the rest)
    const speeds = () => { see(); const b = F.v; for (let i = 0; i < n; i++) { const o = nodes[i].v, s = 6 * i; for (let r = 0; r < 6; r++) o[r] = b[s + r]; } }; let gone = 0;
    const beginC = (f: Float64Array) => { enter(f); gone = k.step(P, 0); speeds(); }, againC = (f: Float64Array) => { see(); F.f.set(f); gone = k.step(P, 1); speeds(); }, finishC = () => { see(); leave(); return !!gone; }, stepC = (f: Float64Array) => { beginC(f); return finishC(); }; let live = true; const drop = () => { if (live) { live = false; back(P, room); } };
    return {
      nodes, joints, get dt() { return dt; }, ease, stats, drop, begin: beginC, again: againC, finish: finishC,
      settle(f) { built(() => rest(f, (g) => { enter(g); k.settle(P); see(); leave(); for (const o of nodes) { o.v.fill(0); o.a.fill(0); } }, stepC)); },
      step: stepC,
      retime(d) { if (d === dt) return; dt = d; pace(); see(); timing(); H[3] = 0; B.fill(255); },
      gives(i) { see(); k.gives(P, i, P + got36); see(); return new Float64Array(k.memory.buffer, P + got36, 36).slice(); },
    };
  }
  return { nodes, joints, get dt() { return dt; }, settle: (f: Float64Array) => built(() => rest(f, settle, step)), ease, step, begin, again, finish, drop() { /* nothing to give back */ }, retime(d) { if (d === dt) return; dt = d; pace(); inK.fill(255); moving = false; }, gives, stats };
}
