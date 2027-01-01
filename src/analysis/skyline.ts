// The equation solver: a symmetric matrix kept column by column, each column from its first non-zero row down to the diagonal
// (a "skyline"), factored as L·D·Lᵀ without swapping rows. That is the right tool for a structure's stiffness matrix, which is
// symmetric and positive definite whenever the structure cannot move freely; when it can, a pivot comes out as nothing and the
// solver says which unknown that was instead of dividing by it.

export interface Skyline {
  n: number;
  first: Int32Array;      // first[j]: the first row kept in column j (at most j)
  start: Int32Array;      // start[j]: where column j begins in `v`. Entry (i, j) with first[j] <= i <= j is v[start[j] + i - first[j]]
  v: Float64Array;
}

export function createSkyline(first: Int32Array): Skyline {
  const n = first.length, start = new Int32Array(n + 1);
  for (let j = 0; j < n; j++) {
    if (first[j] < 0 || first[j] > j) throw new Error(`column ${j} cannot start at row ${first[j]}`);
    start[j + 1] = start[j] + (j - first[j] + 1);
  }
  return { n, first: Int32Array.from(first), start, v: new Float64Array(start[n]) };
}

/** Adds `value` to entry (i, j). The matrix is symmetric: give each pair once, in either order. */
export function add(S: Skyline, i: number, j: number, value: number): void {
  if (i > j) { const t = i; i = j; j = t; }
  if (i < S.first[j]) throw new Error(`entry (${i}, ${j}) is outside the outline of the matrix`);
  S.v[S.start[j] + i - S.first[j]] += value;
}

/**
 * Factors the matrix where it lies. Afterwards the columns hold L (above the diagonal) and D (on it).
 * `bad`: -1 if all went well, otherwise the first unknown whose pivot came out at no more than `tol` times its own diagonal entry:
 * that unknown is free to move. `minRatio`: the smallest pivot met, as a share of its diagonal entry (1 is perfect; near nothing
 * means digits were lost).
 */
export function factor(S: Skyline, tol = 1e-12): { bad: number; minRatio: number } {
  const { n, first, start, v } = S;
  let minRatio = 1;
  for (let j = 0; j < n; j++) {
    const mj = first[j], cj = start[j] - mj, before = v[cj + j];
    for (let i = mj + 1; i < j; i++) {
      const mi = first[i], ci = start[i] - mi;
      let s = 0;
      for (let r = mi > mj ? mi : mj; r < i; r++) s += v[ci + r] * v[cj + r];
      v[cj + i] -= s;
    }
    let d = before;
    for (let i = mj; i < j; i++) { const g = v[cj + i], l = g / v[start[i + 1] - 1]; d -= l * g; v[cj + i] = l; }
    v[cj + j] = d;
    if (!(before > 0) || !(d > tol * before)) return { bad: j, minRatio: 0 };
    const ratio = d / before;
    if (ratio < minRatio) minRatio = ratio;
  }
  return { bad: -1, minRatio };
}

/** Solves for one right-hand side with a matrix that `factor` has been through. The answer replaces `b`. */
export function solveInPlace(S: Skyline, b: Float64Array): void {
  const { n, first, start, v } = S;
  for (let j = 0; j < n; j++) {
    const mj = first[j], cj = start[j] - mj;
    let s = 0;
    for (let i = mj; i < j; i++) s += v[cj + i] * b[i];
    b[j] -= s;
  }
  for (let j = 0; j < n; j++) b[j] /= v[start[j + 1] - 1];
  for (let j = n - 1; j >= 0; j--) {
    const mj = first[j], cj = start[j] - mj, bj = b[j];
    if (bj !== 0) for (let i = mj; i < j; i++) b[i] -= v[cj + i] * bj;
  }
}
