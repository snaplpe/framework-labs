// The equation solver for large structures.
//
// A structure's stiffness matrix is symmetric and mostly empty: each unknown is tied only to the few around it. This solver keeps
// only what is not empty. It factors the matrix as L·D·Lᵀ without swapping rows (the method of T. Davis's "LDL" routine: the
// shape of L is found first from the elimination tree, then filled in row by row), and solves with the factors.
//
// How much of L ends up filled in depends on the order the unknowns are taken in. `dissection` gives an order that keeps it small
// for anything shaped like a building or a mesh: it cuts the structure in two, then each half in two, and so on, and takes the
// nodes on each cut after the two halves it separates (nested dissection, George 1973).
//
// As with the band solver (skyline.ts), an unknown that nothing holds shows up as a pivot of nothing: the solver stops and says
// which unknown it was.

/** A symmetric matrix being put together, as a list of contributions to its entries. */
export interface Gathered { n: number; count: number; I: Int32Array; J: Int32Array; V: Float64Array }
/** L (without its diagonal of ones), column by column, and D. */
export interface Factors { n: number; Lp: Int32Array; Li: Int32Array; Lx: Float64Array; D: Float64Array; stored: number }

export function gather(n: number): Gathered { return { n, count: 0, I: new Int32Array(1024), J: new Int32Array(1024), V: new Float64Array(1024) }; }

/** Adds `value` to entry (i, j). The matrix is symmetric: give each pair once per contribution, in either order. */
export function put(G: Gathered, i: number, j: number, value: number): void {
  if (G.count === G.I.length) { const grow = <T extends Int32Array | Float64Array>(a: T): T => { const b = new (a.constructor as new (n: number) => T)(a.length * 2); b.set(a); return b; }; G.I = grow(G.I); G.J = grow(G.J); G.V = grow(G.V); }
  if (i > j) { const t = i; i = j; j = t; }
  G.I[G.count] = i; G.J[G.count] = j; G.V[G.count++] = value;
}

/**
 * Factors the matrix. `bad`: -1 if all went well, otherwise the first unknown whose pivot came out at no more than `tol` times its own
 * diagonal entry: that unknown is free to move (and there are then no factors). `minRatio`: the smallest pivot met, as a share of its
 * diagonal entry (near nothing means digits were lost).
 */
export function factorSparse(G: Gathered, tol = 1e-12): { bad: number; minRatio: number; factors: Factors | null } {
  const n = G.n;
  // ---- the contributions to the upper half, sorted into columns (several to the same entry stay several: the factoring adds them as it goes)
  const Cp = new Int32Array(n + 1);
  for (let k = 0; k < G.count; k++) Cp[G.J[k] + 1]++;
  for (let j = 0; j < n; j++) Cp[j + 1] += Cp[j];
  const fill = Int32Array.from(Cp.subarray(0, n)), Ai = new Int32Array(G.count), Ax = new Float64Array(G.count);
  for (let k = 0; k < G.count; k++) { const p = fill[G.J[k]]++; Ai[p] = G.I[k]; Ax[p] = G.V[k]; }
  // ---- the shape of L: which unknown each one is eliminated into next (the elimination tree), and how long each column is
  const parent = new Int32Array(n).fill(-1), flag = new Int32Array(n), Lnz = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    flag[k] = k;
    for (let p = Cp[k]; p < Cp[k + 1]; p++) for (let i = Ai[p]; i < k && flag[i] !== k; i = parent[i]) { if (parent[i] === -1) parent[i] = k; Lnz[i]++; flag[i] = k; }
  }
  const Lp = new Int32Array(n + 1);
  for (let k = 0; k < n; k++) Lp[k + 1] = Lp[k] + Lnz[k];
  // ---- the numbers, a row of L at a time
  const Li = new Int32Array(Lp[n]), Lx = new Float64Array(Lp[n]), D = new Float64Array(n), Y = new Float64Array(n), pattern = new Int32Array(n);
  let minRatio = 1;
  Lnz.fill(0);
  for (let k = 0; k < n; k++) {
    let top = n, before = 0;
    flag[k] = k;
    for (let p = Cp[k]; p < Cp[k + 1]; p++) {
      let i = Ai[p], len = 0;
      Y[i] += Ax[p];
      if (i === k) { before += Ax[p]; continue; }
      for (; flag[i] !== k; i = parent[i]) { pattern[len++] = i; flag[i] = k; }
      while (len > 0) pattern[--top] = pattern[--len];
    }
    let d = Y[k]; Y[k] = 0;
    for (; top < n; top++) {
      const i = pattern[top], yi = Y[i], end = Lp[i] + Lnz[i];
      Y[i] = 0;
      for (let p = Lp[i]; p < end; p++) Y[Li[p]] -= Lx[p] * yi;
      const l = yi / D[i];
      d -= l * yi;
      Li[end] = k; Lx[end] = l; Lnz[i]++;
    }
    if (!(before > 0) || !(d > tol * before)) return { bad: k, minRatio: 0, factors: null };
    D[k] = d;
    if (d / before < minRatio) minRatio = d / before;
  }
  return { bad: -1, minRatio, factors: { n, Lp, Li, Lx, D, stored: Lp[n] + n } };
}

/** Solves for one right-hand side with the factors. The answer replaces `b`. */
export function solveSparse(F: Factors, b: Float64Array): void {
  const { n, Lp, Li, Lx, D } = F;
  for (let j = 0; j < n; j++) { const bj = b[j]; if (bj !== 0) for (let p = Lp[j]; p < Lp[j + 1]; p++) b[Li[p]] -= Lx[p] * bj; }
  for (let j = 0; j < n; j++) b[j] /= D[j];
  for (let j = n - 1; j >= 0; j--) { let s = b[j]; for (let p = Lp[j]; p < Lp[j + 1]; p++) s -= Lx[p] * b[Li[p]]; b[j] = s; }
}

/**
 * An order to take the nodes in that keeps the factors small. `near[a]`: the nodes that node a shares a member or plate with;
 * `at[a]`: where node a is. The structure is cut in two across its longest side, the nodes on the cut are put last, and each half
 * is treated the same way.
 */
export function dissection(near: number[][], at: ArrayLike<number>[]): number[] {
  const order: number[] = [], side = new Int32Array(near.length);
  let stamp = 0;
  const cut = (nodes: number[]): void => {
    if (nodes.length <= 16) { for (const a of nodes) order.push(a); return; }
    let axis = 0, widest = -1;
    for (let k = 0; k < 3; k++) { let lo = Infinity, hi = -Infinity; for (const a of nodes) { const v = at[a][k]; if (v < lo) lo = v; if (v > hi) hi = v; } if (hi - lo > widest) { widest = hi - lo; axis = k; } }
    const sorted = [...nodes].sort((a, b) => at[a][axis] - at[b][axis] || a - b), half = sorted.length >> 1, L = ++stamp, R = ++stamp;
    sorted.forEach((a, k) => { side[a] = k < half ? L : R; });
    const touching = (from: number, other: number) => sorted.filter((a) => side[a] === from && near[a].some((b) => side[b] === other));
    const between = touching(L, R), S = ++stamp;
    for (const a of between) side[a] = S;
    const left = sorted.filter((a) => side[a] === L), right = sorted.filter((a) => side[a] === R);
    cut(left); cut(right);
    for (const a of between) order.push(a);
  };
  cut(near.map((_, a) => a));
  return order;
}
