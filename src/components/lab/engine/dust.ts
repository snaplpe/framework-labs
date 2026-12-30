// The dust of things breaking and falling. It hangs in air that moves (tools/lab/wasm/air.c): what comes down pushes the air out from under it and the dust goes with it,
// the wind carries it off, a tornado draws it in. What it looks like is up to post.ts, which walks through it with every line of sight.
// The air itself is worked out in a worker (dust.worker.ts) where it can, so that a heavy step never holds up a picture; the dust is only ever drawn, and nothing in the physics reads it.
import type * as THREE_NS from 'three';
import type { Sim, Vec3 } from './sim';
import type { Mist } from './post';
import { createAir, MOVER, NX, NY, NZ, H, PUFF } from './aircore';
import { hyp3 } from './math.ts';

export type Hue = 0 | 1 | 2;                                 // grey-white of concrete, plaster and stone; red of brick and tile; brown of wood and earth
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
/** Set by the view: pictures are coming slowly, so the dust is stepped less often (the same air, in coarser steps). */
export const load = { heavy: false };
export interface Dust { puff(p: Vec3, amount: number, radius: number, hue: Hue, v?: Vec3): void; update(dt: number, sim: Sim, air: ((p: Vec3) => Vec3) | null, centre: Vec3, floor: number, rain?: number): void; mist: Mist | null; clear(): void; rush(steps: number): void; dispose(): void; readonly amount: number; thick: number }      // amount: how much of it hangs in the air, all told; thick: from how much on it settles faster

export function createDust(THREE: typeof THREE_NS): Dust {
  let tex: THREE_NS.Data3DTexture | null = null, min: Vec3 = [0, 0, 0], amount = 0, hurry = 0, owed = 0, live = false, shown = false, gen = 0, busy = false, ask = 0; const drift: Vec3 = [0, 0, 0], queue: { p: Vec3; a: number; r: number; hue: Hue; v: Vec3 }[] = [];
  const wind = new Float32Array(9 * 5 * 9 * 3);
  // the air runs in a worker when there can be one, and here when there cannot
  let worker: Worker | null = null, local: ReturnType<typeof createAir> | null = null, ready = false;
  try { worker = new Worker(new URL('./dust.worker.ts', import.meta.url), { type: 'module' }); worker.onerror = () => { worker?.terminate(); worker = null; ready = false; busy = false; local = null; }; worker.onmessage = (e: MessageEvent<{ id: number; ready?: boolean; amount?: number; out?: Uint8Array }>) => {
    const m = e.data; if (m.ready) { ready = true; return; } if (m.id !== gen) { busy = false; return; } busy = false; amount = m.amount!; if (tex && m.out) { (tex.image as { data: Uint8Array }).data = m.out; tex.needsUpdate = true; shown = true; }
  }; } catch { worker = null; }
  function start(centre: Vec3, floor: number) {
    const N = NX * NY * NZ; min = [centre[0] - NX * H / 2, floor - 0.02, centre[2] - NZ * H / 2]; amount = 0; live = true; shown = false; drift[0] = drift[1] = drift[2] = 0; gen++; busy = false; owed = 0;
    if (worker) { ready = false; worker.postMessage({ t: 'init', id: gen }); } else { local ??= createAir(); local.init(); ready = true; }
    // (the picture: x, then z, then y, so that layers lie flat)
    if (!tex) { tex = new THREE.Data3DTexture(new Uint8Array(N * 4), NX, NZ, NY); tex.format = THREE.RGBAFormat; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping; tex.unpackAlignment = 1; }
  }
  function tick(dt: number, sim: Sim, air: ((p: Vec3) => Vec3) | null, floor: number, rain: number) {
    for (let j = 0, q = 0; j < 5; j++) for (let k = 0; k < 9; k++) for (let i = 0; i < 9; i++, q += 3) { const a = air ? air([min[0] + NX * H * i / 8, floor + 0.3 + (NY * H - 0.3) * j / 4, min[2] + NZ * H * k / 8]) : null; wind[q] = a ? a[0] : 0.12 * Math.sin(i * 1.7 + k); wind[q + 1] = a ? a[1] : 0; wind[q + 2] = a ? a[2] : 0.12 * Math.cos(k * 1.3 + j); }
    const puffs = new Float32Array(queue.length * PUFF); queue.forEach((e, n) => puffs.set([e.p[0], e.p[1], e.p[2], e.a, e.r, e.hue, e.v[0], e.v[1], e.v[2]], n * PUFF)); queue.length = 0;
    const movers: number[] = [];
    for (const o of sim.objects) {
      if (o.held || o.cl.asleep || o.cl.anchored) continue; const vel = o.body.linvel(), sp = hyp3(vel.x, vel.y, vel.z), big = o.half[0] * o.half[1] * o.half[2]; if (sp < 0.6 || Math.max(o.half[0], o.half[2]) < 0.35 || big < 2e-3) continue;
      const q = o.wr; movers.push(o.wp[0], o.wp[1], o.wp[2], q.x, q.y, q.z, q.w, o.half[0], o.half[1], o.half[2], vel.x, vel.y, vel.z);
    }
    const fade = (air ? 0.16 : 0.085) + 0.5 * rain + Math.min(1.1, 0.45 * Math.max(0, amount / self.thick - 1)), m = air ? air([min[0] + NX * H / 2, floor + 3, min[2] + NZ * H / 2]) : [0.05, 0.12, 0.03]; for (let i = 0; i < 3; i++) drift[i] += clamp(m[i], -14, 14) * dt * 0.8;
    const mv = new Float32Array(movers); ask++;
    if (worker) { busy = true; worker.postMessage({ t: 'step', id: gen, dt, pull: air ? 2.2 : 0.35, sink: 0.10, fade, wind: wind.slice(), min, puffs, movers: mv }, [puffs.buffer, mv.buffer]); }
    else { const r = local!.step(dt, air ? 2.2 : 0.35, 0.10, fade, wind, min, puffs, mv); amount = r.amount; if (tex) { (tex.image as { data: Uint8Array }).data = r.out; tex.needsUpdate = true; shown = true; } }
  }
  const self: Dust = {
    mist: null, get amount() { return amount; }, thick: 520,
    puff(p, a, r, hue, v = [0, 0, 0]) { if (queue.length < 500) queue.push({ p: [...p], a, r, hue, v }); },
    update(dt, sim, air, centre, floor, rain = 0) {
      if (!queue.length && amount < 0.4 && !busy) { hurry = 0; self.mist = null; if (live && amount < 0.4) live = false; return; } if (!live) start(centre, floor);
      const STEP = load.heavy ? 1 / 18 : 1 / 30; owed = Math.min(0.12, owed + dt);
      if (ready && !busy && owed >= STEP) { owed -= STEP; tick(STEP, sim, air, floor, rain); }
      else if (ready && !busy && hurry > 0) { hurry--; tick(STEP, sim, air, floor, rain); }      // (catching up after the picture was taken to another moment: the dust of what broke before it has had that long to spread)
      self.mist = amount > 0.4 && tex && shown ? { tex, min: [min[0], min[1], min[2]], size: [NX * H, NY * H, NZ * H], drift } : null;
    },
    clear() { queue.length = 0; amount = 0; hurry = 0; live = false; shown = false; gen++; self.mist = null; }, rush(n) { hurry = n; }, dispose() { tex?.dispose(); worker?.terminate(); worker = null; },
  };
  void ask;
  return self;
}
