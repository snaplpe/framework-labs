// Tumbleweeds: dry bushes that the wind has torn loose. They roll and hop along with it, are pushed aside by the pointer, go round what is built, and come back on the windward side.
import type { Air } from './air';
import type { Land } from './land';
import type { Loose } from './props';

export interface Tumble { update(dt: number): void; push(p: [number, number, number], v: [number, number]): void; swirl: { x: number; z: number; r: number; v: number } | null }
export function createTumble(loose: Loose, o: { air: Air; land: Land; size: number; roam: number; blocked(x: number, z: number): boolean; keep?: [number, number, number][] }): Tumble {
  const n = loose.at.length / 8, A = loose.at, vx = new Float32Array(n), vz = new Float32Array(n), vy = new Float32Array(n), up = new Float32Array(n); let sd = 321, T = 0, idle = 0; const R = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
  const spin = (i: number, ax: number, az: number, a: number) => { const q = 8 * i + 4, s = Math.sin(a / 2), c = Math.cos(a / 2), bx = ax * s, bz = az * s, [x, y, z, w] = [A[q], A[q + 1], A[q + 2], A[q + 3]]; A[q] = c * x + bx * w - bz * y; A[q + 1] = c * y + bz * x - bx * z; A[q + 2] = c * z + bz * w + bx * y; A[q + 3] = c * w - bx * x - bz * z; const l = Math.hypot(A[q], A[q + 1], A[q + 2], A[q + 3]) || 1; for (let k = 0; k < 4; k++) A[q + k] /= l; };
  return {
    swirl: null,
    push(p, v) { for (let i = 0; i < n; i++) { const dx = A[8 * i] - p[0], dz = A[8 * i + 2] - p[2], d = Math.hypot(dx, dz), sp = Math.hypot(v[0], v[1]); if (d < 1.1 && sp > 0.4) { const k = Math.min(1, sp / 6); vx[i] += (v[0] * 0.30 + dx / (d + 0.1) * 1.4) * k; vz[i] += (v[1] * 0.30 + dz / (d + 0.1) * 1.4) * k; vy[i] += 0.9 * k; idle = 0; } } },
    update(dt) {
      T += dt; const w = o.air.uniforms.uWind.value as { x: number; y: number; z: number; w: number }, sp = w.z; if (sp < 2 && !this.swirl && idle > 4) return; dt = Math.min(dt, 0.05); let moving = false;
      for (let i = 0; i < n; i++) {
        const q = 8 * i, r = o.size * A[q + 3] * 0.5; let x = A[q], z = A[q + 2]; const gust = sp * (0.55 + 0.75 * Math.max(0, Math.sin(T * 0.45 + x * 0.05 + z * 0.04 + i * 0.3)) + 0.25 * Math.sin(T * 1.3 + i * 2.1)); let ax = (w.x * gust - vx[i]) * 0.42, az = (w.y * gust - vz[i]) * 0.42; const s = this.swirl; if (s) { const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz) + 0.2; if (d < s.r) { const k = s.v * (1 - d / s.r); ax += (-dz / d * k - vx[i] * 0.4) * 2 - dx / d * k * 0.9; az += (dx / d * k - vz[i] * 0.4) * 2 - dz / d * k * 0.9; if (up[i] < 6) vy[i] += k * 1.6 * dt * 8; } }
        const v0 = Math.hypot(vx[i], vz[i]), grip = up[i] < 0.02 ? 1.05 : 0, push = Math.hypot(ax, az); if (v0 < 0.05 && push < grip) { vx[i] = vz[i] = 0; } else { vx[i] += ax * dt; vz[i] += az * dt; const v = Math.hypot(vx[i], vz[i]), f = Math.max(0, v - grip * dt * 0.8) / (v || 1); vx[i] *= f; vz[i] *= f; }
        let nx = x + vx[i] * dt, nz = z + vz[i] * dt; const v = Math.hypot(vx[i], vz[i]); if (v > 0.02) { moving = true; if (o.blocked(nx + vx[i] / v * r, nz + vz[i] / v * r)) { const side = (i % 2 ? 1 : -1) * v * 0.8, tx = vx[i]; vx[i] = -vx[i] * 0.25 - vz[i] / v * side; vz[i] = -vz[i] * 0.25 + tx / v * side; nx = x; nz = z; } for (const k of o.keep ?? []) { const dx = nx - k[0], dz = nz - k[1], d = Math.hypot(dx, dz); if (d < k[2] + r) { nx = k[0] + dx / d * (k[2] + r); nz = k[1] + dz / d * (k[2] + r); } } }
        vy[i] -= 6.5 * dt; up[i] += vy[i] * dt; if (up[i] <= 0) { up[i] = 0; vy[i] = v > 1.2 ? R() * v * 0.42 : 0; } spin(i, vz[i] / (v || 1), -vx[i] / (v || 1), v * dt / Math.max(0.1, r));
        if (Math.hypot(nx, nz) > o.roam) { const a = (R() - 0.5) * 1.7, bx = -w.x * Math.cos(a) + w.y * Math.sin(a), bz = -w.y * Math.cos(a) - w.x * Math.sin(a); nx = bx * o.roam * 0.98; nz = bz * o.roam * 0.98; up[i] = 0; } x = nx; z = nz; A[q] = x; A[q + 2] = z; A[q + 1] = o.land.height(x, z) + r * 0.92 + up[i];
      }
      if (moving) { idle = 0; loose.touch(); } else idle += dt;
    },
  };
}
