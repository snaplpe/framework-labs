// One flat, four-cornered plate on its own, in its own axes: how stiff it is, what a load spread over it does to its corners,
// and the forces and moments inside it. Used for floors, walls and roof panels. Conventions are in CONVENTIONS.md.
//
// A plate does two jobs at once and this element does both:
//   * in its own plane it is stretched and sheared like a wall (plane stress). The four-node element with two extra bending
//     shapes is used (Taylor, Beresford & Wilson 1976), which bends correctly in its plane with one element through the depth.
//     Each corner can also turn about the plate's normal; that turning is tied to the turning of the material round the corner
//     (Hughes & Brezzi 1989), so a beam framing into a wall has something to turn against.
//   * across its plane it bends and twists like a floor. Thick-plate (Mindlin) theory with the shear strains taken from the
//     middles of the sides (MITC4, Bathe & Dvorkin 1985), which stays accurate however thin the plate is.
// A plate is of one ordinary material, or of layers with a grain (laminate.ts): either way the element is given its stiffnesses
// in its own axes (PlateMake) and works the same.
//
// A vector of twenty-four is ux, uy, uz, rx, ry, rz at the first corner, then the same at the second, third and fourth.

import type { Laminate } from './laminate.ts';
import { AnalysisError, type Vec3 } from './model.ts';

/** A plate's own axes (x along its first side, z square to it), its corners in those axes, and its area. */
export interface PlateGeom { axes: [Vec3, Vec3, Vec3]; xy: [number, number][]; area: number }

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const XI = [-1, 1, 1, -1], ETA = [-1, -1, 1, 1], GAUSS = 1 / Math.sqrt(3);
/**
 * The tie between a corner's turning about the normal and the turning of the plate round it (Hughes & Brezzi 1989).
 * TURNING: how stiff the tie is, as a share of the shear modulus. SPREAD: the share of it that is felt at each point of the plate;
 * the rest is felt only at the plate's middle. Felt everywhere, a stiff tie fights the bending of a wall in its own plane (with one
 * plate through the depth the wall comes out 8% too stiff); felt only at the middle, it leaves a pattern of turning that nothing
 * resists. With 1% spread the wall is 0.02% too stiff and nothing is left free.
 *
 * These are the values, and this is the rule, of the ASDShellQ4 element of OpenSees, so that a whole building can be held against
 * that program to the last figure. Neither number is a law of nature. Where a member is fixed to a single corner of a plate, how
 * far it can turn in the plane of the plate depends on them: see CONVENTIONS.md, "Turning about the normal".
 */
const TURNING = 0.233, SPREAD = 0.01;

/** The axes and shape of the plate with these four corners, given in order round its edge. Seen from the side its z points to, they run anticlockwise. */
export function plateGeometry(p: Vec3[], id = ''): PlateGeom {
  const where = { member: id }, name = id ? `plate ${id}` : 'a plate';
  const n = cross(sub(p[2], p[0]), sub(p[3], p[1])), twice = Math.hypot(n[0], n[1], n[2]), side = sub(p[1], p[0]), size = Math.max(Math.hypot(...side), Math.hypot(...sub(p[2], p[0])));
  if (!(twice > 1e-12 * size * size) || !(size > 0)) throw new AnalysisError('bad-model', `${name} has no area, or its corners are not given in order round its edge`, where);
  const z: Vec3 = [n[0] / twice, n[1] / twice, n[2] / twice], along = dot(side, z), flat: Vec3 = [side[0] - along * z[0], side[1] - along * z[1], side[2] - along * z[2]], l = Math.hypot(...flat);
  if (!(l > 1e-9 * size)) throw new AnalysisError('bad-model', `${name}: its first two corners are in the same place`, where);
  const x: Vec3 = [flat[0] / l, flat[1] / l, flat[2] / l], y = cross(z, x);
  const xy = p.map((q): [number, number] => { const r = sub(q, p[0]); if (Math.abs(dot(r, z)) > 1e-6 * size) throw new AnalysisError('bad-model', `${name} is not flat: its four corners do not lie in one plane`, where); return [dot(r, x), dot(r, y)]; });
  for (let i = 0; i < 4; i++) {
    const a = xy[i], b = xy[(i + 1) % 4], c = xy[(i + 2) % 4];
    if (!((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 1e-9 * size * size)) throw new AnalysisError('bad-model', `${name}: its corners have to be given in order round its edge, and it cannot have a corner that points inwards (its sides cross or fold back)`, where);
  }
  return { axes: [x, y, z], xy, area: twice / 2 };
}

/** The bilinear shapes at a point of the plate: each corner's share, and how fast it changes along x and y. */
function shapes(g: PlateGeom, xi: number, eta: number) {
  const N = [0, 0, 0, 0], a = [0, 0, 0, 0], b = [0, 0, 0, 0];
  let xa = 0, ya = 0, xb = 0, yb = 0;
  for (let i = 0; i < 4; i++) {
    N[i] = (1 + XI[i] * xi) * (1 + ETA[i] * eta) / 4; a[i] = XI[i] * (1 + ETA[i] * eta) / 4; b[i] = ETA[i] * (1 + XI[i] * xi) / 4;
    xa += a[i] * g.xy[i][0]; ya += a[i] * g.xy[i][1]; xb += b[i] * g.xy[i][0]; yb += b[i] * g.xy[i][1];
  }
  const det = xa * yb - ya * xb;
  return { N, dx: a.map((v, i) => (yb * v - ya * b[i]) / det), dy: a.map((v, i) => (-xb * v + xa * b[i]) / det), xa, ya, xb, yb, det };
}

/** What the plate resists with, per unit width: [stretch along x, along y, shear] to force, or with t³/12 in place of t, curvature to moment. */
const law = (E: number, nu: number, G: number, t: number): number[] => { const e = E * t / (1 - nu * nu); return [e, nu * e, 0, nu * e, e, 0, 0, 0, G * t]; };

/**
 * What a plate is made of, as the element uses it, in the plate's own axes: the three-by-three stiffness in its plane (Dm) and in
 * bending (Db), row by row; its stiffness in shear through the thickness (Ds: xx, xy, yy); and how stiff the tie on turning about
 * the normal is.
 */
export interface PlateMake { Dm: number[]; Db: number[]; Ds: [number, number, number]; turn: number }

/** A plate of one ordinary material, t thick; tb: the thickness it bends as, where that differs. */
export function solidMake(E: number, nu: number, G: number, t: number, tb = t): PlateMake {
  return { Dm: law(E, nu, G, t), Db: law(E, nu, G, tb ** 3 / 12), Ds: [5 / 6 * G * t, 0, 5 / 6 * G * t], turn: TURNING * G * t };
}

/** A plate of layers whose direction 1 lies along `along` (a direction in the model's axes; left out: the plate's own x). */
export function layeredMake(g: PlateGeom, lam: Laminate, along?: Vec3, id = ''): PlateMake {
  const ax = along ? dot(along, g.axes[0]) : 1, ay = along ? dot(along, g.axes[1]) : 0, len = Math.hypot(ax, ay);
  if (along && !(len > 1e-9 * Math.hypot(along[0], along[1], along[2]))) throw new AnalysisError('bad-model', `${id ? `plate ${id}` : 'a plate'}: its grain (along) has to be a direction, and not one square to the plate`, { member: id });
  // strains in the plate's axes [xx, yy, xy] as the layers see them [11, 22, 12], the grain at the angle whose cosine and sine are c and s
  const c = ax / len, s = ay / len, T = [c * c, s * s, c * s, s * s, c * c, -c * s, -2 * c * s, 2 * c * s, c * c - s * s];
  const turned = (Q: number[]): number[] => {
    const own = [Q[0], Q[1], 0, Q[1], Q[2], 0, 0, 0, Q[3]], out = new Array<number>(9).fill(0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) out[i * 3 + j] += T[a * 3 + i] * own[a * 3 + b] * T[b * 3 + j];
    return out;
  };
  return { Dm: turned(lam.A), Db: turned(lam.D), Ds: [lam.S[0] * c * c + lam.S[1] * s * s, (lam.S[0] - lam.S[1]) * s * c, lam.S[0] * s * s + lam.S[1] * c * c], turn: TURNING * lam.A[3] };
}

/** The shear strains of the plate, taken from the middles of its four sides: for each of the two, its twelve coefficients on (uz, rx, ry) at each corner. */
function shearRows(g: PlateGeom, s: ReturnType<typeof shapes>, xi: number, eta: number): [number[], number[]] {
  const side = (from: number, to: number): number[] => {        // the shear strain along the side from one corner to the other, at its middle
    const r = new Array<number>(12).fill(0), ex = (g.xy[to][0] - g.xy[from][0]) / 4, ey = (g.xy[to][1] - g.xy[from][1]) / 4;
    r[3 * from] = -0.5; r[3 * to] = 0.5;
    for (const c of [from, to]) { r[3 * c + 2] = ex; r[3 * c + 1] = -ey; }      // the normal leans along x by ry and along y by -rx
    return r;
  };
  const B = side(0, 1), Dd = side(3, 2), A = side(0, 3), Cc = side(1, 2);
  const a = B.map((v, k) => (1 - eta) / 2 * v + (1 + eta) / 2 * Dd[k]), b = A.map((v, k) => (1 - xi) / 2 * v + (1 + xi) / 2 * Cc[k]);
  return [a.map((v, k) => (s.yb * v - s.ya * b[k]) / s.det), a.map((v, k) => (-s.xb * v + s.xa * b[k]) / s.det)];
}

/**
 * In the plane of the plate, at one point: the strains [along x, along y, shear] that the corners' (ux, uy) give (B, three rows of
 * eight), and those that the four amounts of the two extra bending shapes give (Ba, three rows of four).
 */
function inPlaneRows(centre: ReturnType<typeof shapes>, s: ReturnType<typeof shapes>, xi: number, eta: number): { B: number[][]; Ba: number[][] } {
  const B = [new Array<number>(8).fill(0), new Array<number>(8).fill(0), new Array<number>(8).fill(0)];
  for (let i = 0; i < 4; i++) { B[0][2 * i] = s.dx[i]; B[1][2 * i + 1] = s.dy[i]; B[2][2 * i] = s.dy[i]; B[2][2 * i + 1] = s.dx[i]; }
  const px = [centre.yb * -2 * xi / s.det, -centre.ya * -2 * eta / s.det], py = [-centre.xb * -2 * xi / s.det, centre.xa * -2 * eta / s.det];        // the extra shapes 1 - ξ² and 1 - η², sloped with the plate's middle shape so that a constant stress still passes
  return { B, Ba: [[px[0], px[1], 0, 0], [0, 0, py[0], py[1]], [py[0], py[1], px[0], px[1]]] };
}

/** The 24 x 24 stiffness of the plate in its own axes, row by row. */
export function plateStiffness(g: PlateGeom, make: PlateMake): Float64Array {
  const K = new Float64Array(576), { Dm, Db, Ds, turn } = make;
  const Kuu = new Float64Array(64), Kua = new Float64Array(32), Kaa = new Float64Array(16), centre = shapes(g, 0, 0), here = Math.sqrt(SPREAD), middle = Math.sqrt(1 - SPREAD);
  const put = (i: number, j: number, v: number) => { K[i * 24 + j] += v; };
  for (const xi of [-GAUSS, GAUSS]) for (const eta of [-GAUSS, GAUSS]) {
    const s = shapes(g, xi, eta), w = s.det;
    // ---- in its plane: strains [along x, along y, shear] from (ux, uy) at the corners, and from the two extra bending shapes
    const { B, Ba } = inPlaneRows(centre, s, xi, eta);
    const DB = [0, 1, 2].map((r) => B[0].map((_, c) => Dm[r * 3] * B[0][c] + Dm[r * 3 + 1] * B[1][c] + Dm[r * 3 + 2] * B[2][c]));
    const DBa = [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => Dm[r * 3] * Ba[0][c] + Dm[r * 3 + 1] * Ba[1][c] + Dm[r * 3 + 2] * Ba[2][c]));
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) Kuu[i * 8 + j] += (B[0][i] * DB[0][j] + B[1][i] * DB[1][j] + B[2][i] * DB[2][j]) * w;
      for (let j = 0; j < 4; j++) Kua[i * 4 + j] += (B[0][i] * DBa[0][j] + B[1][i] * DBa[1][j] + B[2][i] * DBa[2][j]) * w;
    }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) Kaa[i * 4 + j] += (Ba[0][i] * DBa[0][j] + Ba[1][i] * DBa[1][j] + Ba[2][i] * DBa[2][j]) * w;
    // ---- turning about the normal: the corners' rz against half of (dv/dx - du/dy), a little of it taken here and most at the middle
    const d = new Array<number>(24).fill(0);
    for (let i = 0; i < 4; i++) { d[6 * i] = here * s.dy[i] / 2 + middle * centre.dy[i] / 2; d[6 * i + 1] = -here * s.dx[i] / 2 - middle * centre.dx[i] / 2; d[6 * i + 5] = here * s.N[i] + middle * centre.N[i]; }
    for (let i = 0; i < 24; i++) if (d[i] !== 0) for (let j = 0; j < 24; j++) if (d[j] !== 0) put(i, j, turn * d[i] * d[j] * w);
    // ---- across its plane: curvatures [x, y, twist] and the two shear strains from (uz, rx, ry) at the corners
    const Bb = [new Array<number>(12).fill(0), new Array<number>(12).fill(0), new Array<number>(12).fill(0)];
    for (let i = 0; i < 4; i++) { Bb[0][3 * i + 2] = s.dx[i]; Bb[1][3 * i + 1] = -s.dy[i]; Bb[2][3 * i + 1] = -s.dx[i]; Bb[2][3 * i + 2] = s.dy[i]; }
    const [gx, gy] = shearRows(g, s, xi, eta), at = (k: number) => 6 * ((k / 3) | 0) + 2 + (k % 3);
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
      let v = Ds[0] * gx[i] * gx[j] + Ds[1] * (gx[i] * gy[j] + gy[i] * gx[j]) + Ds[2] * gy[i] * gy[j];
      for (let r = 0; r < 3; r++) v += Bb[r][i] * (Db[r * 3] * Bb[0][j] + Db[r * 3 + 1] * Bb[1][j] + Db[r * 3 + 2] * Bb[2][j]);
      put(at(i), at(j), v * w);
    }
  }
  // the extra shapes belong to this plate alone: they are worked out of the equations here (Kuu - Kua·Kaa⁻¹·Kuaᵀ)
  const inv = invert4(Kaa), where = (k: number) => 6 * (k >> 1) + (k & 1);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    let v = Kuu[i * 8 + j];
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) v -= Kua[i * 4 + a] * inv[a * 4 + b] * Kua[j * 4 + b];
    put(where(i), where(j), v);
  }
  return K;
}

function invert4(m: Float64Array): Float64Array {
  const a = Array.from({ length: 4 }, (_, i) => [...m.subarray(i * 4, i * 4 + 4), ...[0, 1, 2, 3].map((j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < 4; c++) {
    let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c]; for (let j = 0; j < 8; j++) a[c][j] /= d;
    for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r][c]; if (f !== 0) for (let j = 0; j < 8; j++) a[r][j] -= f * a[c][j]; }
  }
  return Float64Array.from(a.flatMap((r) => r.slice(4)));
}

/** A load of q per unit area (in the plate's axes) spread evenly over the plate, as forces at its four corners. */
export function plateLoad(g: PlateGeom, q: Vec3): Float64Array {
  const f = new Float64Array(24);
  for (const xi of [-GAUSS, GAUSS]) for (const eta of [-GAUSS, GAUSS]) { const s = shapes(g, xi, eta); for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) f[6 * i + k] += s.N[i] * q[k] * s.det; }
  return f;
}

/** Forces in the plane of a plate, moments, and shear forces across it, each per unit width, in the plate's axes. */
export interface PlateForces { N: Vec3; M: Vec3; Q: [number, number] }

/**
 * What is inside the plate for corner movements d (twenty-four, in the plate's axes): at its middle, and (`at`) at its four
 * integration points, which lie 1/√3 of the way from the middle towards each corner and are given in the order of the corners.
 */
export function plateForces(g: PlateGeom, make: PlateMake, d: ArrayLike<number>): PlateForces & { at: PlateForces[] } {
  const { Dm, Db, Ds } = make, centre = shapes(g, 0, 0);
  const times = (D: number[], v: number[]): Vec3 => [D[0] * v[0] + D[1] * v[1] + D[2] * v[2], D[3] * v[0] + D[4] * v[1] + D[5] * v[2], D[6] * v[0] + D[7] * v[1] + D[8] * v[2]];
  // how much of each extra in-plane shape there is: they belong to this plate alone, so its own equations give them (a = -Kaa⁻¹·Kuaᵀ·u)
  const Kau = new Float64Array(32), Kaa = new Float64Array(16), u = Array.from({ length: 8 }, (_, k) => d[6 * (k >> 1) + (k & 1)]);
  for (const q of [0, 1, 2, 3]) {
    const xi = XI[q] * GAUSS, eta = ETA[q] * GAUSS, s = shapes(g, xi, eta), { B, Ba } = inPlaneRows(centre, s, xi, eta);
    const DBa = [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => Dm[r * 3] * Ba[0][c] + Dm[r * 3 + 1] * Ba[1][c] + Dm[r * 3 + 2] * Ba[2][c]));
    for (let a = 0; a < 4; a++) {
      for (let j = 0; j < 8; j++) Kau[a * 8 + j] += (DBa[0][a] * B[0][j] + DBa[1][a] * B[1][j] + DBa[2][a] * B[2][j]) * s.det;
      for (let b = 0; b < 4; b++) Kaa[a * 4 + b] += (Ba[0][a] * DBa[0][b] + Ba[1][a] * DBa[1][b] + Ba[2][a] * DBa[2][b]) * s.det;
    }
  }
  const inv = invert4(Kaa), rhs = [0, 1, 2, 3].map((a) => u.reduce((t, v, j) => t + Kau[a * 8 + j] * v, 0)), extra = [0, 1, 2, 3].map((a) => -rhs.reduce((t, v, b) => t + inv[a * 4 + b] * v, 0));
  const here = (xi: number, eta: number): PlateForces => {
    const s = shapes(g, xi, eta), { Ba } = inPlaneRows(centre, s, xi, eta), e = [0, 1, 2].map((r) => Ba[r].reduce((t, v, a) => t + v * extra[a], 0)), k = [0, 0, 0], [gx, gy] = shearRows(g, s, xi, eta);
    let qx = 0, qy = 0;
    for (let i = 0; i < 4; i++) {
      const ux = d[6 * i], uy = d[6 * i + 1], rx = d[6 * i + 3], ry = d[6 * i + 4];
      e[0] += s.dx[i] * ux; e[1] += s.dy[i] * uy; e[2] += s.dy[i] * ux + s.dx[i] * uy;
      k[0] += s.dx[i] * ry; k[1] -= s.dy[i] * rx; k[2] += s.dy[i] * ry - s.dx[i] * rx;
      for (let c = 0; c < 3; c++) { qx += gx[3 * i + c] * d[6 * i + 2 + c]; qy += gy[3 * i + c] * d[6 * i + 2 + c]; }
    }
    return { N: times(Dm, e), M: times(Db, k), Q: [Ds[0] * qx + Ds[1] * qy, Ds[1] * qx + Ds[2] * qy] };
  };
  return { ...here(0, 0), at: [0, 1, 2, 3].map((q) => here(XI[q] * GAUSS, ETA[q] * GAUSS)) };
}
