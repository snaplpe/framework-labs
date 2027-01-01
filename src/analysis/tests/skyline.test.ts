// The equation solver on its own: a symmetric matrix kept column by column from its first non-zero row down to the diagonal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSkyline, add, factor, solveInPlace } from '../skyline.ts';

/** Repeatable "random" numbers in (0, 1). */
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };

/** A matrix put together the way a structure is: small stiff blocks on overlapping groups of unknowns. Returns it dense as well. */
function assembled(n: number, blocks: number, width: number, seed: number) {
  const r = rng(seed), dense = Array.from({ length: n }, () => new Float64Array(n)), groups: number[][] = [];
  for (let b = 0; b < blocks; b++) { const start = Math.floor(r() * (n - width)), g = new Set<number>(); while (g.size < 4) g.add(start + Math.floor(r() * width)); groups.push([...g]); }
  for (let i = 0; i < n; i++) groups.push([i]);          // every unknown is held a little, so nothing is free to move
  const first = Int32Array.from({ length: n }, (_, j) => j);
  for (const g of groups) for (const j of g) first[j] = Math.min(first[j], ...g);
  const S = createSkyline(first);
  for (const g of groups) {
    const v = g.map(() => r() - 0.5), k = 1 + 9 * r();
    for (let a = 0; a < g.length; a++) for (let c = 0; c < g.length; c++) {
      const val = k * (v[a] * v[c] + (a === c ? 0.05 : 0));
      dense[g[a]][g[c]] += val; if (g[a] <= g[c]) add(S, g[a], g[c], val);
    }
  }
  return { S, dense };
}
const times = (A: Float64Array[], x: Float64Array) => Float64Array.from(A, (row) => row.reduce((s, a, j) => s + a * x[j], 0));

test('solves a small full matrix', () => {
  const A = [[4, 1, 2], [1, 3, 0.5], [2, 0.5, 5]], x = [1.5, -2, 0.25], S = createSkyline(Int32Array.from([0, 0, 0]));
  for (let i = 0; i < 3; i++) for (let j = i; j < 3; j++) add(S, i, j, A[i][j]);
  const b = Float64Array.from(A, (row) => row.reduce((s, a, j) => s + a * x[j], 0));
  assert.equal(factor(S).bad, -1); solveInPlace(S, b);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(b[i] - x[i]) < 1e-13, `x${i} = ${b[i]}`);
});

test('solves an assembled matrix with a ragged outline', () => {
  const n = 240, { S, dense } = assembled(n, 400, 30, 7), r = rng(99), x = Float64Array.from({ length: n }, () => r() * 2 - 1), b = times(dense, x);
  const f = factor(S); assert.equal(f.bad, -1); solveInPlace(S, b);
  let worst = 0; for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(b[i] - x[i]));
  assert.ok(worst < 1e-9, `largest error ${worst}`);
  assert.ok(f.minRatio > 0 && f.minRatio <= 1, `pivot ratio ${f.minRatio}`);
});

test('the same factors solve for several right-hand sides', () => {
  const n = 60, { S, dense } = assembled(n, 90, 12, 3); factor(S);
  for (const seed of [1, 2]) { const r = rng(seed), x = Float64Array.from({ length: n }, () => r()), b = times(dense, x); solveInPlace(S, b); for (let i = 0; i < n; i++) assert.ok(Math.abs(b[i] - x[i]) < 1e-10); }
});

test('says which unknown is free to move instead of dividing by nothing', () => {
  const S = createSkyline(Int32Array.from([0, 0, 2]));
  add(S, 0, 0, 2); add(S, 0, 1, 2); add(S, 1, 1, 2); add(S, 2, 2, 1);        // unknowns 0 and 1 only ever appear as their difference
  assert.equal(factor(S).bad, 1);
});

test('an entry outside the outline is refused', () => {
  const S = createSkyline(Int32Array.from([0, 1, 1]));
  assert.throws(() => add(S, 0, 2, 1));
});
