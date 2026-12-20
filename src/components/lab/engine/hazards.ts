// Simulated disasters: earthquake, wind, storm, tornado, flood, fire.
//
// Each one acts on the scene the way the real thing acts on a building, and leaves the breaking to the engine that already
// decides it (sim.ts: member stress, buckling, fixings, glass, crushing):
//   earthquake  the ground itself is moved, along a synthetic record scaled to a peak ground acceleration
//   wind        pressure on every exposed face, suction on sheltered and roof faces (q = 1/2 rho v^2 x pressure coefficient)
//   storm       the same, in squalls that veer
//   tornado     a Rankine vortex crossing the scene: tangential wind, inflow, updraft and the pressure drop in its core
//   flood       buoyancy on what is under water and drag from the current, behind a front if the water arrives as one
//   fire        parts heat up from what burns near them; timber chars, steel and aluminium soften, glass cracks (Eurocode curves)
// This file is physics only. What it looks like is in effects.ts.
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Block, Contact, FireState, Hazard, Member, Part, Sim } from './sim';
import type { Material, SolidSpec } from './parts';

type Vec3 = [number, number, number];
type Rapier = typeof RAPIER;
export type HazardKind = 'earthquake' | 'wind' | 'storm' | 'tornado' | 'flood' | 'landslide' | 'fire' | 'cars' | 'mystery' | 'mystery2';

const G = 9.81, AIR = 1.225, WATER = 1000;
export const FIRE_RATE = 90;             // a fire is shown ninety times faster than life: one second is a minute and a half

interface Level { name: string; note: string; [k: string]: number | string }
// What each setting means in real units. Tornado cores are drawn to the lab's scale (a real one is 50 to 500 m across).
export const HAZARDS: Record<HazardKind, { label: string; reveal?: string; blurb: string; aim: 'none' | 'from' | 'path' | 'point'; levels: Level[] }> = {
  earthquake: { label: 'Earthquake', aim: 'none', blurb: 'The ground moves under everything, and a building shakes harder the higher up it is. What is not tied down slides, topples or is thrown; what is tied down tears at its fixings.', levels: [
    { name: 'Moderate', note: 'M 6 · peak 0.3 g', pga: 0.3, fg: 2.6, dur: 16 },
    { name: 'Strong', note: 'M 7 · peak 0.6 g', pga: 0.6, fg: 2.0, dur: 22 },
    { name: 'Severe', note: 'M 7.5 · peak 1.0 g', pga: 1.0, fg: 1.6, dur: 28 },
    { name: 'Catastrophic', note: 'M 8+, on the fault · peak 1.8 g', pga: 1.8, fg: 1.2, dur: 34 }] },
  wind: { label: 'Intense wind', aim: 'from', blurb: 'Steady wind with gusts, on everything in the scene. It pushes on what faces it, pulls on what is behind, lifts roofs and anything it can get under.', levels: [
    { name: 'Gale', note: '90 km/h sustained', v: 25, gust: 0.15, veer: 6 },
    { name: 'Hurricane, category 1', note: '130 km/h sustained', v: 36, gust: 0.18, veer: 8 },
    { name: 'Hurricane, category 3', note: '190 km/h sustained', v: 53, gust: 0.2, veer: 10 },
    { name: 'Hurricane, category 5', note: '260 km/h sustained', v: 72, gust: 0.22, veer: 12 }] },
  storm: { label: 'Storm', aim: 'from', blurb: 'Squalls that arrive in bursts and swing round, downbursts that blast outwards from where they land, heavy rain, and lightning that splits what it hits.', levels: [
    { name: 'Thunderstorm', note: 'gusts to 120 km/h', v: 15, gust: 1.0, veer: 40, burst: 1.0, bolts: 7 },
    { name: 'Severe storm', note: 'gusts to 180 km/h', v: 22, gust: 1.0, veer: 55, burst: 1.2, bolts: 5 },
    { name: 'Derecho', note: 'gusts to 240 km/h', v: 30, gust: 1.0, veer: 45, burst: 1.3, bolts: 3.5 }] },
  tornado: { label: 'Tornado', aim: 'path', blurb: 'A vortex crosses the scene. The wind turns as it passes, the air rushes in and up, and the pressure in its core drops. The bigger it is, the wider its path and the longer it stays.', levels: [
    { name: 'EF1', note: '170 km/h · a narrow rope', v: 47, rc: 2.2, travel: 9 },
    { name: 'EF2', note: '210 km/h', v: 58, rc: 4, travel: 7.5 },
    { name: 'EF3', note: '265 km/h', v: 74, rc: 7, travel: 6 },
    { name: 'EF5', note: '430 km/h · a wedge', v: 120, rc: 12, travel: 4.5 }] },
  flood: { label: 'Flood', aim: 'from', blurb: 'Water rises outside a building faster than it gets in, and leans on the walls until they give or the glass goes. It lifts what floats and the current carries off what it can move.', levels: [
    { name: 'Rising water', note: '1.2 m deep · 0.6 m/s', depth: 1.2, u: 0.6, front: 0 },
    { name: 'River flood', note: '2.0 m deep · 2.5 m/s', depth: 2.0, u: 2.5, front: 0 },
    { name: 'Flash flood', note: '2.6 m deep · 5 m/s, arrives as a wall', depth: 2.6, u: 5, front: 1 },
    { name: 'Tsunami', note: '4 m deep · 9 m/s bore', depth: 4.0, u: 9, front: 1 },
    { name: 'Great tsunami', note: '10 m deep · 12 m/s bore', depth: 10, u: 12, front: 1 }] },
  cars: { label: 'Car crashes', aim: 'path', blurb: 'Vehicles at speed, at their real weights. What they hit takes their momentum: walls go into pieces, fixings tear out, and the lighter thing comes off worse.', levels: [
    { name: 'Fender bender', note: 'one hatchback · 50 km/h', n: 1, v: 14, mix: 'hatch', ring: 0 },
    { name: 'Rush hour', note: 'four cars · 80 km/h', n: 4, v: 22, mix: 'hatch,sedan,suv,sedan', ring: 0 },
    { name: 'Getaway', note: 'six cars, SUVs and pickups · 120 km/h', n: 6, v: 33, mix: 'sedan,suv,pickup,hatch,suv,van', ring: 0 },
    { name: 'Demolition derby', note: 'ten vehicles, a truck and a bus, from all sides · up to 130 km/h', n: 10, v: 36, mix: 'truck,sedan,bus,pickup,hatch,suv,van,sedan,pickup,suv', ring: 1 }] },
  landslide: { label: 'Landslide', aim: 'from', blurb: 'A debris flow: mud, stones and boulders, twice as dense as water, coming down as one surge with the boulders at its head. It hits like a wall, buries what it does not carry off, and then sets.', levels: [
    { name: 'Mudflow', note: '0.8 m deep · 3 m/s', depth: 0.8, u: 3, n: 4, size: 0.4 },
    { name: 'Debris flow', note: '1.5 m deep · 6 m/s · boulders', depth: 1.5, u: 6, n: 8, size: 0.8 },
    { name: 'Large debris flow', note: '3 m deep · 10 m/s · boulders', depth: 3, u: 10, n: 12, size: 1.3 },
    { name: 'Rock avalanche', note: '4 m deep · 15 m/s · boulders the size of cars', depth: 4, u: 15, n: 16, size: 2.2 }] },
  mystery2: { label: '???', reveal: 'Alien abduction', aim: 'none', blurb: 'Nobody knows what this one does either. The last person to press it has not been seen since.', levels: [
    { name: 'Hmm', note: '?', n: 1, r: 3.2, pull: 1, h: 16, speed: 3 },
    { name: 'Uh oh', note: '??', n: 3, r: 4, pull: 2, h: 18, speed: 3.5 },
    { name: 'Run', note: '???', n: 5, r: 5, pull: 3, h: 20, speed: 4 },
    { name: 'Too late', note: 'look up', n: 1, r: 15, pull: 5, h: 30, speed: 1.6 }] },
  mystery: { label: '???', reveal: 'Rubber duck rain', aim: 'none', blurb: 'No idea what this one does. Nobody has been brave enough to press it.', levels: [
    { name: 'A bit', note: '?', n: 14, big: 0 },
    { name: 'Quite a lot', note: '??', n: 45, big: 0 },
    { name: 'Far too much', note: '???', n: 110, big: 0 },
    { name: 'The big one', note: 'oh no', n: 24, big: 1 }] },
  fire: { label: 'Fire', aim: 'point', blurb: `Shown ${FIRE_RATE} times faster than life. Timber chars, steel and aluminium soften, glass cracks, and the fire spreads to what is near and above it.`, levels: [
    { name: 'One ignition', note: 'starts at one part', seeds: 1, front: 0 },
    { name: 'Several ignitions', note: 'starts in four places', seeds: 4, front: 0 },
    { name: 'Wildfire front', note: 'a wall of flame crosses the scene', seeds: 0, front: 1 }] },
};

export interface HazardOptions { kind: HazardKind; level: number; heading: number; at?: Vec3; floorY: number; seed?: number }
export interface HazardRun extends Hazard {
  kind: HazardKind; level: Level; time: number; done: boolean;
  ground: Vec3;                                  // where the ground has moved to
  air: ((p: Vec3) => Vec3) | null;               // the wind at a point, m/s
  rain: number;                                  // 0..1
  water: { dir: Vec3; floor: number; depth: number; front: number | null; ramp: number; rise: number; speed: number; mud?: boolean; level(x: number, z: number): number } | null;
  ufos?: { x: number; y: number; z: number; r: number; on: number }[];   // (the second mystery)
  vortex: { x: number; z: number; rc: number; vmax: number } | null;
  flames: { dir: Vec3; s: number } | null;       // a wildfire front: which way it travels and how far it has come
  clock: number;                                 // fire time, minutes
  readout(): [string, string][];
  stop(): void;
}

const isMember = (o: Part): o is Member => 'sec' in o;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
function qrot(q: { x: number; y: number; z: number; w: number }, v: Vec3): Vec3 {
  const { x, y, z, w } = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const fmt = (v: number, d = 1) => v.toFixed(d);

// ---- strength left at temperature (Eurocode 3 table 3.1 for steel, Eurocode 9 for aluminium, Eurocode 2 for concrete) ----
const curve = (pts: [number, number][]) => (T: number) => {
  if (T <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (T <= pts[i][0]) { const [t0, v0] = pts[i - 1], [t1, v1] = pts[i]; return v0 + (v1 - v0) * (T - t0) / (t1 - t0); }
  return pts[pts.length - 1][1];
};
export const STEEL_FY = curve([[400, 1], [500, 0.78], [600, 0.47], [700, 0.23], [800, 0.11], [900, 0.06], [1000, 0.04], [1200, 0]]);
export const STEEL_E = curve([[100, 1], [200, 0.9], [300, 0.8], [400, 0.7], [500, 0.6], [600, 0.31], [700, 0.13], [800, 0.09], [900, 0.0675], [1000, 0.045], [1200, 0]]);
const ALU_FY = curve([[100, 0.97], [150, 0.9], [200, 0.72], [250, 0.5], [300, 0.28], [350, 0.11], [500, 0.02], [550, 0]]);
const ALU_E = curve([[50, 1], [200, 0.86], [300, 0.72], [400, 0.4], [550, 0]]);
const CONC = curve([[100, 1], [200, 0.95], [300, 0.85], [400, 0.75], [500, 0.6], [600, 0.45], [700, 0.3], [800, 0.15], [1000, 0.04], [1200, 0]]);
const STONE = curve([[200, 1], [600, 0.7], [900, 0.4], [1200, 0.2]]);
const GYPSUM = curve([[100, 1], [200, 0.6], [400, 0.3], [700, 0.1], [900, 0]]);
const FRP = curve([[80, 1], [150, 0.7], [250, 0.3], [400, 0.1], [600, 0]]);
const SOFT = (at: number) => curve([[20, 1], [at, 0.5], [at * 1.6, 0.05]]);

// How a material behaves in fire. char: mm a minute once it is alight. melt: it is gone at this temperature.
interface Fire { ignites?: number; char?: number; melt?: number; ks?: (T: number) => number; ke?: (T: number) => number; tau?: number }
const wood = (char: number): Fire => ({ ignites: 300, char, tau: 1.5 });
const steel: Fire = { ks: STEEL_FY, ke: STEEL_E }, mineral: Fire = { ks: CONC, ke: CONC, tau: 18 };
const FIRE: Record<string, Fire> = {
  timber: wood(0.8), softply: wood(1.0), plywood: wood(1.0), osb: wood(0.9), mdf: wood(0.9), chipboard: wood(0.9), hardboard: wood(0.9), bamboo: wood(0.7),
  glulam: wood(0.65), lvl: wood(0.65), clt: wood(0.65), clt_render: wood(0.65), clt_brick: wood(0.65), clt_clad: wood(0.65), clt_tiles: wood(0.65), oak: wood(0.5), wpc: wood(0.8),
  steel, s355: steel, galv: steel, stainless: steel, rebar: steel, railsteel: steel, castiron: steel,
  aluminium: { ks: ALU_FY, ke: ALU_E, melt: 660 }, alu6063: { ks: ALU_FY, ke: ALU_E, melt: 660 }, lead: { ks: SOFT(150), melt: 327 },
  concrete: mineral, precast: mineral, clay: mineral, rc: mineral, brick: { ks: STONE, ke: STONE, tau: 18 }, sandstone: { ks: STONE, ke: STONE, tau: 18 }, granite: { ks: STONE, ke: STONE, tau: 18 },
  fibrecem: { ks: CONC, tau: 3 }, gypsum: { ks: GYPSUM, ke: GYPSUM, tau: 4, melt: 900 }, glass: { ks: curve([[120, 1], [180, 0.05]]), tau: 2 },
  pvc: { ks: SOFT(80), melt: 220, tau: 1 }, polycarb: { ks: SOFT(140), melt: 320, tau: 1 }, acrylic: { ks: SOFT(100), ignites: 300, char: 3, tau: 1 }, xps: { ks: SOFT(90), ignites: 350, char: 20, melt: 500, tau: 0.5 },
  gfrp: { ks: FRP, ke: FRP, tau: 2 }, cfrp: { ks: FRP, ke: FRP, tau: 2 },
};
// ISO 834: the temperature of the gases in a fire that has been going for t minutes
export const ISO834 = (t: number) => 20 + 345 * Math.log10(8 * Math.max(0, t) + 1);

export function createHazard(R: Rapier, sim: Sim, cat: { MATERIALS: Record<string, Material>; SOLIDS: Record<string, SolidSpec> }, opts: HazardOptions): HazardRun {
  const def = HAZARDS[opts.kind], L = def.levels[clamp(opts.level, 0, def.levels.length - 1)], num = (k: string) => L[k] as number;
  const rand = rng(opts.seed ?? 20260101), th = opts.heading * Math.PI / 180, dir: Vec3 = [Math.cos(th), 0, Math.sin(th)], side: Vec3 = [-dir[2], 0, dir[0]];
  const floor = opts.floorY, world = sim.world;
  const matKey = new Map<Material, string>(); for (const k of Object.keys(cat.MATERIALS)) matKey.set(cat.MATERIALS[k], k);
  const centre: Vec3 = opts.at ?? (() => { const c: Vec3 = [0, 0, 0]; for (const o of sim.objects) { const t = o.body.translation(); c[0] += t.x; c[2] += t.z; } const n = sim.objects.length || 1; return [c[0] / n, 0, c[2] / n] as Vec3; })();
  let frameNo = 0;

  // ---- a part as a box: where it is, which way it faces, what it displaces ----
  interface Box { c: Vec3; ax: [Vec3, Vec3, Vec3]; h: Vec3; lo: number; hi: number; v: Vec3; w: Vec3; t: Vec3 }
  function boxOf(o: Part): Box {
    const q = o.body.rotation(), t = o.body.translation(), off = qrot(q, o.off), ax: [Vec3, Vec3, Vec3] = [qrot(q, [1, 0, 0]), qrot(q, [0, 1, 0]), qrot(q, [0, 0, 1])];
    const ext = Math.abs(ax[0][1]) * o.half[0] + Math.abs(ax[1][1]) * o.half[1] + Math.abs(ax[2][1]) * o.half[2], lv = o.body.linvel(), av = o.body.angvel();
    return { c: [t.x + off[0], t.y + off[1], t.z + off[2]], ax, h: o.half, lo: t.y + off[1] - ext, hi: t.y + off[1] + ext, v: [lv.x, lv.y, lv.z], w: [av.x, av.y, av.z], t: [t.x, t.y, t.z] };
  }
  const solidVolume = (o: Part) => (isMember(o) ? o.sec.A * o.L : (cat.SOLIDS[o.kind] as SolidSpec).model ? o.mass / 2500 : (o as Block).shape === 'cyl' ? Math.PI * o.half[0] * o.half[0] * 2 * o.half[1] : 8 * o.half[0] * o.half[1] * o.half[2]);

  // ---- pressure of a moving fluid on a part ----
  // Five points along each of its six faces. A face turned into the flow is pushed (Cp +0.8) unless something stands within 8 m
  // upstream of it; a face turned away is pulled (Cp -0.5) unless it looks into a closed space; a face the flow runs along, with
  // open air on that side and a closed space behind it (a roof, a side wall), is pulled outwards (Cp -0.7).
  const FR = [-0.8, -0.4, 0, 0.4, 0.8];
  const seen = new Map<Part, { at: number; flag: Uint8Array; over?: number }>();
  const ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  function clear(o: Part, p: Vec3, d: Vec3, reach: number, sign = 1): number {       // distance to the first thing along d from p, or -1
    ray.origin.x = p[0]; ray.origin.y = p[1]; ray.origin.z = p[2]; ray.dir.x = sign * d[0]; ray.dir.y = sign * d[1]; ray.dir.z = sign * d[2];
    const hit = world.castRay(ray, reach, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, o.body);
    return hit ? hit.timeOfImpact : -1;
  }
  function push(o: Part, p: Vec3, f: Vec3) {
    const F = Math.hypot(f[0], f[1], f[2]); if (F < 0.05) return;
    o.ext.push({ p, f, F, other: -3 });
    o.body.addForceAtPoint({ x: f[0], y: f[1], z: f[2] }, { x: p[0], y: p[1], z: p[2] }, true);
  }
  interface Fluid { gain?: number; boost?(p: Vec3): number; rho: number; vel(p: Vec3): Vec3 | null; suction: number; drop?(p: Vec3): number; inside?(p: Vec3): number; head?(p: Vec3): number }
  function pressure(o: Part, b: Box, fl: Fluid) {
    let memo = seen.get(o); const fresh = !memo || frameNo - memo.at >= 8 + (o.id % 5);
    if (!memo) seen.set(o, (memo = { at: frameNo, flag: new Uint8Array(30) })); if (fresh) memo.at = frameNo;
    let lift = 0;
    const fixedOn = fresh && sim.links.some((l) => l.a === o || l.b === o);                // fixed to something: a covering, not a thing lying about
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, k = (i + 2) % 3, long = b.h[j] >= b.h[k] ? j : k, dA = 4 * b.h[j] * b.h[k] / 5;
      if (dA < 2e-4) continue;
      for (const sg of [-1, 1]) for (let m = 0; m < 5; m++) {
        const n: Vec3 = [sg * b.ax[i][0], sg * b.ax[i][1], sg * b.ax[i][2]], a = FR[m] * b.h[long], idx = (i * 2 + (sg > 0 ? 1 : 0)) * 5 + m;
        const p: Vec3 = [b.c[0] + n[0] * b.h[i] + b.ax[long][0] * a, b.c[1] + n[1] * b.h[i] + b.ax[long][1] * a, b.c[2] + n[2] * b.h[i] + b.ax[long][2] * a];
        const u = fl.vel(p); if (!u) continue;
        const r: Vec3 = [p[0] - b.t[0], p[1] - b.t[1], p[2] - b.t[2]];
        const rel: Vec3 = [u[0] - b.v[0] - (b.w[1] * r[2] - b.w[2] * r[1]), u[1] - b.v[1] - (b.w[2] * r[0] - b.w[0] * r[2]), u[2] - b.v[2] - (b.w[0] * r[1] - b.w[1] * r[0])];
        const U = Math.hypot(rel[0], rel[1], rel[2]); if (U < 0.3) continue;
        const d: Vec3 = [rel[0] / U, rel[1] / U, rel[2] / U], cos = dot(n, d), q = 0.5 * fl.rho * U * U * (fl.gain ?? 1) * (fl.boost ? fl.boost(p) : 1), start: Vec3 = [p[0] + n[0] * 0.03, p[1] + n[1] * 0.03, p[2] + n[2] * 0.03];
        if (fresh) {
          let f = 0;
          if (cos < -0.05 && clear(o, start, d, 8, -1) < 0) f |= 1;                                   // nothing upstream
          if (cos > 0.05 && clear(o, start, d, 6) < 0) f |= 2;                                        // open wake behind
          if (Math.abs(cos) < 0.85 && (fl.suction > 0 || fl.drop || fl.head)) {
            const back: Vec3 = [p[0] - n[0] * (2 * b.h[i] + 0.03), p[1] - n[1] * (2 * b.h[i] + 0.03), p[2] - n[2] * (2 * b.h[i] + 0.03)], behind = clear(o, back, n, 4.5, -1);
            const open = clear(o, start, n, 6) < 0;
            if (open && behind > 0.06) f |= 4;                                                         // open on this side, a closed space on the other
            else if (open && behind >= 0 && n[1] > 0.5) f |= fixedOn && p[1] > opts.floorY + 1.2 ? 16 : 8;   // lying on something, the flow passing over it: loose on the ground (8), or a roof's covering (16)
          }
          memo.flag[idx] = f;
        }
        const f = memo.flag[idx];
        let cp = 0;
        if (cos < -0.05 && f & 1) cp -= 0.8 * -cos;
        if (cos > 0.05 && f & 2) cp += 0.5 * cos;
        if (f & 4) { cp += fl.suction * (1 - Math.abs(cos)) * (1 - Math.abs(cos)); if (fl.drop) cp += fl.drop(p) / q; if (fl.inside) cp += fl.inside(p); }
        // flow over the top of something lying on the ground lifts it, as it lifts a roof, though less (the pressure under it leaks away)
        // (a sheet flies when half rho U2 CF passes its weight per square metre, CF about 0.3: Wills, Lee and Wyatt 2002)
        if (f & 8 && fl.suction > 0) { cp += 0.3 * (1 - Math.abs(cos)) * (1 - Math.abs(cos)); if (fl.drop) cp += 0.15 * fl.drop(p) / q; }
        // Tiles, slates and panels fixed down over a roof are cladding: the suction on them is the local peak, not the roof's average
        // (ASCE 7 components and cladding, a roof pitched over 27 degrees: GCp about -1.0 to -1.2). Of a tornado's pressure drop they take
        // 0.7, the rest leaking through the laps. Once they have gone the deck under them is bare and takes the wind itself.
        if (f & 16) cp += 1.1 * (1 - Math.abs(cos)) * (1 - Math.abs(cos)) + 0.7 * (fl.drop ? fl.drop(p) / q : 0) + (fl.inside ? fl.inside(p) : 0);
        let P = cp * q;
        if (f & 4 && fl.head) P -= fl.head(p);                                                          // deeper water outside than in
        if (P) push(o, p, [n[0] * P * dA, n[1] * P * dA, n[2] * P * dA]);
        if (f & 16 && P > 0) lift += P * dA;
      }
    }
    // A covering comes off when the lift on it beats its own weight and the nails holding it down to what is under it, and keeps
    // beating them for a quarter of a second (a gust that is over sooner only rattles it).
    if (lift > 0) {
      let cap = 0; for (const l of sim.links) if (l.a === o || l.b === o) { const other = l.a === o ? l.b : l.a; if (other && other.mat !== o.mat) cap += l.Tcap; }
      memo.over = lift > 0.85 * o.mass * G + cap ? (memo.over ?? 0) + 1 : 0;
      if (memo.over > 14) { memo.over = 0; sim.detach(o); }
    }
  }

  const run: HazardRun = {
    kind: opts.kind, level: L, time: 0, done: false, ground: [0, 0, 0], air: null, rain: 0, water: null, vortex: null, flames: null, clock: 0,
    step() { /* set below */ }, frame() { /* set below */ }, readout: () => [],
    stop() {
      for (const o of sim.objects) { o.ext.length = 0; o.body.resetForces(true); o.body.resetTorques(true); }
      sim.moveGround([0, 0, 0]); run.ground = [0, 0, 0]; run.done = true;
    },
  };
  const begin = () => { frameNo++; for (const o of sim.objects) { o.ext.length = 0; o.body.resetForces(false); o.body.resetTorques(false); } };
  const loose = (o: Part) => !o.held && !o.ghost;
  // Fasteners worked back and forth come loose: screws and nails in timber lose their grip under reversed loading, and bolts back
  // off. Each fixing loses capacity at a rate set by the square of how hard the changing part of its load works it.
  const slow = new WeakMap<object, { f: Vec3; m: Vec3; age: number }>();
  function fatigue(rate: number, dt: number) {
    rate *= (globalThis as { __Q?: number }).__Q ?? 1;
    const k0 = 1 - Math.exp(-dt / 2);
    for (const l of sim.links) {
      // the changing part of its load: what it carries now against its average over the last couple of seconds
      let a = slow.get(l); if (!a) slow.set(l, (a = { f: [l.F[0], l.F[1], l.F[2]], m: [l.M[0], l.M[1], l.M[2]], age: 0 }));
      a.age += dt; const kk = a.age < 2.5 ? 1 - Math.exp(-dt / 0.25) : k0;            // a fixing just made is still taking up its load: that is not a reversal
      for (let i = 0; i < 3; i++) { a.f[i] += (l.F[i] - a.f[i]) * kk; a.m[i] += (l.M[i] - a.m[i]) * kk; }
      if (a.age < 2.5 || l.fixing.one === 'tile nail') continue;        // (a tile hangs on its nibs: sway does not work its nail, only lift pulls it)
      const u = Math.hypot(l.F[0] - a.f[0], l.F[1] - a.f[1], l.F[2] - a.f[2]) / l.Vcap + Math.hypot(l.M[0] - a.m[0], l.M[1] - a.m[1], l.M[2] - a.m[2]) / l.Mcap;
      const k = Math.exp(-rate * Math.min(u * u, 0.04) * dt);
      // worked right out, it holds next to nothing, and whatever load is on it then pulls it out
      l.Tcap = Math.max(1, l.Tcap * k); l.Vcap = Math.max(1, l.Vcap * k); l.Mcap = Math.max(0.1, l.Mcap * k);
    }
  }

  // ================= earthquake =================
  if (opts.kind === 'earthquake') {
    const pga = num('pga') * G, fg = num('fg'), dur = num('dur'), N = 28;
    const env = (t: number) => (t < 0 || t > dur ? 0 : smooth(t / (0.18 * dur)) * (t < 0.55 * dur ? 1 : Math.exp(-3.2 * (t - 0.55 * dur) / (0.45 * dur))) * smooth((dur - t) / 1.5));
    // each axis: a sum of sines whose acceleration spectrum peaks at the ground's own frequency (Kanai-Tajimi), with no drift
    const axis = (scale: number, shift: number) => {
      const c: { w: number; a: number; ph: number }[] = [];
      for (let i = 0; i < N; i++) {
        const f = 0.35 * Math.pow(12 / 0.35, (i + rand() * 0.8) / N), x = f / (fg * shift), z = 0.6;
        const acc = Math.sqrt((1 + 4 * z * z * x * x) / ((1 - x * x) * (1 - x * x) + 4 * z * z * x * x)) * (f * f / (f * f + 0.25));
        c.push({ w: 2 * Math.PI * f, a: acc / (4 * Math.PI * Math.PI * f * f), ph: rand() * 2 * Math.PI });
      }
      let peak = 0;
      for (let t = 0; t < dur; t += 1 / 240) { let a = 0; for (const s of c) a -= s.a * s.w * s.w * Math.sin(s.w * t + s.ph); peak = Math.max(peak, Math.abs(a * env(t))); }
      for (const s of c) s.a *= scale * pga / peak;
      return (t: number) => { let d = 0; for (const s of c) d += s.a * Math.sin(s.w * t + s.ph); return d * env(t); };
    };
    // The P wave arrives first and is mostly up and down; the S waves, which do the damage, come a few seconds behind it and shake
    // sideways. Peak vertical acceleration is taken as two thirds of the horizontal (Newmark and Hall). Right on the fault the
    // ground also lurches once, out and back, at around a metre a second: the long pulse that brings down what the shaking loosened.
    const lag = 0.07 * dur, hx = axis(1, 1), hz = axis(0.85, 1.1), dy = axis(0.67, 1.6);
    const Tp = 2.0, t0 = lag + 0.3 * dur, lurch = pga >= 1.5 * G ? 0.5 : pga >= 0.95 * G ? 0.25 : 0;
    const pulse = (t: number) => { const k = (t - t0) / Tp; return k <= 0 || k >= 1 ? 0 : lurch * Math.sin(Math.PI * k) * Math.sin(Math.PI * k); };
    const dx = (t: number) => hx(t - lag) + pulse(t), dz = (t: number) => hz(t - lag) + 0.35 * pulse(t);
    let t = 0, acc = 0, peak = 0, slide = 0; const v0: Vec3 = [0, 0, 0];
    run.step = (dt) => {
      t += dt; const g: Vec3 = [dx(t), dy(t), dz(t)], v: Vec3 = [(g[0] - run.ground[0]) / dt, (g[1] - run.ground[1]) / dt, (g[2] - run.ground[2]) / dt];
      ag[0] += ((v[0] - v0[0]) / dt - ag[0]) * 0.5; ag[2] += ((v[2] - v0[2]) / dt - ag[2]) * 0.5;
      acc = Math.max(Math.abs(v[0] - v0[0]), Math.abs(v[2] - v0[2])) / dt / G; if (t > 2 * dt) peak = Math.max(peak, acc);
      v0[0] = v[0]; v0[1] = v[1]; v0[2] = v[2]; slide = Math.max(slide, Math.hypot(g[0], g[2]));
      run.ground = g; sim.moveGround(g);
      if (t > dur + lag + 0.5) run.done = true;
    };
    // A building is not rigid: it sways, and the shaking is stronger up it than at its foot. Design codes take the
    // acceleration at height z in a structure h tall as (1 + 2 z/h) times the ground's (ASCE 7); the extra goes on as a force.
    const ag: Vec3 = [0, 0, 0];
    run.frame = (dt) => {
      run.time += dt; begin(); fatigue(1300, dt);
      // only what is built into a structure sways with it: something loose, or a piece already falling, just rides the ground
      const built = new Set<Part>(); let top = floor + 2.4;
      for (const l of sim.links) { built.add(l.a); if (l.b) built.add(l.b); }
      built.forEach((o) => { top = Math.max(top, o.body.translation().y); });
      built.forEach((o) => {
        if (!loose(o)) return;
        const t = o.body.translation(), amp = 3.2 * clamp((t.y - floor - 0.3) / (top - floor - 0.3), 0, 1); if (amp < 0.05) return;
        push(o, [t.x, t.y, t.z], [o.mass * ag[0] * amp, 0, o.mass * ag[2] * amp]);
      });
    };
    run.readout = () => [['Time', `${fmt(Math.min(t, dur))} of ${fmt(dur, 0)} s`], ['Ground acceleration', `${fmt(acc, 2)} g`], ['Peak so far', `${fmt(peak, 2)} g`], ['At roof height', `${fmt(peak * 3, 1)} g`], ['Largest ground movement', `${fmt(slide * 1000, 0)} mm`]];
  }

  // ================= wind, storm, tornado =================
  if (opts.kind === 'wind' || opts.kind === 'storm' || opts.kind === 'tornado') {
    const V = num('v');
    let speed = 0, gustNow = 0, peak = 0, bearing = th, nextBurst = 6, nextBolt = 3, struck = 0;
    let mb: { x: number; z: number; t0: number; v: number } | null = null;
    const ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28, rand() * 6.28, rand() * 6.28];
    // tornado: where its centre is
    const rc = opts.kind === 'tornado' ? num('rc') : 0, travel = opts.kind === 'tornado' ? num('travel') : 0, startBack = 42;
    let tx = centre[0] - dir[0] * startBack, tz = centre[2] - dir[2] * startBack;
    const profile = (y: number) => Math.pow(clamp((y - floor) / 10, 0.1, 3), 0.11);            // slower near the ground (open-country power law)
    const windAt = (p: Vec3): Vec3 => {
      if (opts.kind !== 'tornado') {
        const s = speed * profile(p[1]), w: Vec3 = [Math.cos(bearing) * s, 0, Math.sin(bearing) * s];
        if (mb) {                                          // a downburst: air dropping out of the cloud and spreading outwards along the ground
          const rx = p[0] - mb.x, rz = p[2] - mb.z, r = Math.hypot(rx, rz) || 1e-3, R0 = 5, e = Math.sin(Math.PI * clamp((run.time - mb.t0) / 4.5, 0, 1)), out = mb.v * e * (r / R0) * Math.exp(1 - r / R0);
          w[0] += rx / r * out; w[2] += rz / r * out; w[1] -= 0.6 * mb.v * e * Math.exp(-(r / R0) * (r / R0)) * clamp((p[1] - floor) / 2, 0, 1);
        }
        return w;
      }
      const rx = p[0] - tx, rz = p[2] - tz, r = Math.hypot(rx, rz) || 1e-3, ramp = smooth(run.time / 2);
      const vt = ramp * V * (r < rc ? r / rc : Math.pow(rc / r, 0.6)), vr = -0.45 * vt * Math.min(1, r / rc), k = Math.pow(clamp((p[1] - floor) / 3, 0.05, 1), 0.06);
      const up = ramp * (0.5 * V * Math.exp(-(r / (1.2 * rc)) * (r / (1.2 * rc))) + 0.12 * vt) * clamp((p[1] - floor) / 1.5, 0.3, 1);
      return [(-rz / r * vt + rx / r * vr) * k + dir[0] * travel, up, (rx / r * vt + rz / r * vr) * k + dir[2] * travel];
    };
    // the pressure in a vortex falls towards its centre (cyclostrophic balance of a Rankine vortex); half of it is felt across a building's skin
    const drop = (p: Vec3) => { const r = Math.hypot(p[0] - tx, p[2] - tz), ramp = smooth(run.time / 2); return 0.5 * ramp * AIR * V * V * (r < rc ? 1 - r * r / (2 * rc * rc) : rc * rc / (2 * r * r)); };
    // Once a window or door has gone the wind gets in, and the inside of the building is pressurised: everything that encloses
    // it is pushed outwards as well as pulled (internal pressure coefficient +0.55 with a dominant opening).
    let holes: Vec3[] = [];
    const inside = (p: Vec3) => { for (const h of holes) if (Math.hypot(p[0] - h[0], p[1] - h[1], p[2] - h[2]) < 9) return 0.55; return 0; };
    const air: Fluid = { rho: AIR, vel: windAt, suction: 0.7, drop: opts.kind === 'tornado' ? drop : undefined, inside };
    run.air = windAt;
    run.rain = opts.kind === 'storm' ? 1 : opts.kind === 'tornado' ? 0.35 : opts.level >= 1 ? 0.5 : 0;
    run.step = () => undefined;
    run.frame = (dt) => {
      run.time += dt; begin();
      const t = run.time, turb = (Math.sin(0.9 * t + ph[0]) + 0.7 * Math.sin(2.3 * t + ph[1]) + 0.5 * Math.sin(5.1 * t + ph[2])) / 2.2;
      if (opts.kind === 'tornado') {
        tx += dir[0] * travel * dt; tz += dir[2] * travel * dt; run.vortex = { x: tx, z: tz, rc, vmax: V * smooth(t / 2) };
        const gone = (tx - centre[0]) * dir[0] + (tz - centre[2]) * dir[2]; if (gone > 55) run.done = true;
        const here = windAt([centre[0], floor + 3, centre[2]]); speed = Math.hypot(here[0], here[1], here[2]);
      } else if (opts.kind === 'storm') {
        // squalls: a burst every eight to twelve seconds, on top of a lighter wind, the direction swinging through tens of degrees
        const cyc = (t + ph[3]) % 7, burst = cyc < 3 ? Math.sin(Math.PI * cyc / 3) : 0;
        gustNow = 1 + num('gust') * (0.9 * burst + 0.35 * turb); speed = V * smooth(t / 3) * Math.max(0.35, gustNow);
        bearing = th + num('veer') * Math.PI / 180 * Math.sin(0.21 * t + ph[4]);
        if (mb && t - mb.t0 > 4.5) mb = null;
        if ((nextBurst -= dt) < 0) { nextBurst = 8 + rand() * 5; mb = { x: centre[0] + (rand() - 0.5) * 16, z: centre[2] + (rand() - 0.5) * 12, t0: t, v: V * 1.7 * num('burst') }; }
        if ((nextBolt -= dt) < 0) {
          // lightning goes to the highest thing near where it comes down. Timber it hits is split (the sap flashes to steam);
          // glass goes; everything close is thrown outwards.
          nextBolt = num('bolts') * (0.5 + rand());
          const x = centre[0] + (rand() - 0.5) * 26, z = centre[2] + (rand() - 0.5) * 20; let top: Part | null = null, hi = -1e9;
          for (const o of sim.objects) { if (!loose(o)) continue; const tr = o.body.translation(), b = boxOf(o); if (Math.hypot(tr.x - x, tr.z - z) < 4.5 && b.hi > hi) { hi = b.hi; top = o; } }
          const at: Vec3 = top ? [top.body.translation().x, hi, top.body.translation().z] : [x, floor, z];
          sim.events.push({ type: 'strike', point: at, label: top ? top.label : 'the ground' }); struck++;
          if (top) {
            if (isMember(top)) { top.k.s = Math.min(top.k.s, 0.1); top.k.e = Math.min(top.k.e, 0.3); } else if ((top as Block).breaks) sim.shatter(top as Block, 'heat');
            for (const o of sim.objects) { if (!loose(o)) continue; const tr = o.body.translation(), dx = tr.x - at[0], dy = tr.y - at[1] + 0.4, dz = tr.z - at[2], d = Math.hypot(dx, dy, dz); if (d < 3) { const J = Math.min(o.mass * 5, 1400 / (1 + d * d)) / (d || 1); o.body.applyImpulse({ x: dx * J, y: Math.abs(dy) * J, z: dz * J }, true); } }
          }
        }
      } else {
        gustNow = 1 + num('gust') * turb * 1.6; speed = V * smooth(t / 4) * gustNow; bearing = th + num('veer') * Math.PI / 180 * Math.sin(0.33 * t + ph[4]);
      }
      peak = Math.max(peak, speed);
      if (opts.kind === 'tornado' || t > 5.5) fatigue(opts.kind === 'wind' ? 140 : opts.kind === 'storm' ? 40 : 60, dt);      // not while the wind is still getting up: that is not buffeting
      holes = sim.objects.filter((o) => !isMember(o) && (o as Block).broken).map((o) => { const t = o.body.translation(); return [t.x, t.y, t.z] as Vec3; });
      for (const o of sim.objects) if (loose(o)) pressure(o, boxOf(o), air);
    };
    const kmh = (v: number) => `${fmt(v * 3.6, 0)} km/h`;
    run.readout = () => (opts.kind === 'tornado'
      ? [['Wind at the centre of the scene', kmh(speed)], ['Peak so far', kmh(peak)], ['Wind in the core wall', kmh(V)], ['Pressure drop in the core', `${fmt(AIR * V * V / 1000, 1)} kPa`], ['Distance to the vortex', `${fmt(Math.hypot(tx - centre[0], tz - centre[2]), 0)} m`]]
      : [['Wind speed at 10 m', kmh(speed)], ['Peak gust so far', kmh(peak)], ...(opts.kind === 'storm' ? [['Lightning strikes', `${struck}`], ['Downburst', mb ? 'now' : `in ${fmt(Math.max(0, nextBurst), 0)} s`]] as [string, string][] : []), ['Pressure on a wall facing it', `${fmt(0.5 * AIR * speed * speed * 0.8 / 1000, 2)} kPa`], ['Lift on a flat roof', `${fmt(0.5 * AIR * speed * speed * 0.7 / 1000, 2)} kPa`]]);
  }

  // ================= flood =================
  if (opts.kind === 'flood' || opts.kind === 'landslide') {
    // A debris flow is the same thing with different numbers: bulk density about 2000 kg/m3, and a dynamic pressure on what it
    // hits of alpha rho v2 with alpha about 1.5 (Hungr 1984; Hong Kong GEO TGN 52), against 0.65 rho v2 for clean water here.
    const mud = opts.kind === 'landslide', RHO = mud ? 2000 : num('front') > 0 ? 1100 : WATER;      // a flood surge carries silt: 1100 kg/m3 (ASCE 7 ch. 6)
    const D = num('depth'), U = num('u'), bore = mud || num('front') > 0, rampLen = bore ? Math.max(4, 1.6 * D) : 0, riseT = bore ? 6 : 22;
    const reach = (p: Vec3 | number[]) => (p[0] - centre[0]) * dir[0] + (p[2] - centre[2]) * dir[2];
    let front = -38, rise = 0, afloat = 0, inside = 0, holes = 0, lean = 0;
    // behind the front of a bore the water is deepest and fastest, then settles; a second, smaller surge follows the first
    const face = (x: number) => 0.12 * smooth(x / 0.25) + 0.88 * smooth((x - 0.1) / 0.9);      // a thin tongue runs ahead of the steep face
    // (a debris flow is deepest at its bouldery head and thins out behind it)
    const surge = (b: number) => (b <= 0 ? 0 : face(clamp(b / rampLen, 0, 1)) * (mud ? 0.4 + 0.6 * Math.exp(-b / 14) : 1 + 0.28 * Math.exp(-b / 7) - 0.12 * Math.exp(-(b - 26) * (b - 26) / 90)));
    let go = 1;                                              // a debris flow slows as it spreads and drains, and sets where it stops
    const depthAt = (x: number, z: number) => D * rise * (bore ? surge(front - reach([x, 0, z])) : 1);
    const level = (x: number, z: number) => floor + depthAt(x, z);
    run.water = { dir, floor, depth: D, front: bore ? front : null, ramp: rampLen, rise: 0, speed: U, mud, level };
    const water: Fluid = {
      rho: RHO, gain: mud ? 2.3 : 1, suction: 0,
      // the leading edge of a bore hits half as hard again as the steady flow behind it (ASCE 7 6.10.2: impulsive force 1.5 times drag)
      boost: bore && !mud ? (p) => (front - reach(p) < 1.5 * rampLen ? 1.5 : 1) : undefined,
      vel: (p) => {
        const d = depthAt(p[0], p[2]); if (p[1] > floor + d) return null;
        // fastest just behind the front of a bore; over the whole depth otherwise, slower near the bed (1/7 power law)
        const s = Math.max(0.31, U * (bore ? 0.65 + 0.75 * Math.exp(-Math.max(0, front - reach(p)) / 8) : smooth(run.time / 6)) * Math.pow(clamp((p[1] - floor) / Math.max(d, 0.05), 0.1, 1), 1 / 7) * Math.min(1, d / (0.3 * D)));
        if (mud) { const sm = U * go * (0.55 + 0.45 * Math.exp(-Math.max(0, front - reach(p)) / 10)) * Math.pow(clamp((p[1] - floor) / Math.max(d, 0.05), 0.1, 1), 1 / 4); return sm < 0.05 ? null : [dir[0] * sm, 0, dir[2] * sm]; }
        return [dir[0] * s, 0, dir[2] * s];
      },
      // Water gets into a building slower than it rises outside, so the walls and the glass carry the difference in depth:
      // rho g times the difference, more the lower down. Once glass has gone or a wall has come away it floods through and evens out.
      head: (p) => RHO * G * (Math.max(0, level(p[0], p[2]) - p[1]) - Math.max(0, floor + inside - p[1])),
    };
    run.step = () => undefined;
    run.frame = (dt) => {
      run.time += dt; begin();
      if (mud) { ease = Math.max(0, ease - (front > 30 ? dt / 6 : 0)); go = smooth(ease); if (go < 0.03) { go = 0; if ((still += dt) > 3) run.done = true; } run.water!.speed = U * go; }
      if (bore) { front += U * 1.05 * go * dt; rise = 1; } else rise = smooth(run.time / riseT);
      run.water!.front = bore ? front : null; run.water!.rise = rise; afloat = 0;
      const out = depthAt(centre[0], centre[2]);
      holes = sim.objects.filter((o) => !isMember(o) && (o as Block).broken).length;
      inside += (out - inside) * (1 - Math.exp(-dt / (holes ? 0.8 : bore ? 14 : 9))); lean = Math.max(0, out - inside);
      for (const o of sim.objects) {
        if (!loose(o)) continue;
        const b = boxOf(o), h = level(b.c[0], b.c[2]); if (h <= b.lo) continue;
        // Archimedes: it is pushed up by the weight of the water it displaces, at the middle of the part of it that is under
        const part = clamp((h - b.lo) / Math.max(b.hi - b.lo, 1e-4), 0, 1), lift = RHO * G * solidVolume(o) * part;
        push(o, [b.c[0], b.lo + (Math.min(h, b.hi) - b.lo) / 2, b.c[2]], [0, lift, 0]);
        if (mud ? part > 0.5 && !rocks.includes(o as Block) : lift > o.mass * G * 0.98 && part < 0.999) afloat++;
        if (!mud || go > 0) pressure(o, b, water);
        // A body bobbing at the surface makes waves, and they carry its energy away: heave damping, set against the stiffness of
        // its own waterplane (rho g A) so that it settles in a bob or two, as floating things do.
        const plane = 8 * b.h[0] * b.h[1] * b.h[2] / Math.max(b.hi - b.lo, 1e-3);
        push(o, b.c, [0, -1.4 * Math.sqrt(RHO * G * plane * o.mass) * b.v[1] * (part < 1 ? 1 : 0.3), 0]);
        // and the water it sits in carries it along (drag on its wetted side, whatever is upstream of it)
        const u = water.vel([b.c[0], Math.min(b.c[1], h - 0.01), b.c[2]]);
        if (u) { const rx = u[0] - b.v[0], rz = u[2] - b.v[2], sp = Math.hypot(rx, rz), side = part * 2 * Math.sqrt(b.h[0] * b.h[0] + b.h[2] * b.h[2]) * (b.hi - b.lo), cd = 0.5 * RHO * 0.35 * side; push(o, b.c, [cd * sp * rx, 0, cd * sp * rz]); }
        // mud is thick: what is in it is held by it, and once it has stopped nothing in it moves again
        if (mud) { const hold = o.mass * part * (go > 0 ? 1.5 : 9); push(o, b.c, [-hold * (b.v[0] - (u ? u[0] : 0)), -hold * Math.max(0, b.v[1]) * 0.5, -hold * (b.v[2] - (u ? u[2] : 0))]); }
      }
    };
    let still = 0, biggest = 0, ease = 1; const rocks: Block[] = [];
    if (mud) {
      // the boulders ride at the head of the surge, where the flow sorts them to
      const n = num('n'), size = num('size');
      for (let i = 0; i < n; i++) {
        const d = size * (0.55 + 0.75 * rand()), back = -38 - 1 - rand() * 7, across = (i + 0.5 - n / 2) / n * 22 + (rand() - 0.5) * 2;
        const o = sim.addBlock([centre[0] + dir[0] * back + side[0] * across, floor + d / 2 + 0.05 + rand() * 0.5, centre[2] + dir[2] * back + side[2] * across], undefined, 'boulder' as never, [d, d, d]) as Block;
        o.body.setLinvel({ x: dir[0] * U, y: 0, z: dir[2] * U }, true); o.body.setAngvel({ x: side[0] * U / d, y: 0, z: side[2] * U / d }, true);
        rocks.push(o); biggest = Math.max(biggest, o.mass);
      }
      run.readout = () => [['Depth at the head', `${fmt(D, 1)} m`], ['Speed', `${fmt(U * go, 1)} m/s`], ['Density', '2000 kg/m³'], ['Push on what it hits', `${fmt(1.5 * RHO * U * U * go * go / 1000, 0)} kPa`],
        ['Boulders', `${rocks.length}`], ['Biggest boulder', biggest >= 1000 ? `${fmt(biggest / 1000, 1)} t` : `${fmt(biggest, 0)} kg`], ['Parts buried or carried', `${afloat}`]];
    } else
    run.readout = () => [['Depth outside', `${fmt(depthAt(centre[0], centre[2]), 2)} m`], ['Depth inside buildings', `${fmt(inside, 2)} m`], ['Current', `${fmt(U * (bore ? 1 : smooth(run.time / 6)), 1)} m/s`],
      ['Water leaning on a wall, at its foot', `${fmt(WATER * G * lean / 1000, 1)} kPa`], ['Push of the current on what faces it', `${fmt(0.5 * WATER * U * U * 1.3 / 1000, 1)} kPa`], ['Parts afloat', `${afloat}`]];
  }

  // ================= car crashes =================
  if (opts.kind === 'cars') {
    const N = num('n'), V = num('v'), mix = (L.mix as string).split(','), ring = num('ring') > 0;
    interface Car { o: Block; d: Vec3; v: number; hit: boolean; hitV: number; wait: number }
    const cars: Car[] = [];
    let momentum = 0, energy = 0, crashes = 0, worstG = 0, t = 0, quiet = 0;
    for (let i = 0; i < N; i++) {
      const kind = `car_${mix[i % mix.length]}`, K = cat.SOLIDS[kind] as SolidSpec, a = th + (ring ? (i / N) * 2 * Math.PI + (rand() - 0.5) * 0.3 : (rand() - 0.5) * 0.12);
      const d: Vec3 = [Math.cos(a), 0, Math.sin(a)], sd: Vec3 = [-d[2], 0, d[0]], lane = ring ? (rand() - 0.5) * 3 : ((i % 4) - (Math.min(N, 4) - 1) / 2) * 2.6 + (rand() - 0.5) * 0.8, back = 30 + (ring ? rand() * 14 : Math.floor(i / 4) * 13 + rand() * 4);
      const v = V * (0.82 + 0.3 * rand()) * (K.style === 'truck' || K.style === 'bus' ? 0.72 : 1);
      const pos: Vec3 = [centre[0] - d[0] * back + sd[0] * lane, floor + K.dims[1] / 2 + 0.02, centre[2] - d[2] * back + sd[2] * lane];
      const o = sim.addBlock(pos, { x: 0, y: Math.sin(-a / 2), z: 0, w: Math.cos(-a / 2) }, kind as never) as Block;
      o.body.setLinvel({ x: d[0] * v, y: 0, z: d[2] * v }, true);
      cars.push({ o, d, v, hit: false, hitV: 0, wait: 0 }); momentum += o.mass * v; energy += 0.5 * o.mass * v * v;
    }
    // Each is driven at its speed until it first hits something; from then on it is a free body with its brakes on, and
    // whatever it struck has its momentum.
    run.step = () => {
      for (const c of cars) {
        if (!sim.objects.includes(c.o)) continue;
        const v = c.o.body.linvel(), along = v.x * c.d[0] + v.z * c.d[2], sp = Math.hypot(v.x, v.z);
        if (!c.hit && along < c.v - 1.2 && t > 0.3) { c.hit = true; c.hitV = c.v; crashes++; c.o.body.setLinearDamping(0.7); c.o.body.setAngularDamping(1.2); }
        // its suspension: it rides up a kerb, a deck or the edge of the platform (anything up to knee height) instead of stopping
        // against it. This only ever lifts it; it adds nothing to its speed.
        let lift = v.y;
        if (sp > 1.5) {
          const tr = c.o.body.translation(), hh = c.o.half[1], ahead = c.o.half[0] + Math.min(1.6, sp * 0.08 + 0.3), ux = c.hit ? v.x / sp : c.d[0], uz = c.hit ? v.z / sp : c.d[2];
          ray.origin.x = tr.x + ux * ahead; ray.origin.y = tr.y - hh + 0.5; ray.origin.z = tr.z + uz * ahead; ray.dir.x = 0; ray.dir.y = -1; ray.dir.z = 0;
          const under = world.castRay(ray, 3, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, c.o.body);
          if (under && under.timeOfImpact > 0.02) { const want = ray.origin.y - under.timeOfImpact + hh + 0.03; if (want > tr.y - 0.02) lift = Math.max(v.y, (want - tr.y) * 14); }
        }
        if (c.hit) { if (lift !== v.y) c.o.body.setLinvel({ x: v.x, y: lift, z: v.z }, true); continue; }
        c.o.body.setLinvel({ x: c.d[0] * c.v, y: lift, z: c.d[2] * c.v }, true); const w = c.o.body.angvel(); c.o.body.setAngvel({ x: w.x * 0.8, y: 0, z: w.z * 0.8 }, true);
      }
    };
    run.frame = (dt) => {
      run.time += dt; t += dt; let moving = 0, fastest = 0;
      for (const c of cars) {
        if (!sim.objects.includes(c.o)) continue;
        const v = c.o.body.linvel(), sp = Math.hypot(v.x, v.y, v.z); fastest = Math.max(fastest, sp); if (sp > 0.6) moving++;
        if (c.hit) worstG = Math.max(worstG, Math.hypot(v.x - c.o.pv[0], v.y - c.o.pv[1], v.z - c.o.pv[2]) / dt / G);
        else if (Math.hypot(c.o.body.translation().x - centre[0], c.o.body.translation().z - centre[2]) > 75) { c.hit = true; c.o.body.setLinearDamping(0.9); }     // missed everything
      }
      quiet = moving ? 0 : quiet + dt; if (quiet > 2.5 || t > 40) run.done = true;
      last = fastest;
    };
    let last = 0;
    run.readout = () => [['Vehicles', `${N}, ${fmt(cars.reduce((m, c) => m + c.o.mass, 0) / 1000, 1)} t in all`], ['Fastest now', `${fmt(last * 3.6, 0)} km/h`], ['Momentum they arrived with', `${fmt(momentum / 1000, 0)} kN s`],
      ['Energy they arrived with', `${fmt(energy / 1e6, 2)} MJ`], ['Crashed', `${crashes} of ${N}`], ['Hardest stop', `${fmt(worstG, 0)} g`]];
  }

  // ================= ??? =================
  if (opts.kind === 'mystery') {
    const N = num('n'), big = num('big') > 0, drops: { at: number; s: number }[] = [];
    for (let i = 0; i < N; i++) drops.push({ at: 0.4 + (i / N) * (big ? 5 : 9) + rand() * 0.3, s: rand() < 0.15 ? 2.2 + rand() * 1.6 : 0.8 + rand() * 1.1 });
    if (big) drops.push({ at: 7.5, s: 12 });
    let dropped = 0, heaviest = 0, t = 0, quiet = 0; const ducks: Block[] = [];
    run.step = () => undefined;
    run.frame = (dt) => {
      run.time += dt; t += dt;
      while (drops.length && drops[0].at <= t) {
        const d = drops.shift()!, giant = d.s > 8, a = rand() * 6.283, r = giant ? 0 : rand() * 9, yaw = rand() * 6.283;
        const o = sim.addBlock([centre[0] + Math.cos(a) * r, floor + (giant ? 34 : 16 + rand() * 10), centre[2] + Math.sin(a) * r], { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, 'duck' as never, [d.s, d.s, d.s]) as Block;
        o.body.setLinvel({ x: (rand() - 0.5) * 2, y: giant ? -4 : -6 - rand() * 6, z: (rand() - 0.5) * 2 }, true); o.body.setAngvel({ x: (rand() - 0.5) * 3, y: (rand() - 0.5) * 3, z: (rand() - 0.5) * 3 }, true);
        ducks.push(o); dropped++; heaviest = Math.max(heaviest, o.mass);
      }
      let moving = 0; for (const o of ducks) if (sim.objects.includes(o)) { const v = o.body.linvel(); if (Math.hypot(v.x, v.y, v.z) > 0.5) moving++; }
      quiet = drops.length || moving ? 0 : quiet + dt; if (quiet > 2.5 || t > 45) run.done = true;
    };
    run.readout = () => [['Ducks', `${dropped}`], ['Still to come', `${drops.length}`], ['Heaviest duck', heaviest >= 1000 ? `${fmt(heaviest / 1000, 1)} t` : `${fmt(heaviest, 0)} kg`], ['Quacks', 'many']];
  }

  // ================= (the second mystery) =================
  if (opts.kind === 'mystery2') {
    const N = num('n'), Rb = num('r'), pull = num('pull'), H = num('h'), V = num('speed');
    interface Ufo { a: number; off: number; s: number; wait: number; hover: number; bob: number }
    const fleet: Ufo[] = [];
    for (let i = 0; i < N; i++) fleet.push({ a: N === 1 ? th : rand() * 6.283, off: N === 1 ? 0 : (rand() - 0.5) * 9, s: -46, wait: i * 2.2, hover: N === 1 ? 7 : 3.5, bob: rand() * 6.28 });
    let taken = 0, heaviest = 0, t = 0; const seen2 = new Set<Part>();
    run.ufos = [];
    run.step = () => undefined;
    run.frame = (dt) => {
      run.time += dt; t += dt; begin();
      const list: { x: number; y: number; z: number; r: number; on: number }[] = [];
      for (const u of fleet) {
        if (t < u.wait) continue;
        // in fast, slow right down over the middle to have a good look, then away
        const near = Math.abs(u.s) < 5; if (near && u.hover > 0) { u.hover -= dt; u.s += V * 0.12 * dt; } else u.s += V * (Math.abs(u.s) > 18 ? 3 : 1) * dt;
        if (u.s > 70) continue;
        const x = centre[0] + Math.cos(u.a) * u.s - Math.sin(u.a) * u.off, z = centre[2] + Math.sin(u.a) * u.s + Math.cos(u.a) * u.off;
        list.push({ x, y: floor + H + 0.4 * Math.sin(1.3 * t + u.bob), z, r: Rb, on: smooth((24 - Math.abs(u.s)) / 4) });
      }
      run.ufos = list;
      const held = new Set<Part>();
      for (const o of sim.objects) {
        if (!loose(o)) continue;
        const tr = o.body.translation(), v = o.body.linvel();
        for (const u of list) {
          const dx = tr.x - u.x, dz = tr.z - u.z, d = Math.hypot(dx, dz); if (d > u.r || u.on < 0.05 || tr.y > u.y - 0.8) continue;
          // The beam pulls on everything alike, heavy or light, as gravity does but upwards and harder; it draws what it has
          // towards its middle, turns it slowly, and holds it under the hull.
          const k = u.on * (1 - 0.5 * (d / u.r) * (d / u.r)), gap = u.y - 2.2 - tr.y, up = gap > 2 ? G * (1 + pull) * k : (G + 3 * gap - 2.5 * v.y) * k;
          push(o, [tr.x, tr.y, tr.z], [o.mass * (-1.2 * dx / u.r - 0.9 * dz / u.r - 0.4 * v.x) * k, o.mass * up, o.mass * (-1.2 * dz / u.r + 0.9 * dx / u.r - 0.4 * v.z) * k]);
          held.add(o);
          if (gap < 4 && !seen2.has(o)) { seen2.add(o); taken++; heaviest = Math.max(heaviest, o.mass); }
          break;
        }
      }
      // whatever the beam has hold of, it works loose: screws back out, nails draw, and one fixing after another lets go
      const ease = Math.exp(-dt * (0.25 + 0.2 * pull));
      for (const l of sim.links) if (held.has(l.a) || (l.b && held.has(l.b))) { l.Tcap = Math.max(1, l.Tcap * ease); l.Vcap = Math.max(1, l.Vcap * ease); l.Mcap = Math.max(0.1, l.Mcap * ease); }
      if (t > 4 && !list.length) { let moving = 0; for (const o of sim.objects) { const v = o.body.linvel(); if (Math.hypot(v.x, v.y, v.z) > 0.5) moving++; } if (!moving || t > 80) run.done = true; }
    };
    run.readout = () => [['Visitors', `${run.ufos!.length}`], ['Things taken up for a look', `${taken}`], ['Heaviest', heaviest >= 1000 ? `${fmt(heaviest / 1000, 1)} t` : `${fmt(heaviest, 0)} kg`], ['Pull of the beam', `${fmt(1 + pull, 1)} g, upwards`], ['Intentions', 'unclear']];
  }

  // ================= fire =================
  if (opts.kind === 'fire') {
    const wild = num('front') > 0, seeds = num('seeds');
    const fireOf = (o: Part): Fire => {
      if (!isMember(o)) {
        const K = cat.SOLIDS[o.kind] as SolidSpec;
        if (K.model === 'door') return { ...wood(0.7), ks: ALU_FY };
        if (K.model) return { ks: ALU_FY, ke: ALU_E, tau: 2, melt: 660 };
        if (!K.material) return /softwood|timber|plywood/i.test(K.made ?? '') ? wood(0.8) : /gas cylinder/i.test(K.made ?? '') ? { melt: -1, tau: 3 } : { tau: 10 };
      }
      return FIRE[matKey.get(o.mat) ?? ''] ?? mineral;
    };
    const thick = (o: Part) => (isMember(o) ? Math.min(o.L, 2 * o.half[1], 2 * o.half[2], Math.max(0.002, 2 * o.sec.A / (4 * (o.half[1] + o.half[2])) * 2)) : 2 * Math.min(o.half[0], o.half[1], o.half[2]));
    const state = (o: Part): FireState => o.fire ?? (o.fire = { T: 20, burning: false, since: 0, char: 0, out: false });
    const light = (o: Part) => { const s = state(o); if (s.burning || s.out) return; s.burning = true; s.since = run.clock; s.T = Math.max(s.T, 320); const t = o.body.translation(); sim.events.push({ type: 'ignite', point: [t.x, t.y, t.z], label: o.label }); };
    // where it starts: the things that burn nearest the chosen point, a few metres apart
    if (!wild) {
      const fuel = sim.objects.filter((o) => fireOf(o).ignites).map((o) => ({ o, t: o.body.translation() })), lit: { x: number; z: number }[] = [];
      fuel.sort((a, b) => Math.hypot(a.t.x - centre[0], a.t.z - centre[2]) - Math.hypot(b.t.x - centre[0], b.t.z - centre[2]));
      for (const f of fuel) { if (lit.length >= seeds) break; if (lit.every((l) => Math.hypot(l.x - f.t.x, l.z - f.t.z) > 2.5)) { light(f.o); lit.push({ x: f.t.x, z: f.t.z }); } }
    }
    let frontS = -22, burning = 0, hottest = 20, gone = 0, idle = 0;
    run.flames = wild ? { dir, s: frontS } : null;
    run.step = () => undefined;
    run.frame = (dt) => {
      run.time += dt; const dm = dt * FIRE_RATE / 60; run.clock += dm;
      if (wild) { frontS += 1.1 * dt; run.flames = { dir, s: frontS }; }
      const all = sim.objects.map((o) => ({ o, b: boxOf(o), s: state(o), f: fireOf(o) }));
      const src = all.filter((e) => e.s.burning).map((e) => {
        const r = Math.abs(e.b.ax[0][0]) * e.b.h[0] + Math.abs(e.b.ax[1][0]) * e.b.h[1] + Math.abs(e.b.ax[2][0]) * e.b.h[2], rz = Math.abs(e.b.ax[0][2]) * e.b.h[0] + Math.abs(e.b.ax[1][2]) * e.b.h[1] + Math.abs(e.b.ax[2][2]) * e.b.h[2];
        return { e, rx: r, rz, Tf: Math.min(1050, ISO834(run.clock - e.s.since + 0.5)) };
      });
      burning = src.length; hottest = 20; const dead: Part[] = [];
      for (const e of all) {
        const { o, b, s, f } = e; if (!loose(o) || s.out) continue;
        // the gas round it: as hot as the hottest flame near it. Heat falls off within a metre to the side and reaches three metres up.
        let Tenv = 20;
        if (s.burning) Tenv = Math.min(1050, ISO834(run.clock - s.since + 0.5));
        for (const q of src) {
          if (q.e === e) continue;
          const gx = Math.max(0, Math.abs(b.c[0] - q.e.b.c[0]) - q.rx), gz = Math.max(0, Math.abs(b.c[2] - q.e.b.c[2]) - q.rz), gh = Math.max(0, Math.hypot(gx, gz) - Math.max(b.h[0], b.h[2]) * 0.5);
          const above = b.lo - q.e.b.hi, below = q.e.b.lo - b.hi, gv = above > 0 ? above / 3.2 : below > 0 ? below / 0.5 : 0;
          const g = Math.exp(-gh / 0.9 - gv); if (g > 0.02) Tenv = Math.max(Tenv, 20 + (q.Tf - 20) * g);
        }
        if (wild) { const d = Math.abs((b.c[0] - centre[0]) * dir[0] + (b.c[2] - centre[2]) * dir[2] - frontS); Tenv = Math.max(Tenv, 20 + 1000 * Math.exp(-d / 4.5)); }
        // a thin part follows the gas within a minute or two; a heavy one takes a quarter of an hour
        const tau = f.tau ?? clamp(1.2 * thick(o) * 1000 * 0.5, 1.5, 22);
        s.T += (Tenv - s.T) * (1 - Math.exp(-dm / tau));
        hottest = Math.max(hottest, s.T);
        if (f.ignites && !s.burning && s.T >= f.ignites) light(o);
        if (s.burning && f.char) s.char += f.char / 1000 * dm;
        // what is left: timber is as strong as ever inside the char line; metals and masonry lose strength with temperature
        let ks = f.ks ? f.ks(s.T) : 1, ke = f.ke ? f.ke(s.T) : ks;
        if (f.char) { const d0 = thick(o), wide = isMember(o) ? 2 * Math.max(o.half[1], o.half[2]) : 2 * Math.max(o.half[0], o.half[2]), a = Math.max(0, 1 - 2 * s.char / d0), w = Math.max(0, 1 - 2 * s.char / wide); ks *= a * a * w; ke *= a * a * a * w; }
        o.k.s = Math.min(o.k.s, clamp(ks, 0.02, 1)); o.k.e = Math.min(o.k.e, clamp(ke, 0.02, 1));       // nothing gets its strength back when it cools
        if (!isMember(o) && (o as Block).breaks && s.T > 180) sim.shatter(o as Block, 'heat');             // ordinary glass cracks at a difference of about 150 degrees
        if (f.melt === -1 && s.T > 380) {                                                                  // a gas cylinder bursts
          const t = o.body.translation(); sim.events.push({ type: 'blast', point: [t.x, t.y, t.z], label: o.label });
          for (const n of all) { const dx = n.b.c[0] - t.x, dy = n.b.c[1] - t.y + 0.3, dz = n.b.c[2] - t.z, d = Math.hypot(dx, dy, dz); if (d < 6 && n.o !== o) { const J = Math.min(n.o.mass * 6, 2500 / (1 + d * d)) / (d || 1); n.o.body.applyImpulse({ x: dx * J, y: dy * J, z: dz * J }, true); if (n.f.ignites && d < 3.5) light(n.o); } }
          s.out = true; dead.push(o); continue;
        }
        if ((f.char && 2 * s.char >= 0.92 * thick(o)) || (f.melt && f.melt > 0 && s.T >= f.melt)) { s.out = true; dead.push(o); }
      }
      for (const o of dead) { sim.burn(o); gone++; }
      idle = burning || (wild && frontS < 30) ? 0 : idle + dt; if (idle > 6) run.done = true;
    };
    run.readout = () => [['Fire clock', `${fmt(run.clock, 0)} min`], ['Parts alight', `${burning}`], ['Hottest part', `${fmt(hottest, 0)} °C`], ['Gas temperature (ISO 834)', `${fmt(ISO834(run.clock), 0)} °C`], ['Burnt away', `${gone}`]];
  }
  return run;
}
