// What is put in the way of trouble, where making the building itself stronger is no answer: a row of crash bollards across the path the cars come along.
import type { Vec3 } from './math.ts';

/** Ground a thing takes up: [x0, x1, z0, z1]. */
export type Plot = [number, number, number, number];
const GAP = 1.35, OUT = 1.5;                 // from one bollard to the next (people, prams and wheelchairs go between, cars do not); and how far in front of what they protect, m

/** Where they stand. `target`: what is to be protected; `taken`: everything that is on the ground there; `heading`: which way the cars travel, degrees; `ring`: they come from all round. */
export function bollards(target: Plot[], taken: Plot[], centre: Vec3, heading: number, ring: boolean): [number, number][] {
  if (!target.length) return []; const out: [number, number][] = [], free = (x: number, z: number) => !taken.some((t) => x > t[0] - 0.34 && x < t[1] + 0.34 && z > t[2] - 0.34 && z < t[3] + 0.34) && out.every((q) => Math.hypot(q[0] - x, q[1] - z) > 0.8);
  const set = (x: number, z: number, d: [number, number]) => { for (const k of [0, -0.6, 0.55, -1.2, -1.9]) { const X = x + d[0] * k, Z = z + d[1] * k; if (free(X, Z)) { out.push([X, Z]); return; } } };       // (a little further out, where there is a tree in the way)
  if (ring) {
    const x0 = Math.min(...target.map((t) => t[0])) - OUT, x1 = Math.max(...target.map((t) => t[1])) + OUT, z0 = Math.min(...target.map((t) => t[2])) - OUT, z1 = Math.max(...target.map((t) => t[3])) + OUT, nx = Math.max(1, Math.round((x1 - x0) / GAP)), nz = Math.max(1, Math.round((z1 - z0) / GAP));
    for (let i = 0; i < nx; i++) { set(x0 + (x1 - x0) * i / nx, z0, [0, 1]); set(x1 - (x1 - x0) * i / nx, z1, [0, -1]); } for (let i = 0; i < nz; i++) { set(x1, z0 + (z1 - z0) * i / nz, [-1, 0]); set(x0, z1 - (z1 - z0) * i / nz, [1, 0]); } return out;
  }
  const a = heading * Math.PI / 180, d: [number, number] = [Math.cos(a), Math.sin(a)], s: [number, number] = [-d[1], d[0]], c = centre[0] * s[0] + centre[2] * s[1], half = 6.4; let front = Infinity;
  for (const t of target) { const at = [[t[0], t[2]], [t[1], t[2]], [t[1], t[3]], [t[0], t[3]]], l = at.map((p) => p[0] * s[0] + p[1] * s[1] - c); if (Math.min(...l) > half + 0.5 || Math.max(...l) < -half - 0.5) continue; front = Math.min(front, ...at.map((p) => p[0] * d[0] + p[1] * d[1])); }
  if (!isFinite(front)) return []; const n = Math.ceil(half / GAP); for (let i = -n; i <= n; i++) { const l = c + i * GAP, f = front - OUT; set(d[0] * f + s[0] * l, d[1] * f + s[1] * l, d); } return out;
}
