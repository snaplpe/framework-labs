// Convex solids: a box, a prism, whatever is left when one is cut by a plane, and what it weighs and how it turns.
// Used to find the patch two parts touch over, and to break things into pieces (fracture.ts).
import { cross, sub, unit, type Vec3 } from './math.ts';

// Corners, and faces as lists of corners going anticlockwise seen from outside. `tag` says what each face is: the caller's own number for
// a face of the original, or whatever it was told to call the cut.
export interface Solid { v: Vec3[]; f: number[][]; tag: number[] }

export function box(h: Vec3, at: Vec3 = [0, 0, 0]): Solid {
  const v: Vec3[] = []; for (let i = 0; i < 8; i++) v.push([at[0] + (i & 1 ? h[0] : -h[0]), at[1] + (i & 2 ? h[1] : -h[1]), at[2] + (i & 4 ? h[2] : -h[2])]);
  // tags: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z
  return { v, f: [[1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4], [4, 5, 7, 6], [0, 2, 3, 1]], tag: [0, 1, 2, 3, 4, 5] };
}
// A convex outline in (y, z), anticlockwise seen from +x, pushed along x from x0 to x1. Tags: 0 the +x end, 1 the -x end, 2 + i the side that starts at corner i.
export function prism(outline: number[][], x0: number, x1: number): Solid {
  const n = outline.length, v: Vec3[] = [];
  for (const p of outline) v.push([x0, p[0], p[1]]); for (const p of outline) v.push([x1, p[0], p[1]]);
  const up = outline.map((_, i) => n + i), dn = outline.map((_, i) => n - 1 - i), f = [up, dn], tag = [0, 1];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; f.push([i, j, n + j, n + i]); tag.push(2 + i); }
  return { v, f, tag };
}

// What is left on the side n . x <= d. The new face gets the tag given. Null if nothing is left; the same solid if the plane misses it.
export function cut(s: Solid, n: Vec3, d: number, tag: number): Solid | null {
  const k = s.v.length, h = new Float64Array(k); let hi = 0, lo = 0;
  for (let i = 0; i < k; i++) { const p = s.v[i], x = n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - d; h[i] = Math.abs(x) < 1e-7 ? 0 : x; if (h[i] > 0) hi++; else if (h[i] < 0) lo++; }
  if (!hi) return s; if (!lo) return null;
  const v: Vec3[] = [], map = new Int32Array(k).fill(-1), edge = new Map<number, number>(), f: number[][] = [], tags: number[] = [], next = new Map<number, number>();
  const keep = (i: number) => { if (map[i] < 0) { map[i] = v.length; v.push(s.v[i]); } return map[i]; };
  const on = (i: number, j: number) => {                    // the point where edge i-j goes through the plane, once for both faces that share it
    const key = i < j ? i * k + j : j * k + i; let e = edge.get(key);
    if (e === undefined) { const t = h[i] / (h[i] - h[j]), a = s.v[i], b = s.v[j]; e = v.length; v.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); edge.set(key, e); }
    return e;
  };
  for (let q = 0; q < s.f.length; q++) {
    const face = s.f[q], out: number[] = [], m = face.length; let leave = -1, enter = -1;
    for (let a = 0; a < m; a++) {
      const i = face[a], j = face[(a + 1) % m];
      if (h[i] <= 0) out.push(keep(i));
      if (h[i] < 0 && h[j] > 0) { leave = on(i, j); out.push(leave); } else if (h[i] > 0 && h[j] < 0) { enter = on(i, j); out.push(enter); }
      else if (h[i] === 0 && h[j] > 0) leave = map[i]; else if (h[i] > 0 && h[j] === 0) enter = keep(j);
    }
    if (out.length < 3) continue;
    f.push(out); tags.push(s.tag[q]);
    if (leave >= 0 && enter >= 0 && leave !== enter) next.set(enter, leave);       // the cut runs the other way round the new face
  }
  // the new face: the cut edges end to end
  if (next.size >= 3) {
    const start = next.keys().next().value as number, cap = [start]; let p = next.get(start)!;
    while (p !== start && p !== undefined && cap.length <= next.size) { cap.push(p); p = next.get(p)!; }
    if (cap.length >= 3 && p === start) { f.push(cap); tags.push(tag); }
  }
  return f.length >= 4 ? { v, f, tag: tags } : null;
}

// Volume, centre of mass, and inertia about it for a density of one (sums over the tetrahedra from the origin to each triangle).
export function weigh(s: Solid): { vol: number; c: Vec3; I: number[] } {
  let V = 0; const m = [0, 0, 0], xx = [0, 0, 0, 0, 0, 0];         // xx, yy, zz, xy, yz, zx
  for (const f of s.f) for (let i = 1; i + 1 < f.length; i++) {
    const a = s.v[f[0]], b = s.v[f[i]], c = s.v[f[i + 1]], d = a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    V += d; for (let k = 0; k < 3; k++) m[k] += d * (a[k] + b[k] + c[k]);
    const q = (i2: number, j: number) => d * (a[i2] * a[j] + b[i2] * b[j] + c[i2] * c[j] + (a[i2] + b[i2] + c[i2]) * (a[j] + b[j] + c[j]));
    xx[0] += q(0, 0); xx[1] += q(1, 1); xx[2] += q(2, 2); xx[3] += q(0, 1); xx[4] += q(1, 2); xx[5] += q(2, 0);
  }
  const vol = V / 6, c: Vec3 = V ? [m[0] / (4 * V), m[1] / (4 * V), m[2] / (4 * V)] : [0, 0, 0], P = xx.map((x) => x / 120);
  P[0] -= vol * c[0] * c[0]; P[1] -= vol * c[1] * c[1]; P[2] -= vol * c[2] * c[2]; P[3] -= vol * c[0] * c[1]; P[4] -= vol * c[1] * c[2]; P[5] -= vol * c[2] * c[0];
  return { vol, c, I: [P[1] + P[2], -P[3], -P[5], -P[3], P[0] + P[2], -P[4], -P[5], -P[4], P[0] + P[1]] };
}
export const faceNormal = (s: Solid, f: number[]): Vec3 => unit(cross(sub(s.v[f[1]], s.v[f[0]]), sub(s.v[f[2]], s.v[f[1]])));
export function faceArea(s: Solid, f: number[]): { A: number; c: Vec3 } {
  let A = 0; const c: Vec3 = [0, 0, 0], a = s.v[f[0]];
  for (let i = 1; i + 1 < f.length; i++) { const b = s.v[f[i]], d = s.v[f[i + 1]], n = cross(sub(b, a), sub(d, a)), w = Math.hypot(n[0], n[1], n[2]) / 2; A += w; for (let k = 0; k < 3; k++) c[k] += w * (a[k] + b[k] + d[k]) / 3; }
  return { A, c: A ? [c[0] / A, c[1] / A, c[2] / A] : [a[0], a[1], a[2]] };
}

// The patch over which two boxes touch, if they come within `reach` of each other: its middle, which way it faces (from the first to the
// second), the way it runs, and how long and wide it is. Each box: centre, axes, half sizes.
export interface OBB { c: Vec3; ax: [Vec3, Vec3, Vec3]; h: Vec3 }
export interface Patch { p: Vec3; n: Vec3; t: Vec3; len: number; wide: number }
export function patch(A: OBB, B: OBB, reach: number): Patch | null {
  const r = reach / 2; let s: Solid | null = box([A.h[0] + r, A.h[1] + r, A.h[2] + r]);
  const rel = sub(B.c, A.c), d: Vec3 = [0, 1, 2].map((i) => rel[0] * A.ax[i][0] + rel[1] * A.ax[i][1] + rel[2] * A.ax[i][2]) as Vec3;        // B's middle in A's axes
  for (let i = 0; i < 3 && s; i++) {
    const w = B.ax[i], n: Vec3 = [0, 1, 2].map((k) => w[0] * A.ax[k][0] + w[1] * A.ax[k][1] + w[2] * A.ax[k][2]) as Vec3, o = n[0] * d[0] + n[1] * d[1] + n[2] * d[2], h = B.h[i] + r;
    s = cut(s, n, o + h, 9); if (s) s = cut(s, [-n[0], -n[1], -n[2]], h - o, 9);
  }
  if (!s) return null;
  const { vol, c, I } = weigh(s); if (vol < 1e-12) return null;
  // its shortest way through is the way it faces: taken from the axes of the two boxes, whichever it is thinnest along
  let n: Vec3 = [0, 1, 0], thin = Infinity; const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let i = 0; i < 3; i++) axes.push([0, 1, 2].map((k) => B.ax[i][0] * A.ax[k][0] + B.ax[i][1] * A.ax[k][1] + B.ax[i][2] * A.ax[k][2]) as Vec3);
  const span = (a: Vec3) => { let lo = Infinity, hi = -Infinity; for (const p of s!.v) { const x = a[0] * p[0] + a[1] * p[1] + a[2] * p[2]; lo = Math.min(lo, x); hi = Math.max(hi, x); } return hi - lo; };
  for (const a of axes) { const w = span(a); if (w < thin - 1e-6) { thin = w; n = a; } }
  // which side is the second box on?
  if (n[0] * (d[0] - c[0]) + n[1] * (d[1] - c[1]) + n[2] * (d[2] - c[2]) < n[0] * -c[0] + n[1] * -c[1] + n[2] * -c[2]) n = [-n[0], -n[1], -n[2]];
  // and it runs the way it is longest
  let t: Vec3 = [1, 0, 0], long = -1; for (const a of axes) { const k = a[0] * n[0] + a[1] * n[1] + a[2] * n[2], p = unit([a[0] - k * n[0], a[1] - k * n[1], a[2] - k * n[2]]); if (Math.abs(k) > 0.9) continue; const w = span(p); if (w > long + 1e-6) { long = w; t = p; } }
  const wide = span(cross(n, t)), out = (a: Vec3): Vec3 => [0, 1, 2].map((k) => a[0] * A.ax[0][k] + a[1] * A.ax[1][k] + a[2] * A.ax[2][k]) as Vec3, p = out(c);
  void I; return { p: [A.c[0] + p[0], A.c[1] + p[1], A.c[2] + p[2]], n: out(n), t: out(t), len: long, wide };
}

// ---- the same for shapes that are not boxes: two convex solids given by their corners, facing each other along n (from the first to the second) ----
type P2 = [number, number];
const turnOf = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function hull2(pts: P2[]): P2[] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (q: P2[]) => { const h: P2[] = []; for (const x of q) { while (h.length > 1 && turnOf(h[h.length - 2], h[h.length - 1], x) <= 1e-12) h.pop(); h.push(x); } h.pop(); return h; };
  return p.length < 3 ? p : [...half(p), ...half(p.reverse())];
}
// a face seen along n: its outline, or a narrow strip where only an edge or a corner touches
function face2(v: Vec3[], n: Vec3, t: Vec3, s: Vec3, tol: number, sign: number): { hull: P2[]; at: number } {
  let top = -Infinity; for (const p of v) top = Math.max(top, sign * (p[0] * n[0] + p[1] * n[1] + p[2] * n[2]));
  const near = v.filter((p) => sign * (p[0] * n[0] + p[1] * n[1] + p[2] * n[2]) > top - tol).map((p) => [p[0] * t[0] + p[1] * t[1] + p[2] * t[2], p[0] * s[0] + p[1] * s[1] + p[2] * s[2]] as P2), h = hull2(near); let A = 0;
  for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; A += a[0] * b[1] - a[1] * b[0]; }
  if (h.length > 2 && A / 2 > 1e-5) return { hull: h, at: sign * top };
  const e = 0.012; return { hull: hull2(near.flatMap(([x, y]) => [[x - e, y - e], [x + e, y - e], [x + e, y + e], [x - e, y + e]] as P2[])), at: sign * top };
}
export function facePatch(A: Vec3[], B: Vec3[], n: Vec3, reach: number): Patch | null {
  const t0: Vec3 = unit(Math.abs(n[0]) < 0.8 ? [0, n[2], -n[1]] : [-n[2], 0, n[0]]), s0 = cross(n, t0), tol = reach / 2 + 0.004, a = face2(A, n, t0, s0, tol, 1), b = face2(B, n, t0, s0, tol, -1); if (b.at - a.at > reach) return null;
  let poly: P2[] = a.hull;                                    // what the two faces share
  for (let i = 0; i < b.hull.length && poly.length; i++) {
    const p = b.hull[i], q = b.hull[(i + 1) % b.hull.length], out: P2[] = [];
    for (let k = 0; k < poly.length; k++) { const c = poly[k], d = poly[(k + 1) % poly.length], x = turnOf(p, q, c), y = turnOf(p, q, d); if (x >= 0) out.push(c); if ((x >= 0) !== (y >= 0)) { const f = x / (x - y); out.push([c[0] + (d[0] - c[0]) * f, c[1] + (d[1] - c[1]) * f]); } }
    poly = out;
  }
  if (poly.length < 3) return null; let area = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], w = p[0] * q[1] - p[1] * q[0]; area += w; cx += (p[0] + q[0]) * w; cy += (p[1] + q[1]) * w; } if (!(area > 2e-7)) return null; cx /= 3 * area; cy /= 3 * area;
  // the smallest rectangle round it: how long and how wide, and which way it runs
  let best = Infinity, len = 0, wide = 0, dir: P2 = [1, 0];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1e-6) continue; const u: P2 = [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const r of poly) { const x = r[0] * u[0] + r[1] * u[1], y = r[1] * u[0] - r[0] * u[1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const w = x1 - x0, h = y1 - y0; if (w * h < best - 1e-9) { best = w * h; if (w >= h) { len = w; wide = h; dir = u; } else { len = h; wide = w; dir = [-u[1], u[0]]; } }
  }
  const out = (x: number, y: number, h: number): Vec3 => [t0[0] * x + s0[0] * y + n[0] * h, t0[1] * x + s0[1] * y + n[1] * h, t0[2] * x + s0[2] * y + n[2] * h];
  return { p: out(cx, cy, (a.at + b.at) / 2), n, t: out(dir[0], dir[1], 0), len, wide };
}
