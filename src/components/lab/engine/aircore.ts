// The air that the dust hangs in (tools/lab/wasm/air.c), with what goes into it. It is the same work whether it runs here or in a worker (dust.worker.ts):
// the dust is only a picture, so nothing in the physics ever reads it, and it can run on another thread without changing anything that happens.
import { AIR_WASM } from './kernels.ts';

interface Kernel { memory: WebAssembly.Memory; init(a: number, b: number, c: number, h: number): void; where(i: number): number; step(dt: number, pull: number, sink: number, fade: number): number }
export const NX = 60, NY = 22, NZ = 52, H = 0.5;
export const PUFF = 9, MOVER = 13;   // numbers in one new puff (x y z, amount, radius, hue, vx vy vz) and in one thing moving through the air (x y z, rotation x y z w, half sizes, velocity)

export function createAir() {
  let K: Kernel | null = null, bg: Float32Array;
  const fields = () => { const N = NX * NY * NZ; return { F: [0, 1, 2, 3, 4, 5].map((i) => new Float32Array(K!.memory.buffer, K!.where(i), N)), out: new Uint8Array(K!.memory.buffer, K!.where(7), N * 4) }; };      // (they change places every step)
  return {
    init() {
      if (!K) { const s = atob(AIR_WASM), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); K = new WebAssembly.Instance(new WebAssembly.Module(b), {}).exports as unknown as Kernel; }
      K.init(NX, NY, NZ, H); bg = new Float32Array(K.memory.buffer, K.where(6), 9 * 5 * 9 * 3);
    },
    /** One step. Returns how much dust hangs in the air, and the picture of it (a copy, to be handed on). */
    step(dt: number, pull: number, sink: number, fade: number, wind: Float32Array, min: ArrayLike<number>, puffs: Float32Array, movers: Float32Array): { amount: number; out: Uint8Array } {
      const { F } = fields(), [u, v, w, ...d] = F; bg.set(wind);
      // new dust, and the push it came with
      for (let n = 0; n < puffs.length; n += PUFF) {
        const px = puffs[n], py = puffs[n + 1], pz = puffs[n + 2], a = puffs[n + 3], rad = puffs[n + 4], hue = puffs[n + 5], vx = puffs[n + 6], vy = puffs[n + 7], vz = puffs[n + 8];
        const c = [(px - min[0]) / H, (py - min[1]) / H, (pz - min[2]) / H], r = Math.max(0.8, rad / H), i0 = Math.max(0, Math.floor(c[0] - r)), i1 = Math.min(NX - 1, Math.ceil(c[0] + r)), j0 = Math.max(0, Math.floor(c[1] - r)), j1 = Math.min(NY - 1, Math.ceil(c[1] + r)), k0 = Math.max(0, Math.floor(c[2] - r)), k1 = Math.min(NZ - 1, Math.ceil(c[2] + r)), D = d[hue];
        for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const x = i + 0.5 - c[0], y = j + 0.5 - c[1], z = k + 0.5 - c[2], g = 1 - (x * x + y * y + z * z) / (r * r); if (g <= 0) continue; const o = (j * NZ + k) * NX + i; D[o] = Math.min(1.2, D[o] + a * g); u[o] += vx * g; v[o] += vy * g; w[o] += vz * g; }
      }
      // what moves through the air takes the air it is in along with it
      for (let n = 0; n < movers.length; n += MOVER) {
        const wx = movers[n], wy = movers[n + 1], wz = movers[n + 2], qx = movers[n + 3], qy = movers[n + 4], qz = movers[n + 5], qw = movers[n + 6], h0 = movers[n + 7], h1 = movers[n + 8], h2 = movers[n + 9], vx = movers[n + 10], vy = movers[n + 11], vz = movers[n + 12];
        const X = (a: number, b: number, c: number) => { const tx = 2 * (qy * c - qz * b), ty = 2 * (qz * a - qx * c), tz = 2 * (qx * b - qy * a); return [a + qw * tx + qy * tz - qz * ty, b + qw * ty + qz * tx - qx * tz, c + qw * tz + qx * ty - qy * tx]; };
        const n0 = Math.max(1, Math.min(8, Math.round(2 * h0 / 0.45))), n1 = Math.max(1, Math.min(8, Math.round(2 * h1 / 0.45))), n2 = Math.max(1, Math.min(8, Math.round(2 * h2 / 0.45)));
        for (let a = 0; a < n0; a++) for (let b = 0; b < n1; b++) for (let c = 0; c < n2; c++) {
          const r = X((2 * a + 1 - n0) / n0 * h0, (2 * b + 1 - n1) / n1 * h1, (2 * c + 1 - n2) / n2 * h2), i = Math.floor((wx + r[0] - min[0]) / H), j = Math.floor((wy + r[1] - min[1]) / H), k = Math.floor((wz + r[2] - min[2]) / H);
          if (i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ) continue; const m = (j * NZ + k) * NX + i, f = 0.65; u[m] += f * (vx - u[m]); v[m] += f * (vy - v[m]); w[m] += f * (vz - w[m]);
        }
      }
      const amount = K!.step(dt, pull, sink, fade);
      return { amount, out: fields().out.slice() };
    },
  };
}
