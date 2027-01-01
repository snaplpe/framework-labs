// The equation solver for large structures (sparse.ts): right answers, the same answers as the band solver, a floating unknown named,
// and an ordering that keeps the work small.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dissection, factorSparse, gather, put, solveSparse } from '../sparse.ts';
import { add, createSkyline, factor, solveInPlace } from '../skyline.ts';

/** A repeatable stream of numbers between 0 and 1. */
const stream = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

/** A random symmetric, positive definite matrix with few entries per row: as a dense array, and as the list of its upper entries. */
function randomMatrix(n: number, perRow: number, seed: number) {
  const r = stream(seed), dense = Array.from({ length: n }, () => new Float64Array(n)), entries: [number, number, number][] = [];
  const join = (i: number, j: number, k: number) => { entries.push([i, i, k], [j, j, k], [i, j, -k]); dense[i][i] += k; dense[j][j] += k; dense[i][j] -= k; dense[j][i] -= k; };        // a spring of stiffness k between two unknowns
  for (let i = 0; i < n; i++) for (let e = 0; e < perRow; e++) { const j = Math.floor(r() * n); if (j !== i) join(i, j, 0.5 + r()); }
  for (let i = 0; i < n; i += 7) { const k = 0.3 + r(); entries.push([i, i, k]); dense[i][i] += k; }        // and some held to the ground
  for (let i = 0; i + 1 < n; i++) join(i, i + 1, 1);              // all in one piece
  return { dense, entries };
}
function denseSolve(A: Float64Array[], b: Float64Array): Float64Array {
  const n = b.length, M = A.map((row, i) => Float64Array.from([...row, b[i]]));
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (f !== 0) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k]; x[i] = s / M[i][i]; }
  return x;
}

test('solves three equations by hand', () => {
  const G = gather(3); put(G, 0, 0, 4); put(G, 0, 1, 1); put(G, 1, 1, 3); put(G, 2, 1, 1); put(G, 2, 2, 2);       // [[4,1,0],[1,3,1],[0,1,2]]
  const done = factorSparse(G), b = Float64Array.from([6, 10, 8]);        // x = [1, 2, 3]
  assert.equal(done.bad, -1); solveSparse(done.factors!, b);
  for (const [k, want] of [[0, 1], [1, 2], [2, 3]]) assert.ok(Math.abs(b[k] - want) < 1e-14, `${b}`);
});

test('entries given in pieces add up, whichever way round the pair is given', () => {
  const G = gather(2); put(G, 0, 0, 1); put(G, 0, 0, 1); put(G, 1, 0, -0.5); put(G, 0, 1, -0.5); put(G, 1, 1, 3);        // [[2,-1],[-1,3]]
  const done = factorSparse(G), b = Float64Array.from([1, 2]); solveSparse(done.factors!, b);
  assert.ok(Math.abs(b[0] - 1) < 1e-14 && Math.abs(b[1] - 1) < 1e-14, `${b}`);
});

test('random sparse systems of 300 unknowns: the same answer as plain elimination, and as the band solver', () => {
  for (const seed of [1, 2, 3]) {
    const n = 300, { dense, entries } = randomMatrix(n, 3, seed), r = stream(seed + 50), b = Float64Array.from({ length: n }, () => r() - 0.5);
    const G = gather(n); for (const [i, j, v] of entries) put(G, i, j, v);
    const done = factorSparse(G), x = Float64Array.from(b); assert.equal(done.bad, -1); solveSparse(done.factors!, x);
    const want = denseSolve(dense, b), big = Math.max(...want.map(Math.abs));
    for (let i = 0; i < n; i++) assert.ok(Math.abs(x[i] - want[i]) < 1e-10 * big, `unknown ${i}: ${x[i]} against ${want[i]}`);
    const S = createSkyline(Int32Array.from({ length: n }, () => 0)); for (const [i, j, v] of entries) add(S, i, j, v);
    const y = Float64Array.from(b); assert.equal(factor(S).bad, -1); solveInPlace(S, y);
    for (let i = 0; i < n; i++) assert.ok(Math.abs(x[i] - y[i]) < 1e-10 * big);
    assert.ok(done.factors!.stored <= n * (n + 1) / 2, `${done.factors!.stored} numbers kept`);
  }
});

test('an unknown that nothing holds is named, not divided by', () => {
  const G = gather(5); for (const i of [0, 1, 2, 4]) put(G, i, i, 2); put(G, 0, 1, -1); put(G, 3, 3, 0);
  assert.equal(factorSparse(G).bad, 3);
  // two unknowns joined to each other and to nothing else: the second of the pair is where it shows
  const H = gather(5); for (const i of [0, 2, 4]) put(H, i, i, 2); put(H, 1, 1, 1); put(H, 3, 3, 1); put(H, 1, 3, -1);
  assert.equal(factorSparse(H).bad, 3);
  assert.equal(factorSparse(H).factors, null);
});

test('a matrix that could not be a stiffness (a negative entry on its diagonal) is refused there', () => {
  const G = gather(3); put(G, 0, 0, 2); put(G, 1, 1, -1); put(G, 2, 2, 2);
  assert.equal(factorSparse(G).bad, 1);
});

test('says how well conditioned the equations were', () => {
  const well = gather(2); put(well, 0, 0, 2); put(well, 1, 1, 2); put(well, 0, 1, -1);
  assert.ok(factorSparse(well).minRatio > 0.5);
  const barely = gather(2); put(barely, 0, 0, 1); put(barely, 1, 1, 1 + 1e-9); put(barely, 0, 1, -1);
  const r = factorSparse(barely).minRatio; assert.ok(r > 0 && r < 1e-8, `${r}`);
});

// ---- the order the unknowns are taken in
/** A grid of nodes, each joined to its neighbours (and diagonally, as the corners of a plate are). */
function grid(nx: number, ny: number) {
  const id = (i: number, j: number) => i * ny + j, near: number[][] = Array.from({ length: nx * ny }, () => []), at: number[][] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { at[id(i, j)] = [i, j, 0]; for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]]) { const a = i + di, b = j + dj; if (a < nx && b >= 0 && b < ny) { near[id(i, j)].push(id(a, b)); near[id(a, b)].push(id(i, j)); } } }
  return { near, at };
}
const kept = (near: number[][], order: number[]): number => {
  const place = new Int32Array(order.length); order.forEach((node, k) => { place[node] = k; });
  const G = gather(order.length); near.forEach((list, a) => { put(G, place[a], place[a], list.length + 1); for (const b of list) if (b > a) put(G, place[a], place[b], -1); });
  const done = factorSparse(G); assert.equal(done.bad, -1); return done.factors!.stored;
};
test('the order puts every node in once', () => {
  for (const [nx, ny] of [[1, 1], [2, 1], [5, 3], [40, 40], [100, 3]]) { const { near, at } = grid(nx, ny), order = dissection(near, at); assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: nx * ny }, (_, k) => k)); }
  assert.deepEqual(dissection([], []), []);
});
test('on a grid the order keeps far less than taking the nodes row by row does, and the gain grows with the grid: under half at 60 by 60, under a third at 120 by 120', () => {
  for (const [side, share] of [[60, 0.5], [120, 1 / 3]]) {
    const { near, at } = grid(side, side), rows = kept(near, Array.from({ length: side * side }, (_, k) => k)), good = kept(near, dissection(near, at));
    assert.ok(good < rows * share, `${side}: ${good} against ${rows}`);
  }
});
test('the order copes with nodes in several separate pieces, and with nodes all in one place', () => {
  const { near, at } = grid(20, 20), n = near.length;
  const two = { near: [...near, ...near.map((l) => l.map((k) => k + n))], at: [...at, ...at.map((p) => [p[0] + 100, p[1], 5])] };
  assert.equal(new Set(dissection(two.near, two.at)).size, 2 * n);
  assert.equal(new Set(dissection(near, at.map(() => [0, 0, 0]))).size, n);
  assert.equal(new Set(dissection(Array.from({ length: 50 }, (_, a) => Array.from({ length: 50 }, (_, b) => b).filter((b) => b !== a)), Array.from({ length: 50 }, (_, a) => [a, 0, 0]))).size, 50);      // every node joined to every other
});
