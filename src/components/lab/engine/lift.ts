// The crane. A crawler crane drives up to a structure, lets its lifting frame down over it, hangs the ends of the steel beams that have been put under it from that, picks the whole of it up, and lets
// go. What is lifted stands on the platform those beams carry by nothing but its own weight, so all that is in it goes up with it, and what it has to stand on the way up and on the way down is
// worked out like everything else. This file is the crane driver: where the crane is, how its boom, hook and platform move, and when the slings let go. Nothing here knows about the page.
import type { Block, Member, Part, Sim } from './sim.ts';
import { add, clamp, cross, dot, inv3, len, mv, qaxis, qinv, qmat, qmul, qnorm, qrot, qturn, scale, sub, turned, unit, QI, type Quat, type Vec3 } from './math.ts';

const G = 9.81;
/** How it is let go: all at once, so that it falls as it hangs; on one side, so that it slides off; or first the one side and then the other, so that it turns over as it falls. */
export type LetGo = 'flat' | 'side' | 'turn';
/** What the page draws. */
export interface Crane {
  at: Vec3; yaw: number; size: number; run: number;                     // where the middle of its tracks is, which way it looks (about y, x is ahead), how big it is, how far it has driven
  luff: number; bays: number; boom: number;                            // how steep the boom is, of how many lengths, and how long from its foot to the wheels at its head
  tip: Vec3; hook: Vec3; tilt: Quat;                                   // the wheels at the head of the boom; the hook, and how far out of plumb what hangs from the one to the other is
  pad: Vec3 | null;                                                    // the middle of the upper side of what it stands on, where the ground is rough
  thud: number; bang: number;                                          // how fast the platform was going when it met the ground, m/s: until somebody has seen to the dust, and to the noise
  frame: { p: Vec3; q: Quat; a: number; b: number; cross: number };   // the lifting frame: its middle, half its length and width, how many bars go across
  deck: { p: Vec3; q: Quat; a: number; b: number; beams: number } | null;      // the platform: the middle of its upper side
  slings: { from: Vec3; to: Vec3; on: boolean }[];                     // from the frame to the ends of the beams; on: they carry
  smoke: number;                                                       // how hard its engine works, 0 to 1
  high: number; sees: Vec3[]; all: Vec3[];                                           // how far up it goes; what one wants to have in the picture just now; and the outermost points of everything there is to see of it from beginning to end
}
export interface Lift { crane: Crane; done: boolean; step(dt: number): void; frame(dt: number): void; readout(): [string, string][]; halt(): void; leave(): void }      // halt: broken off, whatever it was at
export interface LiftSpec {
  at: Vec3 | null; heading: number;                                    // what is lifted; which way is straight away from whoever is watching, degrees: the crane stands somewhat to one side of that
  floor: number; high: number; how: LetGo; rand: () => number;
  land(x: number, z: number): number; rough: boolean;                  // how high the ground is, and whether it is anything but a flat floor
  trees?: { x: number; z: number; r: number; h: number }[];            // where it had better not stand
}

const isMember = (o: Part): o is Member => 'sec' in o, ease = (t: number) => { const x = clamp(t, 0, 1); return x * x * x * (x * (6 * x - 15) + 10); };
const FOOT: Vec3 = [2.35, 3.24, 0], HEAD = [6.28, -0.48], LENGTH = [7, 6];      // the pin at the foot of the boom, over the middle of the tracks; where the wheels are at its head, from the last length on; how long its foot and each length is, m
export const PLATE = 0.03, BEAM = 0.32;

/** Everything that is fixed together, as groups; and the one that is meant: the biggest that stands over the spot, else the nearest. */
function chosen(sim: Sim, at: Vec3 | null): Part[] {
  const seen = new Set<Part>(), all: { parts: Part[]; x: number; z: number; in: boolean; d: number }[] = [];
  for (const o of sim.objects) {
    if (seen.has(o) || o.held) continue; const g = sim.groupOf(o); g.forEach((p) => seen.add(p)); let x0 = 9e9, x1 = -9e9, z0 = 9e9, z1 = -9e9; for (const p of g) { const e = spread(p); x0 = Math.min(x0, p.wp[0] - e[0]); x1 = Math.max(x1, p.wp[0] + e[0]); z0 = Math.min(z0, p.wp[2] - e[2]); z1 = Math.max(z1, p.wp[2] + e[2]); }
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2; all.push({ parts: g, x, z, in: !!at && at[0] > x0 - 0.3 && at[0] < x1 + 0.3 && at[2] > z0 - 0.3 && at[2] < z1 + 0.3, d: at ? Math.hypot(x - at[0], z - at[2]) : 0 });
  }
  if (!all.length) return []; const over = all.filter((g) => g.in); return (over.length ? over.sort((a, b) => b.parts.length - a.parts.length) : at ? all.sort((a, b) => a.d - b.d) : all.sort((a, b) => b.parts.length - a.parts.length))[0].parts;
}
// how far a part reaches along each axis of the world
function spread(o: Part): Vec3 { const e: Vec3 = [0, 0, 0]; ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).forEach((v, k) => { const d = qrot(o.wr, v); for (let a = 0; a < 3; a++) e[a] += Math.abs(d[a]) * o.half[k]; }); return e; }
const middleOf = (o: Part) => add(o.wp, qrot(o.wr, o.off));

export interface Plan { parts: Part[]; at: Vec3; yaw: number; a: number; b: number; top: number; mass: number; beams: number }
/** What is lifted, and the platform that goes under it. */
export function planLift(sim: Sim, at: Vec3 | null, floor: number): Plan | null {
  const parts = chosen(sim, at); if (!parts.length) return null; const low = Math.min(...parts.map((o) => middleOf(o)[1] - spread(o)[1]));
  // which way round it is built: by the long sides of its parts
  let s4 = 0, c4 = 0; for (const o of parts) { const k = o.half[0] >= o.half[2] ? 0 : 2, d = qrot(o.wr, k ? [0, 0, 1] : [1, 0, 0]), l = Math.hypot(d[0], d[2]) * o.half[k] * o.mass; if (l < 1e-6) continue; const f = 4 * Math.atan2(-d[2], d[0]); s4 += l * Math.sin(f); c4 += l * Math.cos(f); }
  let yaw = Math.atan2(s4, c4) / 4; const box = (y: number) => { const c = Math.cos(y), s = Math.sin(y); let x0 = 9e9, x1 = -9e9, z0 = 9e9, z1 = -9e9; for (const o of parts) { const m = middleOf(o), e = spread(o); if (m[1] - e[1] > low + 0.8) continue; for (let i = 0; i < 8; i++) { const p = add(m, qrot(o.wr, [(i & 1 ? 1 : -1) * o.half[0], (i & 2 ? 1 : -1) * o.half[1], (i & 4 ? 1 : -1) * o.half[2]])), X = c * p[0] - s * p[2], Z = s * p[0] + c * p[2]; x0 = Math.min(x0, X); x1 = Math.max(x1, X); z0 = Math.min(z0, Z); z1 = Math.max(z1, Z); } } return { x0, x1, z0, z1 }; };
  let b = box(yaw); if (b.z1 - b.z0 > b.x1 - b.x0) { yaw += Math.PI / 2; b = box(yaw); }      // (its long side is x)
  const X = (b.x0 + b.x1) / 2, Z = (b.z0 + b.z1) / 2, c = Math.cos(yaw), s = Math.sin(yaw), A = clamp((b.x1 - b.x0) / 2 + 0.3, 0.9, 17), B = clamp((b.z1 - b.z0) / 2 + 0.3, 0.8, 13), P: Vec3 = [c * X + s * Z, floor, -s * X + c * Z];
  // all that stands on it, fixed to it or not
  let mass = 0, top = 0; for (const o of sim.objects) { const m = middleOf(o), dx = m[0] - P[0], dz = m[2] - P[2]; if (o.held || Math.abs(c * dx - s * dz) > A || Math.abs(s * dx + c * dz) > B) continue; mass += o.mass; top = Math.max(top, m[1] + spread(o)[1] - floor); } for (const o of parts) top = Math.max(top, middleOf(o)[1] + spread(o)[1] - floor);
  return { parts, at: P, yaw, a: A, b: B, top, mass, beams: Math.max(2, Math.round(2 * A / 1.3) + 1) };
}

export function createLift(R: typeof import('@dimforge/rapier3d-compat'), sim: Sim, w: LiftSpec): Lift | null {
  const plan = planLift(sim, w.at, w.floor); if (!plan) return null; const { a, b, top, beams } = plan, S = plan.at, yawQ = qaxis([0, 1, 0], plan.yaw), H = w.high, deckMass = 127 * 2 * b * beams + 240 * 4 * a * b, load = plan.mass + deckMass, size = clamp(Math.cbrt(load / 160000), 1, 1.9);
  // ---- where the crane stands, and how long a boom it needs to get what it lifts past it
  const c = Math.cos(plan.yaw), s = Math.sin(plan.yaw), gap = 2.2, up = 0.62 * Math.max(a, b) + 1.2, rig = gap + up + 3.4, foot = FOOT[1] * size, clear = H + top + rig + 2.2, way = 15, with1 = new Set(plan.parts);
  const others = sim.objects.filter((o) => { if (with1.has(o) || o.held) return false; const m = middleOf(o), dx = m[0] - S[0], dz = m[2] - S[2]; return Math.abs(c * dx - s * dz) > a || Math.abs(s * dx + c * dz) > b; });
  function site(deg: number) {
    const th = deg * Math.PI / 180, out: Vec3 = [Math.cos(th), 0, Math.sin(th)], reach = Math.abs(c * out[0] - s * out[2]) * a + Math.abs(s * out[0] + c * out[2]) * b;      // (how far the platform reaches towards it)
    const need = (reach + 1.9) / Math.max(0.12, 1 - (H + top - foot) / Math.max(1, clear - foot)), go = clamp(need, reach + (4.7 - FOOT[0] + 1.9) * size, Math.max(23, reach + 9.5 * size)), k = Math.min(0.8, (reach + 1.9) / go), height = Math.max(clear, (H + top - foot * k) / (1 - k)), stand = go + FOOT[0] * size, C = add(S, scale(out, stand));
    const spots = (back: number) => [[0, 0], [4.5, 4], [-4.5, 4], [4.5, -4], [-4.5, -4], [4.5, 0], [-4.5, 0]].map(([x, z]) => w.land(C[0] + out[0] * (back + size * x) - out[2] * size * z, C[2] + out[2] * (back + size * x) + out[0] * size * z)), under = spots(0), rough = Math.max(...under) - Math.min(...under);
    // what is in its way there, and how uneven or how wet it is
    let bad = 6 * Math.max(0, rough - 0.35) + (Math.min(...under) < -0.7 ? 30 : 0) + 2 * Math.max(0, Math.max(...spots(way)) - Math.min(...spots(way)) - 1); for (const o of others) { const m = middleOf(o), d = sub(m, C), x = d[0] * out[0] + d[2] * out[2], z = -d[0] * out[2] + d[2] * out[0], e = spread(o), r = Math.hypot(e[0], e[2]); if (x > -6 * size - r && x < way + 5 * size + r && Math.abs(z) < 5.2 * size + r) bad += o.mass > 60 ? 4 : 0.6; }
    for (const t of w.trees ?? []) { const dx = t.x - C[0], dz = t.z - C[2], x = dx * out[0] + dz * out[2], z = -dx * out[2] + dz * out[0]; if (x > -6.5 * size - 0.5 * t.r && x < way + 5 * size && Math.abs(z) < 5.2 * size + 0.5 * t.r) bad += x < 8 * size ? 2.5 : 1; else if (x < 0 && x > -go && Math.abs(z) < 1.6 * size + 0.8 * t.r && t.h > 5 + 0.9 * (-x - 4 * size)) bad += 1.5; }      // (in its way, or in the way of its boom)
    return { out, reach, go, k, height, stand, C, bad, rise: Math.max(...under), spots };
  }
  let place = site(w.heading + 55), least = place.bad; for (const [d, dear] of [[-55, 0.05], [40, 0.3], [-40, 0.3], [70, 0.4], [-70, 0.4], [90, 0.9], [-90, 0.9], [20, 1.2], [-20, 1.2], [112, 1.8], [-112, 1.8], [140, 3], [-140, 3], [180, 4]]) { if (least <= dear) break; const x = site(w.heading + d); if (x.bad + dear < least) { place = x; least = x.bad + dear; } }
  const { out, go, height, spots } = place, bays = Math.max(1, Math.ceil((Math.hypot(go, height - foot) / size - LENGTH[0] - HEAD[0]) / LENGTH[1])), boom = (LENGTH[0] + LENGTH[1] * bays + HEAD[0]) * size, drop = HEAD[1] * size;
  const C: Vec3 = [place.C[0], w.floor + place.rise + (w.rough ? 0.275 * size : 0), place.C[2]], facing = Math.atan2(out[2], -out[0]);
  // the boom is as steep as it has to be for its head to stand over the middle of the load: found by trying
  const steep = (reachTo: number) => { let lo = 0.35, hi = 1.5; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (boom * Math.cos(m) - drop * Math.sin(m) > reachTo) lo = m; else hi = m; } return (lo + hi) / 2; }, give = 0.012 * Math.min(1, load / 60000 + 0.35), luff0 = steep(go) + give;      // (it gives under the load, and the driver allows for that)
  // ---- its body, for what comes down on it
  const body = sim.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(C[0], C[1], C[2]).setRotation(qaxis([0, 1, 0], facing))); for (const [h, p] of [[[4.6, 0.9, 4.35], [0, 0.9, 0]], [[5.3, 1.3, 2.9], [-2.4, 3.4, 0]]] as [Vec3, Vec3][]) sim.world.createCollider(R.ColliderDesc.cuboid(h[0] * size, h[1] * size, h[2] * size).setTranslation(p[0] * size, p[1] * size, p[2] * size).setFriction(0.6), body);
  const COME = 3.6, LOWER = 2.3, HITCH = 0.8, T3 = 0.3 + Math.sqrt(5.77 * H / 1.5), HANG = w.how === 'flat' ? 1.3 : 1.7, t1 = COME, t2 = t1 + LOWER, t3 = t2 + HITCH, t4 = t3 + T3, t5 = t4 + HANG;
  let t = 0, clock = 0, freed = false, let2 = false, quiet = 0, hit = 0, fastest = 0, swing: [number, number, number, number] = [0, 0, 0, 0], spin = 0, about = 0, jerk = 0, seen = 0, unhooked = 0, still = false; const gone = Array.from({ length: 2 * beams }, () => false);
  const crane3 = qaxis([0, 1, 0], facing), spinning = w.how === 'turn' ? 0.2 * (w.rand() < 0.5 ? -1 : 1) : 0, side = w.rand() < 0.5 ? 1 : -1;      // (which of its long sides lets go first)
  const crane: Crane = { at: C, yaw: facing, size, run: 0, luff: luff0, bays, boom, tip: [0, 0, 0], hook: [0, 0, 0], tilt: QI, pad: w.rough ? C : null, thud: 0, bang: 0, frame: { p: [0, 0, 0], q: yawQ, a, b: b + 0.25, cross: Math.max(2, Math.round(2 * a / 6) + 1) }, deck: null, slings: [], smoke: 0, high: H, sees: [], all: [] };
  sim.setDeck([a, (PLATE + BEAM) / 2, b], [S[0], S[1] - 0.004, S[2]], yawQ); let moored = false;
  const lift = (x: number) => H * ease((x - t3) / T3);
  // Everything that hangs: a pendulum in two directions from the wheels at the head of the boom, set off by the way the crane drives and by the first pull on the load.
  function sway(dt: number, long: number, push: [number, number], drag: number) { const w2 = G / Math.max(3, long), d = drag * 2 * Math.sqrt(w2); swing[2] += (-w2 * swing[0] - d * swing[2] + push[0] / long) * dt; swing[3] += (-w2 * swing[1] - d * swing[3] + push[1] / long) * dt; swing[0] += swing[2] * dt; swing[1] += swing[3] * dt; }
  let pose: { p: Vec3; q: Quat } = { p: S, q: yawQ };
  function drive(dt: number) {
    clock += dt; const x = clock, back = way * (1 - ease(x / COME)), was = crane.run; crane.run = way - back; const at = add(C, scale(out, back)), v = (crane.run - was) / Math.max(dt, 1e-6); at[1] = w.rough ? w.floor + Math.max(...spots(back)) + (C[1] - w.floor - Math.max(...spots(back))) * (1 - ease((back - 1) / 7)) : C[1]; crane.at = at;      // (over the ground as it is, and up on to its mats)
   
    if (back > 0 || was < way) body.setNextKinematicTranslation({ x: at[0], y: at[1], z: at[2] });
    // the boom gives under the load, and springs back when that goes
    const on = freed ? 0 : ease((x - t2) / HITCH); jerk = freed ? jerk + dt : 0; const rebound = freed ? Math.exp(-0.9 * jerk) * Math.cos(5.2 * jerk) : 0, bend = give * (freed ? rebound : on); crane.luff = luff0 - bend;
    const ahead: Vec3 = [-out[0], 0, -out[2]], R1 = boom * Math.cos(crane.luff) - drop * Math.sin(crane.luff), Y = boom * Math.sin(crane.luff) + drop * Math.cos(crane.luff), tip = add(at, add(scale(ahead, FOOT[0] * size + R1), [0, FOOT[1] * size + Y, 0])); crane.tip = tip;
    // how high the frame hangs over the platform's place
    const y0 = top + PLATE + gap, hover = Math.min(9, 0.5 * H + 5), low = x < t1 ? hover : hover * (1 - ease((x - t1) / LOWER)), h = w.floor + y0 + low + (freed ? 0 : lift(x)) + (freed ? lift(t5) + 1.1 * (1 - rebound) : 0), long = Math.max(3, tip[1] - h + 4);
    // it swings behind the crane as that drives up and stops; the men on the ground bring it to rest over the load before the slings go on, and the load starts from rest
    if (!still && x >= t3) { still = true; swing = [0, 0, 0, 0]; } const pull = still && x < t3 + 0.6 && !freed ? Math.sin(Math.PI * (x - t3) / 0.6) : 0, jolt = (v - seen) / Math.max(dt, 1e-6) * 0.35, held = still ? 1 : 1 - ease((x - t1) / (t3 - t1 - 0.1));
    sway(dt, long, [-jolt * ahead[0] + 0.26 * pull, -jolt * ahead[2] - 0.17 * pull], freed ? 0.05 : 0.03); seen = v; const lean = [swing[0] * held, swing[1] * held];
    if (x > t3 && !freed) { spin += (spinning * ease((x - t3) / T3) - spin) * Math.min(1, 1.5 * dt); about += spin * dt; } else if (freed) about += spin * Math.exp(-0.4 * jerk) * dt;
    const tilt = qmul(qaxis([0, 0, 1], lean[0]), qaxis([1, 0, 0], -lean[1])), q = qmul(tilt, qmul(qaxis([0, 1, 0], about), yawQ)), L = (y: number) => add(tip, qrot(tilt, [0, y - tip[1], 0]));
    crane.tilt = tilt; crane.frame.p = L(h); crane.frame.q = q; crane.hook = L(h + up); crane.smoke = clamp((x < COME ? 0.8 : 0.15) + (x > t2 && x < t4 ? 0.85 : 0), 0, 1);
    // the platform hangs from it as soon as the slings are on
    if (still && !freed) { pose = { p: L(S[1] - 0.004 + lift(x)), q }; sim.moveDeck(pose.p, pose.q); }
  }
  // the ends of the beams, in the platform's own frame
  const lug = (i: number, sd: number): Vec3 => [-a + 0.2 + (2 * a - 0.4) * i / (beams - 1), -PLATE - BEAM / 2 + 0.72, sd * (b + 0.02)];
  let tall = 0, seenAt = 0;
  function ropes() {
    const D = sim.deckAt(), P = D ? { p: D.p, q: D.q } : pose, F = crane.frame, l: Crane['slings'] = []; crane.deck = (clock > t2 - 0.3 || freed) && fall.k !== 'loose' ? { p: P.p, q: P.q, a, b, beams } : null;      // (let go, it is a thing among things)
    for (const sd of [1, -1]) for (let i = 0; i < beams; i++) {
      const n = l.length, u = lug(i, sd), from = add(F.p, qrot(F.q, [u[0], -0.15, sd * F.b])), hang = add(F.p, qrot(F.q, [u[0], -(top + gap + PLATE) + 0.55, u[2]])); let to: Vec3;
      if (!gone[n] && clock > t2) to = add(P.p, qrot(P.q, u)); else if (gone[n]) { const age = jerk, whip = Math.exp(-1.1 * age), f = 6.5 + n % 5; to = add(hang, [0.9 * whip * Math.sin(f * age + n), 1.6 * whip * Math.abs(Math.sin(0.5 * f * age)), 0.9 * whip * Math.cos(f * age + 1.7 * n)]); } else to = add(hang, [0.02 * Math.sin(3 * clock + n), 0, 0.02 * Math.cos(2.6 * clock + n)]);
      l.push({ from, to, on: !gone[n] && clock > t2 });
    } crane.slings = l;
    // what there is to look at: the load, the place it comes down on, and the crane as long as that has a part in it
    if (hit > 0 && clock > seenAt + 0.1) { let t = 0; for (const o of sim.objects) if (o.mass > 20 && Math.hypot(o.wp[0] - S[0], o.wp[2] - S[2]) < Math.hypot(a, b) + 1) t = Math.max(t, o.wp[1] + 0.6 * Math.max(...o.half) - S[1]); tall = seenAt ? tall + (t - tall) * 0.25 : t; seenAt = clock; }      // (how high what has come down still stands: a tower takes its time over it)
    const see: Vec3[] = [], down = hit > 0 && clock > hit + 0.4, wide = down ? 2.4 : 1.2; for (const x of [1, -1]) for (const z of [1, -1]) {
      const g = add(S, qrot(yawQ, [x * (a + wide), 0, z * (b + wide)])); see.push(g, [g[0], g[1] + (down ? Math.max(tall + 0.5, Math.min(3.4, 0.5 * top + 1)) : 3), g[2]]); if (!down) see.push(add(P.p, qrot(P.q, [x * a, 0, z * b])), add(P.p, qrot(P.q, [x * a, top, z * b])));
      if (!freed) see.push(add(crane.at, qrot(crane3, [x > 0 ? 3.4 * size : -8 * size, z > 0 ? 0 : 3.4 * size, z * 3.3 * size])));
    } if (!freed) see.push(add(crane.hook, [0, 4 * size, 0]), add(crane.at, qrot(crane3, [-4.7 * size, 11 * size, 0]))); crane.sees = see;
  }
  // ---- let go
  // The platform and all that is chained to it are one heavy thing until they meet the ground, or until the chains tear: it is worked out as one, so that what is on it feels just what its own fall does to it.
  interface Whole { M: number; c: Vec3; I: number[] }      // what it weighs, where its centre of mass is and how hard it is to turn, both in the platform's own frame
  function weighAll(): Whole {
    const back = qinv(pose.q), h = (PLATE + BEAM) / 2, bits: { m: number; c: Vec3; J: number[] }[] = [{ m: deckMass, c: [0, -h, 0], J: [deckMass * (h * h + b * b) / 3, 0, 0, 0, deckMass * (a * a + b * b) / 3, 0, 0, 0, deckMass * (a * a + h * h) / 3] }];
    for (const o of lifted) if (sim.objects.includes(o)) bits.push({ m: o.mass, c: qrot(back, sub(add(o.wp, qrot(o.wr, o.cm)), pose.p)), J: turned(qmat(qmul(back, o.wr)), o.J) });
    let M = 0; const c: Vec3 = [0, 0, 0], I = new Array<number>(9).fill(0); for (const x of bits) { M += x.m; for (let k = 0; k < 3; k++) c[k] += x.m * x.c[k]; } for (let k = 0; k < 3; k++) c[k] /= M;
    for (const x of bits) { const r = sub(x.c, c), rr = dot(r, r); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) I[3 * i + j] += x.J[3 * i + j] + x.m * ((i === j ? rr : 0) - r[i] * r[j]); } return { M, c, I };
  }
  type Fall = { k: 'fly'; W: Whole; c: Vec3; v: Vec3; q: Quat; L: Vec3 } | { k: 'hang'; W: Whole; at: Vec3; axis: Vec3; swung: number; w: number } | { k: 'land'; from: { p: Vec3; q: Quat }; to: { p: Vec3; q: Quat }; t: number; T: number } | { k: 'down' } | { k: 'loose' };
  let fall: Fall = { k: 'down' }; const TEAR = 0.5;      // how far over it goes before what holds the load to the platform tears, rad
  // everything lets go at the same moment: it flies on the way it was going
  function fly(w: Vec3) { const W = weighAll(), c = add(pose.p, qrot(pose.q, W.c)), D = sim.deckAt(), v = add(D ? D.v : [0, 0, 0], cross(w, sub(c, pose.p))); fall = { k: 'fly', W, c, v, q: pose.q, L: mv(turned(qmat(pose.q), W.I), w) }; }
  // one long side stays on its slings: it swings down round the ends of those
  function tip1(sd: number) { const axis = unit(qrot(pose.q, [1, 0, 0])); fall = { k: 'hang', W: weighAll(), at: add(pose.p, qrot(pose.q, [0, -PLATE - BEAM / 2 + 0.72, -sd * (b + 0.02)])), axis, swung: 0, w: 0 }; }
  const under = (p: Vec3, q: Quat) => { let low = 9e9; for (const x of [a, -a]) for (const z of [b, -b]) { const c = add(p, qrot(q, [x, -PLATE - BEAM, z])); low = Math.min(low, c[1] - w.land(c[0], c[2]) - w.floor); } return low; };      // (how far its lowest corner is above the ground)
  function loosen(hinge: { at: Vec3; axis: Vec3 } | null) { if (!freed1) { freed1 = true; sim.unmoor(Array.from(lifted).filter((o) => sim.objects.includes(o))); } sim.freeDeck(deckMass, hinge); fall = { k: 'loose' }; }
  const ashore = () => { sim.beach(deckMass); fall = { k: 'loose' }; };
  // is the place clear that it was lifted from? (if something stands there, whatever happens then is left to the general rules)
  const vacant = () => !sim.objects.some((o) => { if (lifted.has(o)) return false; const m = middleOf(o), d = qrot(qinv(pose.q), sub(m, pose.p)); return Math.abs(d[0]) < a + 0.3 && Math.abs(d[2]) < b + 0.3 && d[1] < 0 && m[1] + spread(o)[1] > w.floor + 0.05; });
  function tumble(dt: number) {
    if (fall.k === 'hang') {
      const { W, at, axis } = fall, sd = side, c = add(pose.p, qrot(pose.q, W.c)), d = sub(c, at), I = dot(axis, mv(turned(qmat(pose.q), W.I), axis)) + W.M * (dot(d, d) - dot(d, axis) ** 2), pull = dot(axis, cross(d, [0, -W.M * G, 0])); void sd;
      fall.w += pull / I * dt; const turn = qturn(scale(axis, fall.w * dt)); fall.swung += Math.abs(fall.w * dt); pose = { p: add(at, qrot(turn, sub(pose.p, at))), q: qnorm(qmul(turn, pose.q)) }; sim.moveDeck(pose.p, pose.q);
      if (w.how === 'side' ? fall.swung > TEAR : false) loosen({ at, axis });
      return;
    }
    if (fall.k === 'fly') {
      const F = fall; F.v = [F.v[0], F.v[1] - G * dt, F.v[2]]; F.c = add(F.c, scale(F.v, dt)); const spin1 = mv(inv3(turned(qmat(F.q), F.W.I)), F.L); F.q = qnorm(qmul(qturn(scale(spin1, dt)), F.q)); const next = { p: sub(F.c, qrot(F.q, F.W.c)), q: F.q }, up = qrot(F.q, [0, 1, 0]);
      const low = up[1] > 0.05 ? under(next.p, next.q) : Math.min(under(next.p, next.q), ...Array.from(lifted, (o) => (sim.objects.includes(o) ? middleOf(o)[1] - spread(o)[1] + F.v[1] * dt - w.floor : 9e9)));
      if (up[1] > 0.985 && w.how === 'flat' && low < 0.04 && vacant()) {      // flat on the ground: the beams give and press into it, and in a few hundredths of a second it is over
        const v0 = Math.max(0.5, -F.v[1]), ahead = qrot(F.q, [1, 0, 0]), yaw1 = Math.atan2(-ahead[2], ahead[0]), sink = Math.min(0.05, 0.004 * v0), to = { p: [next.p[0], w.floor + w.land(next.p[0], next.p[2]) + PLATE + BEAM - sink, next.p[2]] as Vec3, q: qaxis([0, 1, 0], yaw1) }, way1 = Math.max(0.02, pose.p[1] - to.p[1]);
        fall = { k: 'land', from: pose, to, t: 0, T: Math.max(dt, 2 * way1 / v0) }; sim.jolt(v0); crane.thud = crane.bang = v0; tumble(dt); return;
      }
      if (low < 0.03) { crane.thud = crane.bang = -F.v[1]; pose = next; sim.moveDeck(pose.p, pose.q); loosen(null); return; }
      pose = next; sim.moveDeck(pose.p, pose.q); return;
    }
    if (fall.k === 'land') { const F = fall; F.t = Math.min(F.T, F.t + dt); const x = F.t / F.T, k = 1 - (1 - x) * (1 - x); pose = { p: add(scale(F.from.p, 1 - k), scale(F.to.p, k)), q: qnorm(blend(F.from.q, F.to.q, k)) }; sim.moveDeck(pose.p, pose.q); if (x >= 1) fall = { k: 'down' }; }
  }
  const blend = (p: Quat, q: Quat, k: number): Quat => { const d = p.x * q.x + p.y * q.y + p.z * q.z + p.w * q.w < 0 ? -1 : 1; return { x: p.x + (d * q.x - p.x) * k, y: p.y + (d * q.y - p.y) * k, z: p.z + (d * q.z - p.z) * k, w: p.w + (d * q.w - p.w) * k }; };
  const undo = (sd: number) => { for (let i = 0; i < 2 * beams; i++) if (!sd || (i < beams ? 1 : -1) === sd) gone[i] = true; };
  const lifted = new Set<Part>(); let mass = 0, freed1 = false;
  drive(0); ropes(); { const R = (x: number, y: number, z: number) => add(C, qrot(crane3, [x * size, y * size, z * size])), t9 = add(R(FOOT[0], FOOT[1], 0), qrot(qmul(crane3, qaxis([0, 0, 1], luff0)), [boom + 0.6 * size, 1.2 * size, 0])); for (const x of [-8.2, 4.8]) for (const z of [-4.8, 4.8]) crane.all.push(R(x, 0, z), R(x, 4, z)); crane.all.push(t9, R(-4.7, 11.3, 0)); for (const x of [1, -1]) for (const z of [1, -1]) for (const y of [0, H + top + rig]) crane.all.push(add(S, qrot(yawQ, [x * (a + 1), y, z * (b + 1)]))); }
  return {
    crane, done: false,
    step(dt) {
      if (!moored && clock > t2) { moored = true; const c2 = Math.cos(plan.yaw), s2 = Math.sin(plan.yaw), on = sim.objects.filter((o) => { const m = middleOf(o), dx = m[0] - S[0], dz = m[2] - S[2]; return !o.held && Math.abs(c2 * dx - s2 * dz) < a + 0.2 && Math.abs(s2 * dx + c2 * dz) < b + 0.2; }); for (const o of new Set([...on, ...plan.parts])) { lifted.add(o); mass += o.mass; } unhooked = sim.board(Array.from(lifted)); }
      drive(dt); if (!freed && clock > t5) { freed = true; jerk = 0; if (w.how === 'flat') { undo(0); fly([0, 0, 0]); } else { undo(side); tip1(side); } } if (freed) tumble(dt);
      if (freed && w.how === 'turn' && !let2 && fall.k === 'hang' && jerk > 0.62) { let2 = true; undo(0); const x = fall, c = add(pose.p, qrot(pose.q, x.W.c)), spin1 = scale(x.axis, x.w); fall = { k: 'fly', W: x.W, c, v: cross(spin1, sub(c, x.at)), q: pose.q, L: mv(turned(qmat(pose.q), x.W.I), spin1) }; }
    },
    frame(dt) {
      t += dt; ropes(); if (!freed) return; let v = 0, m = 0, y = 0, moving = 0; for (const o of lifted) { if (!sim.objects.includes(o)) continue; const l = o.body.linvel(), sp = Math.hypot(l.x, l.y, l.z); v -= l.y * o.mass; y += o.wp[1] * o.mass; m += o.mass; if (sp > 0.5) moving++; } v /= Math.max(m, 1); y = m ? y / m - w.floor : 0;
      // (how fast the whole of it falls, not the odd piece that whips round)
      if (!hit) { fastest = Math.max(fastest, v); if (fastest > 1.5 && ((v < 0.75 * fastest && y < 0.3 * H + 0.6 * top + 0.4) || (!m && jerk > 1))) hit = clock; }
      quiet = hit && !moving ? quiet + dt : 0; if ((hit && (quiet > 1.6 || clock > hit + 9)) || clock > t5 + 14) { this.done = true; if (fall.k === 'down') ashore(); }
    },
    readout() {
      const D = sim.deckAt(), high = D ? Math.max(0, D.p[1] - w.floor) : 0, ton = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} t` : `${m.toFixed(0)} kg`), on = clock > t2 && !freed;
      const what = clock < t1 ? 'Driving up' : clock < t2 ? 'Lowering its frame' : clock < t3 ? 'Hooking on' : clock < t4 ? 'Lifting' : !freed ? 'Hanging' : !hit ? 'Falling' : 'Down';
      return [['The crane is', what], ['On the hook', on ? ton(mass + deckMass) : '0 kg'], ['Height under it', `${(freed ? Math.max(0, high) : high).toFixed(1)} m`], ['Boom', `${boom.toFixed(0)} m at ${(crane.luff * 180 / Math.PI).toFixed(0)}°`], ['Undone below', unhooked ? `${unhooked} fixings` : 'nothing yet'], ['Fastest fall', `${(fastest * 3.6).toFixed(0)} km/h`], ['Energy it came down with', `${(0.5 * mass * fastest * fastest / 1e6).toFixed(2)} MJ`]];
    },
    halt() { if (fall.k === 'fly' || fall.k === 'hang' || fall.k === 'land') loosen(null); },
    leave() {
      sim.world.removeRigidBody(body); if (!moored || (!freed && lift(clock) < 0.05)) { sim.setDeck(null); return; }      // (not off the ground yet: it stands as it stood)
      if (fall.k === 'down' && freed) ashore(); else if (fall.k === 'loose') { if (w.how === 'side') sim.freeDeck(deckMass, null); } else loosen(null);
    },
  };
}
void len; void isMember; void (0 as unknown as Block);
