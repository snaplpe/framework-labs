// What there is to hear in the scene just now: it goes over what the physics reports and what the place is like, and tells sound.ts.
import type * as THREE_NS from 'three';
import { bitOf } from './debris.ts';
import type { HazardRun } from './hazards';
import type { Part, Sim, SimEvent, Vec3 } from './sim';
import type { Hit, Sound, Tread, Voice } from './sound';

export interface Where { id: string; hour: number; wind: number; sea: number }      // sea: how high its waves go, 0 to 1
interface Deps { sound: Sound; sim: Sim; camera: THREE_NS.PerspectiveCamera; keyOf(mat: unknown): string; where(): Where | null }
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), LOUD: Voice[] = ['wind', 'roar', 'rain', 'fire', 'surf', 'wave', 'flood', 'brook', 'birds', 'night', 'rumble', 'diesel'];
const METAL = /steel|alu|iron|copper|brass|galv|stainless|lead|s355/, SOFT = /foam|cloth|leather|rubber|paper|leaf|soil|xps/, PLASTIC = /pvc|gfrp|cfrp|polycarb|acrylic/, TREAD: Record<string, Tread> = { hill: 'grass', lake: 'grass', garden: 'grass', beach: 'snow', alps: 'snow', canyon: 'grass', fire: 'snow' };

export function createListener(d: Deps) {
  const { sound, sim, camera } = d, falling = new WeakMap<Part, [number, number]>(); let tick = 0, burning = 0, gx = 0, gy = 0, gz = 0, shake = 0, was: Part | null = null, trod = 0, foot: Vec3 | null = null;
  // which of the recordings a thing of this stuff and this weight sounds like
  function kindOf(mat: unknown, kg: number): Hit {
    const key = d.keyOf(mat), b = METAL.test(key) ? 'metal' : SOFT.test(key) ? 'foam' : PLASTIC.test(key) ? 'plastic' : bitOf(key); if (b === 'glass' || b === 'dice') return kg > 25 ? 'glassL' : kg > 4 ? 'glassM' : 'glassS'; if (b === 'metal') return kg > 90 ? 'metalL' : kg > 15 ? 'metalM' : 'metalS'; if (b === 'foam') return 'soft'; if (b === 'plastic') return 'plank';
    if (b === 'wood' || b === 'board') return kg > 55 ? 'woodL' : kg > 7 ? 'woodM' : 'woodS'; return kg > 400 ? 'punch' : 'stone';
  }
  const mass = (o: Part) => o.mass, hz = (r: HazardRun | null) => (r && !r.done ? r : null);
  return {
    /** Something has given way. */
    heard(e: SimEvent) {
      if (!sound.on) return;
      switch (e.type) {
        case 'smash': { const kg = e.parts[0]?.mass ?? 5, k = kindOf(e.mat, kg), p = clamp(0.25 + 0.35 * Math.sqrt(Math.max(0, e.area)) + 0.06 * Math.min(6, e.speed), 0.2, 1.1); sound.hit(k, e.point, p, kg); if (k === 'woodL' || k === 'woodM') sound.hit('plank', e.point, 0.7 * p, kg); if (kg > 120) sound.hit('thud', e.point, 0.6 * p, kg); break; }
        case 'fracture': { const kg = e.parts.reduce((m, q) => m + mass(q), 0) || 10, k = kindOf(e.mat, kg); sound.hit(k, e.point, 0.85, kg); if (k.startsWith('wood')) { sound.hit('plank', e.point, 1, 0.4 * kg); sound.hit('woodS', e.point, 0.6, 1.2); } break; }
        case 'crush': sound.hit('stone', e.point, 0.8, 90); sound.hit('punch', e.point, 0.6, 200); break;
        case 'shatter': sound.hit('glassL', e.point, 1, 14); sound.hit('glassM', e.point, 0.7, 3); break;
        case 'crumble': sound.hit('glassS', e.point, 0.35, 0.6); break;
        case 'unlink': { const p = clamp(0.12 + e.force / 60000, 0.12, 0.55); sound.hit(e.how === 'sheared off' ? 'metalS' : 'woodS', e.point, p, 2.5); break; }
        case 'strike': sound.clap(e.point, 1.3); break;
        case 'blast': sound.hit('punch', e.point, 1.4, 4000); sound.clap(e.point, 0.9); break;
      }
    },
    /** A flash far off in the cloud: the thunder comes when it gets here. */
    flash() { if (sound.on) sound.clap(null, 0.35 + 0.3 * Math.random(), 0.8 + 2.4 * Math.random()); },
    /** After every step of the physics: what has come down on something. */
    stepped() {
      if (!sound.on) return; const held = sim.held; if (was && !held && sim.objects.includes(was)) sound.hit(kindOf(was.mat, was.mass), was.wp, clamp(0.2 + 0.04 * Math.log(1 + was.mass), 0.2, 0.5), was.mass); was = held;
      for (const o of sim.objects) {
        if (o.cl.anchored || o.held || (o.cl.asleep && !falling.has(o))) continue; const v = o.cl.parts.length > 1 ? o.cl.v : o.body.linvel(), y = Array.isArray(v) ? v[1] : v.y, s = Array.isArray(v) ? Math.hypot(v[0], v[2]) : Math.hypot(v.x, v.z), f = falling.get(o); if (!f) { if (y < -0.7 || s > 1.5) falling.set(o, [y, s]); continue; }
        const lost = Math.max(y - f[0], f[1] - s - 0.5); if ((f[0] < -0.7 && y > 0.45 * f[0]) || (f[1] > 2.5 && s < 0.5 * f[1])) { if (o.mass > 0.25 && lost > 0.6) { const E = 0.5 * o.mass * lost * lost, p = clamp(0.1 + 0.055 * Math.log(1 + 4 * E), 0.05, 0.95); sound.hit(kindOf(o.mat, o.mass), o.wp, p, o.mass); if (o.mass > 60 && lost > 1.5) sound.hit('thud', o.wp, 0.8 * p, o.mass); } falling.delete(o); } else { f[0] = Math.min(f[0], y); f[1] = Math.max(f[1] * 0.98, s); }
      }
    },
    /** Once a picture. */
    frame(dt: number, tempo: number, run0: HazardRun | null, walking: boolean) {
      sound.frame(dt, tempo); if (!sound.on) return; const c = camera.position, e = camera.matrixWorld.elements, run = hz(run0), at = d.where(), W = new Map<Voice, [number, number?, number?]>(), ear: Vec3 = [c.x, c.y, c.z]; sound.ears(ear, [e[0], e[1], e[2]]);
      const air = run?.air ? run.air([c.x, Math.max(1.5, Math.min(12, c.y)), c.z]) : null, v = Math.max(air ? Math.hypot(air[0], air[1], air[2]) : 0, at?.wind ?? 0); if (v > 1.2) W.set('wind', [clamp(0.055 * Math.pow(v, 0.85), 0, 1.1), 0.82 + v / 95, 420 + 130 * v]);
      if (run?.vortex) { const x = run.vortex, far = Math.max(0, Math.hypot(c.x - x.x, c.z - x.z) - x.rc), n = clamp(1.25 / (1 + far / (9 + 2.4 * x.rc)), 0, 1.2) * clamp(x.vmax / 70, 0.45, 1.15); W.set('roar', [n, 0.46, 260 + 900 * n]); W.set('rumble', [0.8 * n, 1.1]); }
      if (run && run.rain > 0.02) W.set('rain', [0.75 * run.rain, 1, 16000]);
      // the ground
      if (run) { const g = run.ground, u = Math.hypot(g[0] - gx, g[1] - gy, g[2] - gz) / Math.max(dt * Math.max(tempo, 0.1), 1e-3); gx = g[0]; gy = g[1]; gz = g[2]; shake += (Math.min(u, 4) - shake) * Math.min(1, dt * 4); if (run.kind === 'earthquake') W.set('rumble', [clamp(0.18 + 0.85 * shake, 0, 1.2), 0.95 + 0.12 * shake]); } else shake = 0;
      if (run?.flow) { if (run.kind === 'landslide') W.set('rumble', [0.95, 1.25]); else { W.set('flood', [0.8, 0.62, 5200]); W.set('wave', [0.55, 0.7, 2600]); W.set('rumble', [0.35, 1]); } }
      if (run?.crane) { const q = run.crane.at, far = Math.hypot(c.x - q[0], c.z - q[2]); W.set('diesel', [0.55 / (1 + far / 26), 0.92 + 0.42 * run.crane.smoke]); }
      if (tick++ % 12 === 0) { burning = 0; for (const o of sim.objects) if (o.fire?.burning && !o.fire.out) burning += 1 / (1 + (Math.hypot(o.wp[0] - c.x, o.wp[1] - c.y, o.wp[2] - c.z) / 7) ** 1.4); } if (burning > 0.02) W.set('fire', [clamp(0.42 * Math.sqrt(burning), 0, 1), 0.92]);
      // where the lab stands
      if (at) {
        const day = at.hour > 5.2 && at.hour < 19.6, high = 1 / (1 + Math.max(0, c.y - 4) / 26), still = run && run.kind !== 'crane' && run.kind !== 'cars' ? 0.15 : 1; if (at.id === 'beach') W.set('surf', [(0.42 + 0.5 * at.sea) * high * (run?.flow ? 0.4 : 1)]);
        if (at.id === 'hill' || at.id === 'lake' || at.id === 'garden') W.set(day ? 'birds' : 'night', [(day ? 0.32 : 0.28) * high * still]); if (at.id === 'beach' && !day) W.set('night', [0.14 * high * still]); if (at.id === 'garden' || at.id === 'lake') W.set('brook', [(at.id === 'garden' ? 0.2 : 0.09) * high, 1, 7000]); if (at.id === 'fire') W.set('rumble', [Math.max(0.2 * still, W.get('rumble')?.[0] ?? 0), 0.8]);
      }
      for (const k of LOUD) { const w = W.get(k); if (w) sound.want(k, w[0], w[1] ?? 1, w[2] ?? 20000); else sound.want(k, 0); }
      // one's own feet
      if (walking && foot) { const go = Math.hypot(c.x - foot[0], c.z - foot[2]); if (go < 1) trod += go; if (trod > 0.78) { trod = 0; const h = sim.raycast([c.x, c.y - 0.6, c.z], [0, -1, 0]), o = h?.obj, b = o ? bitOf(d.keyOf(o.mat)) : ''; sound.step(o ? (b === 'wood' || b === 'board' ? 'wood' : b === 'foam' ? 'carpet' : 'concrete') : at ? TREAD[at.id] ?? 'grass' : 'concrete', 0.3); } } foot = walking ? ear : null;
    },
  };
}
export type Listener = ReturnType<typeof createListener>;
