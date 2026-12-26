// The dust of things breaking and falling. It hangs in air that moves (tools/lab/wasm/air.c): what comes down pushes the air out from under it and the dust goes with it,
// the wind carries it off, a tornado draws it in. What it looks like is up to post.ts, which walks through it with every line of sight.
import type * as THREE_NS from 'three';
import type { Sim, Vec3 } from './sim';
import { AIR_WASM } from './kernels.ts';
import type { Mist } from './post';

export type Hue = 0 | 1 | 2;                                 // grey-white of concrete, plaster and stone; red of brick and tile; brown of wood and earth
interface Kernel { memory: WebAssembly.Memory; init(a: number, b: number, c: number, h: number): void; where(i: number): number; step(dt: number, pull: number, sink: number, fade: number): number }
const NX = 60, NY = 22, NZ = 52, H = 0.5, clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
/** Set by the view: pictures are coming slowly, so the dust is stepped less often (the same air, in coarser steps). */
export const load = { heavy: false };
export interface Dust { puff(p: Vec3, amount: number, radius: number, hue: Hue, v?: Vec3): void; update(dt: number, sim: Sim, air: ((p: Vec3) => Vec3) | null, centre: Vec3, floor: number, rain?: number): void; mist: Mist | null; clear(): void; dispose(): void; readonly amount: number; thick: number }      // amount: how much of it hangs in the air, all told; thick: from how much on it settles faster

export function createDust(THREE: typeof THREE_NS): Dust {
  let K: Kernel | null = null, tex: THREE_NS.Data3DTexture | null = null, F: Float32Array[] = [], bg: Float32Array, out: Uint8Array, min: Vec3 = [0, 0, 0], amount = 0, owed = 0, live = false; const drift: Vec3 = [0, 0, 0], queue: { p: Vec3; a: number; r: number; hue: Hue; v: Vec3 }[] = [];
  function start(centre: Vec3, floor: number) {
    if (!K) { const s = atob(AIR_WASM), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); K = new WebAssembly.Instance(new WebAssembly.Module(b), {}).exports as unknown as Kernel; }
    K.init(NX, NY, NZ, H); const N = NX * NY * NZ; bg = new Float32Array(K.memory.buffer, K.where(6), 9 * 5 * 9 * 3); min = [centre[0] - NX * H / 2, floor - 0.02, centre[2] - NZ * H / 2]; amount = 0; live = true; void N; drift[0] = drift[1] = drift[2] = 0;
    // (the picture: x, then z, then y, so that layers lie flat)
    if (!tex) { tex = new THREE.Data3DTexture(new Uint8Array(N * 4), NX, NZ, NY); tex.format = THREE.RGBAFormat; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping; tex.unpackAlignment = 1; }
  }
  const fields = () => { const N = NX * NY * NZ; F = [0, 1, 2, 3, 4, 5].map((i) => new Float32Array(K!.memory.buffer, K!.where(i), N)); out = new Uint8Array(K!.memory.buffer, K!.where(7), N * 4); };        // (they change places every step)
  function tick(dt: number, sim: Sim, air: ((p: Vec3) => Vec3) | null, floor: number, rain: number) {
    fields(); const [u, v, w, ...d] = F;
    for (let j = 0, q = 0; j < 5; j++) for (let k = 0; k < 9; k++) for (let i = 0; i < 9; i++, q += 3) { const a = air ? air([min[0] + NX * H * i / 8, floor + 0.3 + (NY * H - 0.3) * j / 4, min[2] + NZ * H * k / 8]) : null; bg[q] = a ? a[0] : 0.12 * Math.sin(i * 1.7 + k); bg[q + 1] = a ? a[1] : 0; bg[q + 2] = a ? a[2] : 0.12 * Math.cos(k * 1.3 + j); }
    // new dust, and the push it came with
    for (const e of queue) {
      const c = [(e.p[0] - min[0]) / H, (e.p[1] - min[1]) / H, (e.p[2] - min[2]) / H], r = Math.max(0.8, e.r / H), i0 = Math.max(0, Math.floor(c[0] - r)), i1 = Math.min(NX - 1, Math.ceil(c[0] + r)), j0 = Math.max(0, Math.floor(c[1] - r)), j1 = Math.min(NY - 1, Math.ceil(c[1] + r)), k0 = Math.max(0, Math.floor(c[2] - r)), k1 = Math.min(NZ - 1, Math.ceil(c[2] + r)), D = d[e.hue];
      for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const x = i + 0.5 - c[0], y = j + 0.5 - c[1], z = k + 0.5 - c[2], g = 1 - (x * x + y * y + z * z) / (r * r); if (g <= 0) continue; const o = (j * NZ + k) * NX + i; D[o] = Math.min(1.2, D[o] + e.a * g); u[o] += e.v[0] * g; v[o] += e.v[1] * g; w[o] += e.v[2] * g; }
    } queue.length = 0;
    // what moves through the air takes the air it is in along with it
    for (const o of sim.objects) {
      if (o.held || o.cl.asleep || o.cl.anchored) continue; const vel = o.body.linvel(), sp = Math.hypot(vel.x, vel.y, vel.z), big = o.half[0] * o.half[1] * o.half[2]; if (sp < 0.6 || Math.max(o.half[0], o.half[2]) < 0.35 || big < 2e-3) continue;
      const q = o.wr, X = (a: number, b: number, c: number) => { const tx = 2 * (q.y * c - q.z * b), ty = 2 * (q.z * a - q.x * c), tz = 2 * (q.x * b - q.y * a); return [a + q.w * tx + q.y * tz - q.z * ty, b + q.w * ty + q.z * tx - q.x * tz, c + q.w * tz + q.x * ty - q.y * tx]; }, n = o.half.map((l) => Math.max(1, Math.min(8, Math.round(2 * l / 0.45))));
      for (let a = 0; a < n[0]; a++) for (let b = 0; b < n[1]; b++) for (let c = 0; c < n[2]; c++) { const r = X((2 * a + 1 - n[0]) / n[0] * o.half[0], (2 * b + 1 - n[1]) / n[1] * o.half[1], (2 * c + 1 - n[2]) / n[2] * o.half[2]), i = Math.floor((o.wp[0] + r[0] - min[0]) / H), j = Math.floor((o.wp[1] + r[1] - min[1]) / H), k = Math.floor((o.wp[2] + r[2] - min[2]) / H); if (i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ) continue; const m = (j * NZ + k) * NX + i, f = 0.65; u[m] += f * (vel.x - u[m]); v[m] += f * (vel.y - v[m]); w[m] += f * (vel.z - w[m]); }
    }
    // (a whole house coming down at once raises more than anybody can see through: what there is too much of settles soon)
    amount = K!.step(dt, air ? 2.2 : 0.35, 0.10, (air ? 0.16 : 0.085) + 0.5 * rain + Math.min(1.1, 0.45 * Math.max(0, amount / self.thick - 1))); (tex!.image.data as unknown as Uint8Array).set(out); tex!.needsUpdate = true; const m = air ? air([min[0] + NX * H / 2, floor + 3, min[2] + NZ * H / 2]) : [0.05, 0.12, 0.03]; for (let i = 0; i < 3; i++) drift[i] += clamp(m[i], -14, 14) * dt * 0.8;
  }
  const self: Dust = {
    mist: null, get amount() { return amount; }, thick: 520,
    puff(p, a, r, hue, v = [0, 0, 0]) { if (queue.length < 500) queue.push({ p: [...p], a, r, hue, v }); },
    update(dt, sim, air, centre, floor, rain = 0) {
      if (!queue.length && amount < 0.4) { self.mist = null; if (live && amount < 0.4) live = false; return; } if (!live) start(centre, floor);
      const STEP = load.heavy ? 1 / 18 : 1 / 30; owed = Math.min(0.12, owed + dt); let n = 0; while (owed >= STEP && n++ < 2) { owed -= STEP; tick(STEP, sim, air, floor, rain); } self.mist = amount > 0.4 && tex ? { tex, min: [min[0], min[1], min[2]], size: [NX * H, NY * H, NZ * H], drift } : null;
    },
    clear() { queue.length = 0; amount = 0; live = false; self.mist = null; }, dispose() { tex?.dispose(); },
  };
  return self;
}
