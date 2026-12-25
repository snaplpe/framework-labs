// Lamps that come on when it gets dark: every wall light, post light and lamp that stands whole where it was put shines on what is round it. The brightest of them throws real
// shadows, so that a lit room shows through its windows and not through its walls. They go out when they are knocked over or broken.
import type * as THREE_NS from 'three';
import type { Block, Part, Sim } from './sim';
import type { KitView } from './kitview';
import { qrot, type Vec3 } from './math.ts';

type T3 = typeof THREE_NS;
interface Bulb { o: Part; p: Vec3; w: number; indoors: boolean }       // w: how strong
/** ready: whether the graphics card has what it takes to draw everything with the lamps on (or off); until it has, they wait. */
export interface Lamps { on: boolean; lights: THREE_NS.Light[]; update(night: number, sim: Sim, camera: THREE_NS.Camera, stirred: boolean, ready: (on: boolean) => boolean): void; bulbs: { x: number; y: number; z: number; w: number }[]; dispose(): void }
// how strong each of them is; the rest go by how much of them shines
const POWER: Record<string, number> = { floor_lamp: 1.5, wall_light: 0.9, lamp_post: 2.4, bedside: 0.7, porch_post: 0.24, fireplace: 1.1 };
// The long lamps in the ceilings of offices: there can be a hundred of them, so they are part of the light that is worked out for rooms (skywork.ts) and not lights of their own.
export function tubes(sim: Sim): Float32Array {
  const out: number[] = []; for (const o of sim.objects) { if (o.kind !== 'strip_light' || ('cells' in o && o.cells) || o.held || o.ghost || !o.links.length || out.length > 200 * 7) continue; const a = qrot(o.wr, [o.half[0], 0, 0]); out.push(o.wp[0], o.wp[1], o.wp[2], a[0], a[1], a[2], 3.4); }
  return new Float32Array(out);
}
export function createLamps(THREE: T3, scene: THREE_NS.Scene, kits: KitView, max: () => boolean): Lamps {
  const make = (far: number) => { const l = new THREE.PointLight(new THREE.Color(1.0, 0.70, 0.40), 0, far, 2); l.visible = false; l.position.set(0, -50, 0); scene.add(l); return l; }, keys = [make(14), make(14)], small = [make(7), make(7), make(7), make(7)], all = [...keys, ...small];
  for (const l of keys) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.camera.near = 0.12; l.shadow.camera.far = 14; l.shadow.bias = -0.004; l.shadow.normalBias = 0.02; l.shadow.radius = 3; l.shadow.autoUpdate = false; }
  let bulbs: Bulb[] = [], count = -1, wait = 0, still = 0; const out: Lamps['bulbs'] = [], held: (Part | null)[] = [null, null], order: Bulb[] = [];
  const WHOLE = (o: Part): o is Block => 'kit' in o && !!o.kit && !('cells' in o && o.cells) && !(o as Block).car, WAYS: Vec3[] = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
  function look(sim: Sim) {
    bulbs = []; for (const o of sim.objects) { if (!WHOLE(o) || o.held || o.ghost || o.broken || o.kind === 'strip_light') continue;      // (long ceiling lamps light their rooms another way, see `tubes`)
      for (const l of kits.lamps(o.kind, o.dims, o.coats, o.ck)) {
      if (qrot(o.wr, [0, 1, 0])[1] < 0.5) continue; const r = qrot(o.wr, l.p), p: Vec3 = [o.wp[0] + r[0], o.wp[1] + r[1], o.wp[2] + r[2]]; let shut = 0;      // (indoors: something in nearly every direction)
      for (const d of WAYS) { let hit = false; sim.world.castRay({ origin: { x: p[0], y: p[1], z: p[2] }, dir: { x: d[0], y: d[1], z: d[2] } } as never, 9, true, undefined, undefined, undefined, undefined, (c) => { const q = sim.partOf(c); if (q && q !== o) hit = true; return false; }); if (hit) shut++; } bulbs.push({ o, p, w: POWER[o.kind] ?? l.w, indoors: shut >= 4 });
    } }
  }
  return {
    get on() { return keys[0].visible; }, bulbs: out, lights: all,
    update(night, sim, camera, stirred, ready) {
      const lit = night > 0; if (keys[0].visible !== lit && !ready(lit)) { out.length = 0; if (!lit) for (const l of all) l.intensity = 0; return; }
      if (keys[0].visible !== lit) { all.forEach((l) => { l.visible = lit; }); wait = 0; count = -1; held[0] = held[1] = null; } if (!lit) { out.length = 0; return; }
      still = stirred ? 0 : still + 1; if (--wait <= 0 || sim.objects.length !== count) { wait = stirred ? 8 : 40; count = sim.objects.length; look(sim); const e = camera.position; bulbs.sort((a, b) => score(b, e) - score(a, e)); order.length = 0; const shone = bulbs.filter((b) => b.indoors).slice(0, 2); for (const b of bulbs) if (shone.length < 2 && !shone.includes(b)) shone.push(b); order.push(...shone, ...bulbs.filter((b) => !shone.includes(b) && !b.indoors)); }
      out.length = 0; all.forEach((l, i) => { const b = order[i]; if (!b) { l.intensity = 0; return; } l.position.set(b.p[0], b.p[1], b.p[2]); l.intensity = Math.PI * night * b.w; });
      keys.forEach((l, i) => { const o = order[i]?.o ?? null; if (o && (o !== held[i] || still === 1 || (stirred && (wait + 3 * i) % (max() ? 6 : 8) === 0))) { held[i] = o; l.shadow.needsUpdate = true; } });
      for (const b of order) if (!b.indoors && out.length < 6) out.push({ x: b.p[0], y: b.p[1], z: b.p[2], w: Math.min(b.w, 2) });
    },
    dispose() { all.forEach((l) => { scene.remove(l); l.dispose(); }); },
  };
  function score(b: Bulb, e: THREE_NS.Vector3) { return b.w / (1 + 0.004 * ((b.p[0] - e.x) ** 2 + (b.p[1] - e.y) ** 2 + (b.p[2] - e.z) ** 2)); }
}
