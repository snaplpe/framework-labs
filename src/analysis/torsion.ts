// The torsion constant J of a cross-section, worked out from its outline.
//
// J is what resists twisting (torque = G·J × twist per metre). Unlike area or second moment it cannot be had by adding up
// strips: it needs Saint-Venant's torsion problem solved over the section. Here that is done the standard way, with the warping
// function ω (how far each point of the section moves along the member when it twists):
//
//     J = the smallest value of  ∫ (∂ω/∂y − z)² + (∂ω/∂z + y)² dA  over all ω
//
// on a grid of rectangles laid over the section, fine enough to have several cells through the thinnest wall. Grid lines are put
// through every corner of the outline, so straight walls fall exactly on cell edges; a cell the outline cuts through (a fillet, a
// round, a sloping side) counts for the share of it that is inside. Holes need nothing special.
//
// Checked in tests/torsion.test.ts against closed-form answers (rectangles, round bar, tube, triangle, thin box, thin strip) and
// against the values published for rolled steel sections.

import { dissection, factorSparse, gather, put, solveSparse } from './sparse.ts';

type Ring = number[][];

const areaOf = (r: Ring): number => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return Math.abs(s) / 2; };
const lengthOf = (r: Ring): number => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += Math.hypot(q[0] - p[0], q[1] - p[1]); } return s; };

/** Grid lines through every corner, with the gaps between them cut down to no more than h. */
function gridLines(rings: Ring[], k: 0 | 1, h: number): Float64Array {
  const at = rings.flat().map((p) => p[k]).sort((a, b) => a - b), span = at[at.length - 1] - at[0], out: number[] = [at[0]];
  let last = at[0];
  for (const v of at) {
    if (v - last <= 1e-9 * span) continue;
    const parts = Math.ceil((v - last) / h - 1e-9);
    for (let i = 1; i <= parts; i++) out.push(last + (v - last) * i / parts);
    last = v;
  }
  return Float64Array.from(out);
}

/**
 * The torsion constant of the section inside `outer` and outside every one of `holes`, each a closed outline of [y, z] points
 * (either way round), in the fourth power of whatever unit the points are in.
 * `fineness`: about how many cells go through the thickness of the section's walls.
 */
export function torsionConstant(outer: Ring, holes: Ring[] = [], fineness = 10): number {
  const rings = [outer, ...holes];
  for (const r of rings) if (!Array.isArray(r) || r.length < 3 || r.some((p) => !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) throw new Error('an outline needs at least three points, each two numbers');
  const A = areaOf(outer) - holes.reduce((s, r) => s + areaOf(r), 0), P = rings.reduce((s, r) => s + lengthOf(r), 0);
  if (!(A > 1e-12 * P * P)) throw new Error('the outline has no area');

  // about the middle of the section, so that far-off coordinates cost no digits (J does not depend on where it is worked out about)
  const cy = outer.reduce((s, p) => s + p[0], 0) / outer.length, cz = outer.reduce((s, p) => s + p[1], 0) / outer.length;
  const moved = rings.map((r) => r.map((p) => [p[0] - cy, p[1] - cz]));

  // 2A/P is the wall thickness of a thin section and half the width of a stocky one. A big thin-walled section can ask for more
  // cells than is worth solving for: the grid is then no finer than gives about 30 000 of them (still five or six through the wall of
  // the thinnest sections in the lab's catalogue).
  const h = Math.max(2 * A / P / fineness, Math.sqrt(A / 30_000));
  const Y = gridLines(moved, 0, h), Z = gridLines(moved, 1, h), ny = Y.length - 1, nz = Z.length - 1;

  // how much of each cell is inside: measured along two lines through every row of cells
  const inside = new Map<number, number>(), edges: number[][] = [];
  for (const r of moved) for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; edges.push([p[0], p[1], q[0], q[1]]); }
  for (let j = 0; j < nz; j++) {
    const mid = (Z[j] + Z[j + 1]) / 2, half = (Z[j + 1] - Z[j]) / (2 * Math.sqrt(3));
    for (const zs of [mid - half, mid + half]) {          // two lines, placed so that a sloping side is averaged correctly (one line through the middle is noticeably worse)
      const cuts: number[] = [];
      for (const e of edges) if ((e[1] > zs) !== (e[3] > zs)) cuts.push(e[0] + (zs - e[1]) * (e[2] - e[0]) / (e[3] - e[1]));
      cuts.sort((a, b) => a - b);
      for (let c = 0; c + 1 < cuts.length; c += 2) {
        const y0 = cuts[c], y1 = cuts[c + 1];
        let lo = 0, hi = ny;                            // the first cell that ends beyond y0
        while (lo < hi) { const m = (lo + hi) >> 1; if (Y[m + 1] > y0) hi = m; else lo = m + 1; }
        for (let i = lo; i < ny && Y[i] < y1; i++) {
          const covered = Math.min(y1, Y[i + 1]) - Math.max(y0, Y[i]);
          if (covered > 0) inside.set(i + ny * j, (inside.get(i + ny * j) ?? 0) + 0.5 * covered / (Y[i + 1] - Y[i]));
        }
      }
    }
  }
  const cells = [...inside].filter(([, f]) => f > 1e-9);

  // the corners of those cells are the unknowns, taken in an order that keeps the solving cheap
  const corner = (i: number, j: number) => i + (ny + 1) * j, index = new Map<number, number>(), where: number[][] = [], near: number[][] = [];
  const known = (i: number, j: number): number => { const c = corner(i, j); let k = index.get(c); if (k === undefined) { k = where.length; index.set(c, k); where.push([Y[i], Z[j], 0]); near.push([]); } return k; };
  const cornersOf = (key: number): number[] => { const i = key % ny, j = (key - i) / ny; return [known(i, j), known(i + 1, j), known(i + 1, j + 1), known(i, j + 1)]; };
  for (const [key] of cells) { const c = cornersOf(key); for (const a of c) for (const b of c) if (a !== b) near[a].push(b); }
  // ω is only fixed up to a constant: one corner is held at nought (the last in the order), the rest are numbered in it
  const order = dissection(near, where), eq = new Int32Array(order.length), n = order.length - 1;
  order.forEach((k, place) => { eq[k] = place < n ? place : -1; });
  const K = gather(n), f = new Float64Array(n);
  let Ip = 0;
  const KY = [2, -2, -1, 1, -2, 2, 1, -1, -1, 1, 2, -2, 1, -1, -2, 2], KZ = [2, 1, -1, -2, 1, 2, -2, -1, -1, -2, 2, 1, -2, -1, 1, 2];
  for (const [key, share] of cells) {
    const i = key % ny, j = (key - i) / ny, y0 = Y[i], y1 = Y[i + 1], z0 = Z[j], z1 = Z[j + 1], a = y1 - y0, b = z1 - z0, q = cornersOf(key).map((c) => eq[c]);
    const ky = share * b / (6 * a), kz = share * a / (6 * b);
    for (let r = 0; r < 4; r++) for (let c = r; c < 4; c++) if (q[r] >= 0 && q[c] >= 0) put(K, q[r], q[c], ky * KY[r * 4 + c] + kz * KZ[r * 4 + c]);
    const zl = b * (2 * z0 + z1) / 6, zh = b * (z0 + 2 * z1) / 6, yl = a * (2 * y0 + y1) / 6, yh = a * (y0 + 2 * y1) / 6, load = [-zl + yl, zl + yh, zh - yh, -zh - yl];
    for (let r = 0; r < 4; r++) if (q[r] >= 0) f[q[r]] += share * load[r];
    Ip += share * (b * (y1 ** 3 - y0 ** 3) + a * (z1 ** 3 - z0 ** 3)) / 3;
  }
  const done = factorSparse(K);
  if (!done.factors) throw new Error('the torsion problem for this outline could not be solved');
  const w = Float64Array.from(f);
  solveSparse(done.factors, w);
  let fw = 0;
  for (let k = 0; k < n; k++) fw += f[k] * w[k];
  return Ip - fw;
}
