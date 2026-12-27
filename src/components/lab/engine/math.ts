// Small vector and rotation helpers shared by the engine: plain arrays and plain objects, nothing imported.
export type Vec3 = [number, number, number];
export interface Quat { x: number; y: number; z: number; w: number }
export type XYZ = { x: number; y: number; z: number };

export const QI: Quat = { x: 0, y: 0, z: 0, w: 1 };
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const smooth = (t: number) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
// Lengths, to the last bit what Math.hypot gives (the largest is divided out, and what rounding loses is carried along), without the price of calling it: the physics asks for some hundred thousand of them a second.
export const hyp2 = (a: number, b: number) => { if (a < 0) a = -a; if (b < 0) b = -b; const m = a > b ? a : b; if (!(m > 0 && m < Infinity)) return a + b + 0; const x = a / m, y = b / m; return Math.sqrt(x * x + y * y) * m; };
export const hyp3 = (a: number, b: number, c: number) => { if (a < 0) a = -a; if (b < 0) b = -b; if (c < 0) c = -c; const n = a > b ? a : b, m = n > c ? n : c; if (!(m > 0 && m < Infinity)) return a + b + c + 0; const x = a / m, y = b / m, z = c / m, u = x * x, v = y * y, p = u + v, k = (p - u) - v; return Math.sqrt(p + (z * z - k)) * m; };
export const hyp4 = (a: number, b: number, c: number, d: number) => { if (a < 0) a = -a; if (b < 0) b = -b; if (c < 0) c = -c; if (d < 0) d = -d; const n = a > b ? a : b, o = c > d ? c : d, m = n > o ? n : o; if (!(m > 0 && m < Infinity)) return a + b + c + d + 0; const x = a / m, y = b / m, z = c / m, w = d / m, u = x * x, v = y * y, p = u + v, k = (p - u) - v, s = z * z - k, q = p + s, l = (q - p) - s; return Math.sqrt(q + (w * w - l)) * m; };
export const len = (a: Vec3) => hyp3(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => { const l = hyp3(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const xyz = (a: Vec3): XYZ => ({ x: a[0], y: a[1], z: a[2] });

export function qrot(q: Quat, v: Vec3): Vec3 {
  const { x, y, z, w } = q, vx = v[0], vy = v[1], vz = v[2];
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx];
}
export const qinv = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
export function qmul(a: Quat, b: Quat): Quat {
  return { x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
           z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z };
}
export const qaxis = (ax: Vec3, ang: number): Quat => { const s = Math.sin(ang / 2); return { x: ax[0] * s, y: ax[1] * s, z: ax[2] * s, w: Math.cos(ang / 2) }; };
export const qnorm = (q: Quat): Quat => { const l = hyp4(q.x, q.y, q.z, q.w) || 1; return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l }; };
// a small turn given as a vector: its direction is the axis, its length the angle
export const qturn = (r: Vec3): Quat => { const a = hyp3(r[0], r[1], r[2]); if (a < 1e-9) return QI; const s = Math.sin(a / 2) / a; return { x: r[0] * s, y: r[1] * s, z: r[2] * s, w: Math.cos(a / 2) }; };

// 3 x 3 matrices, row by row
export type Mat3 = Float64Array | number[];
export function qmat(q: Quat): number[] {
  const { x, y, z, w } = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}
export const mv = (m: Mat3, v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
// R J Rt: a tensor given in a part's own axes, seen from outside
export function turned(R: Mat3, J: Mat3): number[] {
  const t = new Array<number>(9), o = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) t[3 * i + j] = R[3 * i] * J[j] + R[3 * i + 1] * J[3 + j] + R[3 * i + 2] * J[6 + j];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[3 * i + j] = t[3 * i] * R[3 * j] + t[3 * i + 1] * R[3 * j + 1] + t[3 * i + 2] * R[3 * j + 2];
  return o;
}
export function inv3(m: Mat3): number[] {
  const [a, b, c, d, e, f, g, h, i] = m as number[], A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C || 1e-30;
  return [A / D, (c * h - b * i) / D, (b * f - c * e) / D, B / D, (a * i - c * g) / D, (c * d - a * f) / D, C / D, (b * g - a * h) / D, (a * e - b * d) / D];
}
// The principal axes of a symmetric tensor (Jacobi): its three values, and the rotation that takes the axes to them.
export function principal(m: Mat3): { d: Vec3; q: Quat } {
  const a = Array.from(m), v = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let sweep = 0; sweep < 24; sweep++) {
    const off = a[1] * a[1] + a[2] * a[2] + a[5] * a[5]; if (off < 1e-22 * (a[0] * a[0] + a[4] * a[4] + a[8] * a[8])) break;
    for (const [p, r] of [[0, 1], [0, 2], [1, 2]]) {
      const apr = a[3 * p + r]; if (Math.abs(apr) < 1e-300) continue;
      const th = (a[4 * r] - a[4 * p]) / (2 * apr), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const x = a[3 * k + p], y = a[3 * k + r]; a[3 * k + p] = c * x - s * y; a[3 * k + r] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[3 * p + k], y = a[3 * r + k]; a[3 * p + k] = c * x - s * y; a[3 * r + k] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = v[3 * k + p], y = v[3 * k + r]; v[3 * k + p] = c * x - s * y; v[3 * k + r] = s * x + c * y; }
    }
  }
  const det = v[0] * (v[4] * v[8] - v[5] * v[7]) - v[1] * (v[3] * v[8] - v[5] * v[6]) + v[2] * (v[3] * v[7] - v[4] * v[6]);
  if (det < 0) for (const k of [2, 5, 8]) v[k] = -v[k];
  const T = v[0] + v[4] + v[8]; let q: Quat;
  if (T > 0) { const s = Math.sqrt(T + 1) * 2; q = { w: s / 4, x: (v[7] - v[5]) / s, y: (v[2] - v[6]) / s, z: (v[3] - v[1]) / s }; }
  else if (v[0] > v[4] && v[0] > v[8]) { const s = Math.sqrt(1 + v[0] - v[4] - v[8]) * 2; q = { w: (v[7] - v[5]) / s, x: s / 4, y: (v[1] + v[3]) / s, z: (v[2] + v[6]) / s }; }
  else if (v[4] > v[8]) { const s = Math.sqrt(1 + v[4] - v[0] - v[8]) * 2; q = { w: (v[2] - v[6]) / s, x: (v[1] + v[3]) / s, y: s / 4, z: (v[5] + v[7]) / s }; }
  else { const s = Math.sqrt(1 + v[8] - v[0] - v[4]) * 2; q = { w: (v[3] - v[1]) / s, x: (v[2] + v[6]) / s, y: (v[5] + v[7]) / s, z: s / 4 }; }
  return { d: [Math.max(a[0], 1e-9), Math.max(a[4], 1e-9), Math.max(a[8], 1e-9)], q: qnorm(q) };
}
// numbers that look random but are the same every time for the same seed
export function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
