// Finds a place on the slab for a whole building: how much ground it takes up, which way round it stands and where there is room for that. Nothing here knows about the scene; it is given the
// boxes that are taken.
import type { Placed } from './prebuilt.ts';
import { MEMBERS, SOLIDS } from './parts.ts';

export interface Plan { x0: number; x1: number; z0: number; z1: number; y1: number }
export interface Spot { x: number; z: number; q: number }      // where the middle of its plan goes, and how many quarter turns to the left it is given
type Q = { x: number; y: number; z: number; w: number };

const half = (p: Placed): [number, number, number] => {
  const s = p.scale ?? [1, 1, 1]; if (p.kind in SOLIDS) { const d = SOLIDS[p.kind as keyof typeof SOLIDS].dims; return [d[0] * s[0] / 2, d[1] * s[1] / 2, d[2] * s[2] / 2]; }
  const m = MEMBERS[p.kind as keyof typeof MEMBERS]; return [(p.L ?? m.L) / 2, m.section.hy * s[1], m.section.hz * s[2]];
};
/** The ground a list of parts takes up, and how high it goes. */
export function planOf(list: Placed[]): Plan {
  const o: Plan = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, y1: -Infinity };
  for (const p of list) {
    const [a, b, c] = half(p), { x, y, z, w } = p.quat, ex = Math.abs(1 - 2 * (y * y + z * z)) * a + Math.abs(2 * (x * y - w * z)) * b + Math.abs(2 * (x * z + w * y)) * c, ey = Math.abs(2 * (x * y + w * z)) * a + Math.abs(1 - 2 * (x * x + z * z)) * b + Math.abs(2 * (y * z - w * x)) * c, ez = Math.abs(2 * (x * z - w * y)) * a + Math.abs(2 * (y * z + w * x)) * b + Math.abs(1 - 2 * (x * x + y * y)) * c;
    o.x0 = Math.min(o.x0, p.pos[0] - ex); o.x1 = Math.max(o.x1, p.pos[0] + ex); o.z0 = Math.min(o.z0, p.pos[2] - ez); o.z1 = Math.max(o.z1, p.pos[2] + ez); o.y1 = Math.max(o.y1, p.pos[1] + ey);
  }
  return o;
}
/** The same parts turned to the left by q quarter turns about the middle of the plan, and that middle set down at (x, y, z). */
export function setDown(list: Placed[], plan: Plan, spot: Spot, y: number): Placed[] {
  const cx = (plan.x0 + plan.x1) / 2, cz = (plan.z0 + plan.z1) / 2, a = spot.q * Math.PI / 2, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), h = Math.sin(a / 2), k = Math.cos(a / 2);
  const turn = (q: Q): Q => ({ w: k * q.w - h * q.y, x: k * q.x + h * q.z, y: k * q.y + h * q.w, z: k * q.z - h * q.x });
  return list.map((p) => { const X = p.pos[0] - cx, Z = p.pos[2] - cz; return { ...p, pos: [spot.x + c * X + s * Z, p.pos[1] + y, spot.z - s * X + c * Z], quat: turn(p.quat) }; });
}
/** The best free spot for it, if there is one. taken: boxes on the ground [x0, x1, z0, z1]; slab: half its length and width; eye: where it is looked at from; near: where one would like it. */
export function findSpot(plan: Plan, taken: number[][], slab: [number, number], eye: [number, number], near: [number, number], gap = 0.6): Spot | null {
  const W = plan.x1 - plan.x0, D = plan.z1 - plan.z0; let best: Spot | null = null, low = Infinity; const STEP = 0.4;
  for (let q = 0; q < 4; q++) {
    const w = (q % 2 ? D : W) / 2, d = (q % 2 ? W : D) / 2, mx = slab[0] - 0.1 - w, mz = slab[1] - 0.1 - d; if (mx < 0 || mz < 0) continue; const face = [[0, 1], [1, 0], [0, -1], [-1, 0]][q];
    const nx = Math.max(1, Math.ceil(2 * mx / STEP)), nz = Math.max(1, Math.ceil(2 * mz / STEP));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      const x = -mx + 2 * mx * i / nx, z = -mz + 2 * mz * j / nz, ex = eye[0] - x, ez = eye[1] - z, l = Math.hypot(ex, ez) || 1, cost = Math.hypot(x - near[0], z - near[1]) + 7 * (1 - (face[0] * ex + face[1] * ez) / l); if (cost >= low) continue;      // (its front towards whoever is looking)
      let free = true; for (const t of taken) if (x + w + gap > t[0] && x - w - gap < t[1] && z + d + gap > t[2] && z - d - gap < t[3]) { free = false; break; } if (free) { low = cost; best = { x, z, q }; }
    }
  }
  return best;
}
