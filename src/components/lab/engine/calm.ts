// Water that is simply there: the sea, a lake, a pond. What ends up in it floats or sinks as its weight and shape have it, is slowed down, and drifts to a stop.
// (Water on the move, a flood or a wave, is worked out in water.ts. Both ask here how much of it a part pushes aside.)
import type { Block, Member, Part, Sim } from './sim';
import type { SolidSpec } from './parts';
import { clamp, qrot, type Vec3 } from './math.ts';

type Cat = { MATERIALS: Record<string, { density: number }>; SOLIDS: Record<string, unknown> };
const isMember = (o: Part): o is Member => 'sec' in o, G = 9.81;
// what shuts the water out floats higher than it is heavy: a car or a fridge for a minute or two, until it has filled
const SEALED: Record<string, number> = { fridge: 0.7, washer: 0.35, cooker: 0.3, drum_empty: 0.97, drum_full: 0.97, water_tank: 0.9, bin: 0.6, water_butt: 0.9, sofa: 0.5, armchair: 0.5, bed: 0.4, gas_cylinder: 0.9 }, WETS: Record<string, number> = { leaf: 850, cloth: 800, paper: 850, foam: 55 };
export interface Displacer { volume(o: Part): number; soak(o: Part, dt: number): void }
export function createDisplacer(cat: Cat): Displacer {
  const soaked = new Map<Part, number>(), spec = (o: Part) => cat.SOLIDS[o.kind] as SolidSpec;
  // What fittings push aside is what they are made of, not the space they enclose: water gets into a cupboard or a heat pump as fast as it rises round it
  const stuff = (o: Part) => { const cells = 'cells' in o ? o.cells : (o as Block).kit?.cells; if (!cells || cells[0].rho === undefined) return 0; let V = 0; for (const c of cells) V += c.vol * c.rho! / (WETS[c.mat!] ?? cat.MATERIALS[c.mat!]?.density ?? 1500); return V; };
  const solid = (o: Part) => (isMember(o) ? o.sec.A * o.L : 'cells' in o ? o.cells.reduce((s, c) => s + c.vol, 0) : (o as Block).kit ? (o as Block).kit!.cells.reduce((s, c) => s + c.vol, 0) : spec(o).model ? o.mass / 2500 : (o as Block).shape === 'cyl' ? Math.PI * o.half[0] * o.half[0] * 2 * o.half[1] : 8 * o.half[0] * o.half[1] * o.half[2]);
  return {
    volume(o) { if (isMember(o) || ('cells' in o && !stuff(o))) return solid(o); if ('cells' in o) return stuff(o); const K = spec(o), box = 8 * o.half[0] * o.half[1] * o.half[2], air = (o as Block).car ? 0.5 : SEALED[o.kind] ?? 0; if (!air) return (o as Block).kit ? stuff(o) : K.model ? o.mass / (/timber|wood|ply/i.test(K.made ?? '') || K.material === 'timber' ? 520 : 1500) : solid(o); return Math.max(o.mass / 1600, box * air * Math.exp(-(soaked.get(o) ?? 0) / 100)); },
    soak(o, dt) { if (!isMember(o) && !('cells' in o)) soaked.set(o, (soaked.get(o) ?? 0) + dt); },
  };
}

const NONE = -1e6;
/** level: how high the water stands there now (below everything where there is none). splash: something has just gone in. Returns how many things are in the water. */
export function createCalm(sim: Sim, displacer: Displacer) {
  const wet = new Set<Part>();
  return (dt: number, level: (x: number, z: number) => number, rho: number, splash?: (p: Vec3, size: number, speed: number) => void): number => {
    if (sim.frozen || dt <= 0) return wet.size; dt = Math.min(dt, 0.05);
    for (const o of sim.objects) {
      if (o.held || o.ghost || o.cl.anchored) continue; const R = Math.hypot(o.half[0], o.half[1], o.half[2]), top = level(o.wp[0], o.wp[2]); if (top <= NONE / 2 || o.wp[1] - R > top + 0.5) { wet.delete(o); continue; }
      const ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a, i) => { const e = qrot(o.wr, a as Vec3); return [e[0] * o.half[i], e[1] * o.half[i], e[2] * o.half[i]] as Vec3; }), mid = qrot(o.wr, o.off), c: Vec3 = [o.wp[0] + mid[0], o.wp[1] + mid[1], o.wp[2] + mid[2]], hy = (Math.abs(ax[0][1]) + Math.abs(ax[1][1]) + Math.abs(ax[2][1])) / 2; if (c[1] - 2 * hy > top + 0.3) { wet.delete(o); continue; }
      const vol = displacer.volume(o), v = o.body.linvel(), w = o.body.angvel(), m = o.mass / 8; let under = 0; if (o.cl.asleep && wet.has(o)) continue;
      for (let k = 0; k < 8; k++) {      // in eight pieces, each in its own water, so that it turns the way it floats best
        const e = [k & 1 ? 0.5 : -0.5, k & 2 ? 0.5 : -0.5, k & 4 ? 0.5 : -0.5], r: Vec3 = [0, 1, 2].map((q) => mid[q] + e[0] * ax[0][q] + e[1] * ax[1][q] + e[2] * ax[2][q]) as Vec3, p: Vec3 = [o.wp[0] + r[0], o.wp[1] + r[1], o.wp[2] + r[2]], l = level(p[0], p[2]); if (l <= NONE / 2) continue; const f = clamp((l - (p[1] - hy)) / (2 * hy), 0, 1); if (f <= 0) continue; under += f / 8;
        const vp: Vec3 = [v.x + w.y * r[2] - w.z * r[1], v.y + w.z * r[0] - w.x * r[2], v.z + w.x * r[1] - w.y * r[0]], sp = Math.hypot(...vp), a = 4 * (o.half[0] * o.half[1] + o.half[1] * o.half[2] + o.half[0] * o.half[2]) / 24, drag = Math.min(0.5 * rho * 1.2 * a * f * sp + 25 * m * f * (f < 1 ? 0.06 : 0.02), 0.5 * m / dt), up = rho * G * vol / 8 * f;
        o.body.applyImpulseAtPoint({ x: -drag * vp[0] * dt, y: (up - drag * vp[1]) * dt, z: -drag * vp[2] * dt }, { x: p[0], y: p[1], z: p[2] }, true);
      }
      if (under > 0) { displacer.soak(o, dt); if (!wet.has(o)) { wet.add(o); if (splash && v.y < -0.8) splash([o.wp[0], top, o.wp[2]], Math.min(2.5, R), -v.y); } } else wet.delete(o);
    }
    for (const o of Array.from(wet)) if (!sim.objects.includes(o)) wet.delete(o); return wet.size;
  };
}
