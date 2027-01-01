// One member on its own, in its local axes: which way its axes point, how stiff it is, what its loads do to its ends,
// and what a release (a hinge, a slide) changes. Conventions are in CONVENTIONS.md.
//
// A vector of twelve is always: ux, uy, uz, rx, ry, rz at the `from` end, then the same six at the `to` end.

import { AnalysisError, type LocalLoad, type Vec3 } from './model.ts';

export interface Axes { L: number; x: Vec3; y: Vec3; z: Vec3 }
/** What resists each way of deforming. GAsy, GAsz: nought where that direction has no shear deformation. GJ: nought for a truss bar. */
export interface Stiff { EA: number; EIy: number; EIz: number; GJ: number; GAsy: number; GAsz: number }

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The local axes of a member from `a` to `b` (CONVENTIONS.md section 5). */
export function localAxes(a: Vec3, b: Vec3, roll = 0): Axes {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]);
  const x: Vec3 = [d[0] / L, d[1] / L, d[2] / L];
  let z: Vec3;
  if (Math.abs(x[1]) > 1 - 1e-9) z = [0, 0, 1];                        // upright: z is the global Z axis
  else { const h = Math.hypot(x[2], x[0]); z = [-x[2] / h, 0, x[0] / h]; }    // x × Y, made a unit vector
  let y = cross(z, x);
  if (roll) {
    const c = Math.cos(roll), s = Math.sin(roll);
    const y2: Vec3 = [c * y[0] + s * z[0], c * y[1] + s * z[1], c * y[2] + s * z[2]];
    z = [c * z[0] - s * y[0], c * z[1] - s * y[1], c * z[2] - s * y[2]]; y = y2;
  }
  return { L, x, y, z };
}

/** The 12 x 12 stiffness of a straight member in its local axes, row by row. Shear deformation is counted where a shear stiffness is given. */
export function localStiffness(s: Stiff, L: number): Float64Array {
  const k = new Float64Array(144), set = (i: number, j: number, v: number) => { k[i * 12 + j] = v; k[j * 12 + i] = v; };
  const a = s.EA / L, t = s.GJ / L;
  set(0, 0, a); set(6, 6, a); set(0, 6, -a);
  set(3, 3, t); set(9, 9, t); set(3, 9, -t);
  // bending in the local x-y plane: uy (1, 7) and rz (5, 11)
  { const f = s.GAsy > 0 ? 12 * s.EIz / (s.GAsy * L * L) : 0, c = s.EIz / ((1 + f) * L ** 3);
    set(1, 1, 12 * c); set(7, 7, 12 * c); set(1, 7, -12 * c);
    set(1, 5, 6 * L * c); set(1, 11, 6 * L * c); set(5, 7, -6 * L * c); set(7, 11, -6 * L * c);
    set(5, 5, (4 + f) * L * L * c); set(11, 11, (4 + f) * L * L * c); set(5, 11, (2 - f) * L * L * c); }
  // bending in the local x-z plane: uz (2, 8) and ry (4, 10)
  { const f = s.GAsz > 0 ? 12 * s.EIy / (s.GAsz * L * L) : 0, c = s.EIy / ((1 + f) * L ** 3);
    set(2, 2, 12 * c); set(8, 8, 12 * c); set(2, 8, -12 * c);
    set(2, 4, -6 * L * c); set(2, 10, -6 * L * c); set(4, 8, 6 * L * c); set(8, 10, 6 * L * c);
    set(4, 4, (4 + f) * L * L * c); set(10, 10, (4 + f) * L * L * c); set(4, 10, (2 - f) * L * L * c); }
  return k;
}

const GAUSS = [[-Math.sqrt(0.6), 5 / 9], [0, 8 / 9], [Math.sqrt(0.6), 5 / 9]];
/**
 * Calls `each` with every load as point forces and moments at a distance s from the `from` end. A line load is handed over as three
 * points whose weighted sum is exact for anything up to the fifth power of s, which is all this file ever integrates.
 * `upTo`: only the part of each load before that distance counts (for the forces at a cut).
 */
export function pointwise(loads: LocalLoad[], upTo: number, each: (s: number, f: Vec3, m: Vec3 | null) => void): void {
  for (const q of loads) {
    if (q.type === 'point') { if (q.a < upTo) each(q.a, q.f, q.m); continue; }
    if (q.a >= upTo) continue;
    const c = Math.min(q.b, upTo), half = (c - q.a) / 2, mid = (c + q.a) / 2, span = q.b - q.a;
    for (const [g, wt] of GAUSS) {
      const s = mid + half * g, r = (s - q.a) / span, k = wt * half;
      each(s, [k * (q.w1[0] + r * (q.w2[0] - q.w1[0])), k * (q.w1[1] + r * (q.w2[1] - q.w1[1])), k * (q.w1[2] + r * (q.w2[2] - q.w1[2]))], null);
    }
  }
}

/**
 * What the joints have to put on the two ends of a member to hold both still while its loads act ("fixed-end forces"), in local axes.
 * Worked out by first letting the `to` end go (a cantilever, whose tip movement under each load is known exactly, shear deformation
 * included), then pushing that end back with the member's own stiffness, then balancing the member as a whole.
 */
export function fixedEndForces(s: Stiff, L: number, k0: Float64Array, loads: LocalLoad[]): Float64Array {
  const tip = new Float64Array(6), F: Vec3 = [0, 0, 0], M: Vec3 = [0, 0, 0];      // F, M: all the loads together, as a force and a moment about the `from` end
  pointwise(loads, Infinity, (a, f, m) => {
    tip[0] += f[0] * a / s.EA;
    tip[1] += f[1] * a * a * (3 * L - a) / (6 * s.EIz) + (s.GAsy > 0 ? f[1] * a / s.GAsy : 0);
    tip[5] += f[1] * a * a / (2 * s.EIz);
    tip[2] += f[2] * a * a * (3 * L - a) / (6 * s.EIy) + (s.GAsz > 0 ? f[2] * a / s.GAsz : 0);
    tip[4] -= f[2] * a * a / (2 * s.EIy);
    F[0] += f[0]; F[1] += f[1]; F[2] += f[2]; M[1] -= a * f[2]; M[2] += a * f[1];
    if (m) {
      if (s.GJ > 0) tip[3] += m[0] * a / s.GJ;
      tip[5] += m[2] * a / s.EIz; tip[1] += m[2] * a * (2 * L - a) / (2 * s.EIz);
      tip[4] += m[1] * a / s.EIy; tip[2] -= m[1] * a * (2 * L - a) / (2 * s.EIy);
      M[0] += m[0]; M[1] += m[1]; M[2] += m[2];
    }
  });
  const out = new Float64Array(12);
  for (let i = 0; i < 6; i++) { let v = 0; for (let j = 0; j < 6; j++) v -= k0[(6 + i) * 12 + 6 + j] * tip[j]; out[6 + i] = v; }
  out[0] = -(out[6] + F[0]); out[1] = -(out[7] + F[1]); out[2] = -(out[8] + F[2]);
  out[3] = -(out[9] + M[0]); out[4] = -(out[10] - L * out[8] + M[1]); out[5] = -(out[11] + L * out[7] + M[2]);
  return out;
}

/** A member with some of its twelve directions released: what is left of its stiffness, and how to get the rest back afterwards. */
export interface Released {
  k: Float64Array;                                        // the stiffness the joints feel (released rows and columns are nought)
  /** The fixed-end forces the joints feel, from those of the unreleased member. */
  forces: (f0: Float64Array) => Float64Array;
  /** How the member's own ends move: the joints' movement `d` (local), with each released direction worked out. */
  ends: (d: Float64Array, f0: Float64Array) => Float64Array;
}

/**
 * Releases the listed directions (0 to 11) of a member with stiffness `k0`: no force passes through them, so they are worked out of
 * the equations. Throws if the releases leave the member free to move on its own.
 */
export function release(k0: Float64Array, released: number[], memberId: string): Released {
  const R = [...new Set(released)].sort((a, b) => a - b), nr = R.length;
  if (!nr) return { k: k0, forces: (f0) => f0, ends: (d) => d };
  // the inverse of the released block, by elimination with the largest pivot first
  const A = new Float64Array(nr * nr), inv = new Float64Array(nr * nr);
  let scale = 0;
  for (let a = 0; a < nr; a++) { inv[a * nr + a] = 1; for (let b = 0; b < nr; b++) { A[a * nr + b] = k0[R[a] * 12 + R[b]]; } scale = Math.max(scale, Math.abs(A[a * nr + a])); }
  for (let c = 0; c < nr; c++) {
    let p = c; for (let r = c + 1; r < nr; r++) if (Math.abs(A[r * nr + c]) > Math.abs(A[p * nr + c])) p = r;
    if (!(Math.abs(A[p * nr + c]) > 1e-10 * scale)) throw new AnalysisError('bad-model', `member ${memberId} is released in a way that leaves it free to move on its own`, { member: memberId });
    if (p !== c) for (let j = 0; j < nr; j++) { let t = A[c * nr + j]; A[c * nr + j] = A[p * nr + j]; A[p * nr + j] = t; t = inv[c * nr + j]; inv[c * nr + j] = inv[p * nr + j]; inv[p * nr + j] = t; }
    const piv = A[c * nr + c];
    for (let j = 0; j < nr; j++) { A[c * nr + j] /= piv; inv[c * nr + j] /= piv; }
    for (let r = 0; r < nr; r++) if (r !== c) { const m = A[r * nr + c]; if (m !== 0) for (let j = 0; j < nr; j++) { A[r * nr + j] -= m * A[c * nr + j]; inv[r * nr + j] -= m * inv[c * nr + j]; } }
  }
  const isR = new Uint8Array(12); for (const r of R) isR[r] = 1;
  // W[a][j] = sum_b inv[a][b] k0[R[b]][j]: each released direction as a mix of the kept ones
  const W = new Float64Array(nr * 12);
  for (let a = 0; a < nr; a++) for (let j = 0; j < 12; j++) { let v = 0; for (let b = 0; b < nr; b++) v += inv[a * nr + b] * k0[R[b] * 12 + j]; W[a * 12 + j] = v; }
  const k = new Float64Array(144);
  for (let i = 0; i < 12; i++) if (!isR[i]) for (let j = 0; j < 12; j++) if (!isR[j]) {
    let v = k0[i * 12 + j]; for (let a = 0; a < nr; a++) v -= k0[i * 12 + R[a]] * W[a * 12 + j];
    // what is left of an entry that should have cancelled to nothing is rounding, not stiffness
    k[i * 12 + j] = Math.abs(v) < 1e-11 * Math.sqrt(Math.abs(k0[i * 13] * k0[j * 13])) ? 0 : v;
  }
  const solveR = (rhs: Float64Array) => { const x = new Float64Array(nr); for (let a = 0; a < nr; a++) { let v = 0; for (let b = 0; b < nr; b++) v += inv[a * nr + b] * rhs[b]; x[a] = v; } return x; };
  return {
    k,
    forces: (f0) => {
      const x = solveR(Float64Array.from(R, (r) => f0[r])), f = new Float64Array(12);
      for (let i = 0; i < 12; i++) if (!isR[i]) { let v = f0[i]; for (let a = 0; a < nr; a++) v -= k0[i * 12 + R[a]] * x[a]; f[i] = v; }
      return f;
    },
    ends: (d, f0) => {
      const rhs = new Float64Array(nr);
      for (let a = 0; a < nr; a++) { let v = f0[R[a]]; for (let j = 0; j < 12; j++) if (!isR[j]) v += k0[R[a] * 12 + j] * d[j]; rhs[a] = -v; }
      const x = solveR(rhs), out = Float64Array.from(d);
      for (let a = 0; a < nr; a++) out[R[a]] = x[a];
      return out;
    },
  };
}
