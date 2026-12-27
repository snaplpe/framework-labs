// Moving air, and how it pushes and pulls on what stands in it.
//
//   gusts       turbulence as a sum of waves of all sizes, from the length of a street to that of a door, with the mix of sizes measured in real wind (the von
//               Karman spectrum), carried along by the mean wind. A gust therefore arrives at one end of a house before the other
//   pressure    every face of every part is felt at five points. Facing the wind it is pushed, with the wind running along it or away from it it is pulled, and
//               pulled hardest just behind a windward edge, where the flow tears off (coefficients after ASCE 7-22, chapters 27 and 30)
//   inside      faces that look into a room feel the pressure in the room. Shut, that is near nothing; with a window gone on the windward side the house
//               is pumped up, and the roof is pushed from below as well as pulled from above; with one gone on the lee side it is sucked in
//   shelter     what stands close behind something bigger feels less
//   rubble      broken pieces only drag, and lie still until the wind can shift them
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Block, Part, Sim } from './sim';
import { clamp, cross, dot, len, qrot, unit, type Vec3, hyp2 } from './math.ts';

const G = 9.81, RHO = 1.225;
export type Gusts = (p: Vec3, t: number, U: number, dir: Vec3) => Vec3;
// A field of gusts whose size, each way, averages one: to be multiplied by the strength of the turbulence.
export function createGusts(rand: () => number, L = 32, n = 26): Gusts {
  const k: Vec3[] = [], a: Vec3[] = [], ph: number[] = [], k0 = 2 * Math.PI / 160, k1 = 2 * Math.PI / 1.8, r = Math.pow(k1 / k0, 1 / n); let sum = 0;
  for (let i = 0; i < n; i++) {
    const q = k0 * Math.pow(r, i + rand()), z = 2 * rand() - 1, th = 2 * Math.PI * rand(), s = Math.sqrt(1 - z * z), u: Vec3 = [s * Math.cos(th), 0.75 * z, s * Math.sin(th)], w = unit(cross(u, unit([rand() - 0.5, rand() - 0.5, rand() - 0.5]))), x = q * L, E = Math.sqrt(x ** 4 / Math.pow(1 + x * x, 17 / 6) / q * q * (r - 1));
    k.push([u[0] * q, u[1] * q, u[2] * q]); a.push([w[0] * E, w[1] * E * 0.6, w[2] * E]); ph.push(2 * Math.PI * rand()); sum += E * E / 2;
  }
  const f = Math.sqrt(3 / sum) * 0.82; for (const v of a) for (let i = 0; i < 3; i++) v[i] *= f;
  return (p, t, U, dir) => { const x = p[0] - U * t * dir[0], y = p[1], z = p[2] - U * t * dir[2], o: Vec3 = [0, 0, 0]; for (let i = 0; i < n; i++) { const q = k[i], c = Math.cos(q[0] * x + q[1] * y + q[2] * z + ph[i]), b = a[i]; o[0] += b[0] * c; o[1] += b[1] * c; o[2] += b[2] * c; } return o; };
}

export interface AirSpec { floor: number; vel(p: Vec3): Vec3; drop?(p: Vec3): number; skip?(o: Part): boolean }          // the wind at a point; and how far the pressure has fallen there (a tornado's core), Pa
export interface Air { frame(dt: number): void; frames(dt: number): Generator<void, void>; cpi: number; open: number; flying: number; peak: number; push: number }
// what a face sees, found with rays and kept until something near it changes: 0 covered, 1 open air, 2 a room
interface Memo { at: number; epoch: number; p: Vec3; d: Vec3; see: Uint8Array; calm: Float32Array; edge: Float32Array; over: number; lee: number }
interface Leaf { o: Part; p: Vec3; n: Vec3; A: number; home: Vec3 }
const FR = [-0.8, -0.4, 0, 0.4, 0.8];

export function createAir(R: typeof RAPIER, sim: Sim, w: AirSpec): Air {
  const { world } = sim, ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }), memos = new Map<Part, Memo>(); let frameNo = 0, epoch = 0, had = -1, last = -1;
  const isMember = (o: Part) => 'sec' in o, isChunk = (o: Part) => 'cells' in o;
  // (asking back about every shape the ray comes near is what takes the time. The nearest of all is nearly always the one that is wanted: only where it is not are they gone through one by one)
  function cast(o: Part, p: Vec3, d: Vec3, reach: number): { t: number; o: Part | null } | null {
    ray.origin.x = p[0]; ray.origin.y = p[1]; ray.origin.z = p[2]; ray.dir.x = d[0]; ray.dir.y = d[1]; ray.dir.z = d[2]; const first = world.castRay(ray, reach, true, R.QueryFilterFlags.EXCLUDE_SENSORS); if (!first) return null; const f = sim.partOf(first.collider); if (f !== o) return { t: first.timeOfImpact, o: f };
    const h = world.castRay(ray, reach, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, (c) => sim.partOf(c) !== o); return h ? { t: h.timeOfImpact, o: sim.partOf(h.collider) } : null;
  }
  const give = (o: Part, p: Vec3, f: Vec3) => { const F = len(f); if (F < 0.05) return; o.ext.push({ p, f, F, other: -3 }); if (!o.cl.anchored) o.body.addForceAtPoint({ x: f[0], y: f[1], z: f[2] }, { x: p[0], y: p[1], z: p[2] }, true); };      // (what is fixed to the ground feels it in its fixings: see `strain`)
  // ---- the shell of the building, as it was: whatever had weather on one side and a room on the other
  let shell: Leaf[] | null = null, cpi = 0;
  const cpe = (c: number, Cs: number) => (c < 0 ? -0.85 * c - Cs * (1 + c) * (1 + c) : -0.5 * c - Cs * (1 - c) * (1 - c));       // c: the face's outward direction against the wind's (-1 facing it, 0 along it, 1 turned away)
  function rooms(dt: number) {
    if (!shell || !shell.length) { cpi = 0; out.open = 0; return; } const alive = new Set(sim.objects); let S = 0, W = 0, A = 0, all = 0;
    for (const l of shell) { all += l.A; const gone = !alive.has(l.o) || len([l.o.wp[0] - l.home[0], l.o.wp[1] - l.home[1], l.o.wp[2] - l.home[2]]) > 0.35, a = gone ? l.A : (l.o as Block).broken ? 0.7 * l.A : 0; if (!a) continue; const u = w.vel(l.p), s = len(u); if (s < 1) continue; const c = dot(l.n, u) / s; S += a * a * cpe(c, 0.7); W += a * a; A += a; }
    const base = 0.02 * all; S += base * base * -0.15; W += base * base; const want = S / W; cpi += (want - cpi) * (1 - Math.exp(-dt / 0.12)); out.open = A / all; if (out.open > 0.5) cpi *= 0.9;
  }
  // In a room whose windows are whole the air stands still, however far off the next wall is: something loose with a building over it, upwind of it and on at least one more side.
  const ofBuilding = (c: RAPIER.Collider) => { const p = sim.partOf(c); return !!p && p.cl.parts.length > 12; };
  function indoors(c: Vec3, d: Vec3): boolean {
    const l = hyp2(d[0], d[2]); if (l < 1e-3) return false; const x = d[0] / l, z = d[2] / l, hit = (a: number, b: number, e: number, reach: number) => { ray.origin.x = c[0]; ray.origin.y = c[1]; ray.origin.z = c[2]; ray.dir.x = a; ray.dir.y = b; ray.dir.z = e; const first = world.castRay(ray, reach, true, R.QueryFilterFlags.EXCLUDE_SENSORS); if (!first) return false; return ofBuilding(first.collider) || !!world.castRay(ray, reach, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, ofBuilding); };
    return hit(0, 1, 0, 8) && hit(-x, 0, -z, 18) && (hit(z, 0, -x, 18) ? 1 : 0) + (hit(-z, 0, x, 18) ? 1 : 0) + (hit(x, 0, z, 18) ? 1 : 0) >= 2;
  }
  // ---- one part
  function look(o: Part, m: Memo, c: Vec3, ax: Vec3[], d: Vec3) {
    m.at = frameNo; m.epoch = epoch; m.p = [...o.wp]; m.d = d; const h = o.half, built = o.cl.parts.length > 12; if (!built) { m.lee = indoors(c, d) ? 0 : 1; if (!m.lee) return; } const leaf: { n: Vec3; p: Vec3; A: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, k = (i + 2) % 3, long = h[j] >= h[k] ? j : k, dA = 4 * h[j] * h[k] / 5; if (dA < 2e-4) continue; const see = [0, 0];
      for (const s of [0, 1]) for (let q = 0; q < 5; q++) {
        const sg = s ? 1 : -1, id = (2 * i + s) * 5 + q, n: Vec3 = [sg * ax[i][0], sg * ax[i][1], sg * ax[i][2]], a = FR[q] * h[long], p: Vec3 = [c[0] + n[0] * h[i] + ax[long][0] * a, c[1] + n[1] * h[i] + ax[long][1] * a, c[2] + n[2] * h[i] + ax[long][2] * a], st: Vec3 = [p[0] + n[0] * 0.02, p[1] + n[1] * 0.02, p[2] + n[2] * 0.02];
        if (st[1] < w.floor + 0.015) { m.see[id] = 0; continue; } const out1 = cast(o, st, n, 14); if (out1 && out1.t < 0.05) { m.see[id] = 0; continue; }
        const roofed = built && (n[1] < -0.3 ? true : !!cast(o, st, [0, 1, 0], 9)), room = built && !!out1 && roofed && (n[1] < -0.3 ? out1.t < 6 : true); m.see[id] = room ? 2 : 1; see[s] += room ? -1 : 1; if (room) continue;
        // sheltered by what stands upwind of it: the closer, and the bigger, the more
        const co = dot(n, d), up: Vec3 = [-d[0], -d[1], -d[2]]; let calm = 1; if (co < 0.6) { const g = cast(o, st, up, 11); if (g) { const b = g.o, size = b ? Math.max(0.3, 1.6 * Math.sqrt(b.half[0] * b.half[1] + b.half[1] * b.half[2] + b.half[0] * b.half[2])) : 1; calm = clamp((g.t / size - 0.4) / 6, 0.06, 1); } } m.calm[id] = calm;
        // how far behind the windward edge of this surface it is: the pull is strongest there
        let edge = 3; if (Math.abs(co) < 0.8) { const e = unit([d[0] - co * n[0], d[1] - co * n[1], d[2] - co * n[2]]); for (const x of [0.2, 0.5, 0.9, 1.5]) { if (!cast(null as unknown as Part, [p[0] - e[0] * x + n[0] * 0.12, p[1] - e[1] * x + n[1] * 0.12, p[2] - e[2] * x + n[2] * 0.12], [-n[0], -n[1], -n[2]], 0.4)) { edge = x; break; } } } m.edge[id] = edge;
      }
      if (see[0] * see[1] < 0 && dA * 5 > 0.15) { const s = see[1] > 0 ? 1 : -1; leaf.push({ n: [s * ax[i][0], s * ax[i][1], s * ax[i][2]], p: [...c], A: dA * 5 }); }
    }
    if (!shell || frameNo <= 2) { shell ??= []; const l = leaf.sort((x, y) => y.A - x.A)[0]; if (l && built && o.cl.anchored) shell.push({ o, ...l, home: [...o.wp] }); }
  }
  function load(o: Part, dt: number) {
    const q = o.wr, off = qrot(q, o.off), ax: Vec3[] = [qrot(q, [1, 0, 0]), qrot(q, [0, 1, 0]), qrot(q, [0, 0, 1])], c: Vec3 = [o.wp[0] + off[0], o.wp[1] + off[1], o.wp[2] + off[2]], h = o.half, lv = o.body.linvel(), av = o.body.angvel(), loose = !o.cl.anchored, single = o.cl.parts.length === 1; let m = memos.get(o);
    // ---- rubble, and anything small and loose
    if (single && loose && (isChunk(o) || Math.max(h[0], h[1], h[2]) < 0.4)) {
      const u = w.vel(c), rel: Vec3 = [u[0] - lv.x, u[1] - lv.y, u[2] - lv.z], s = len(rel); if (s < 0.5) return; const d = scaleTo(rel, 1 / s); if (!m) memos.set(o, (m = { at: -99, epoch: 0, p: [0, 0, 0], d, see: new Uint8Array(0), calm: new Float32Array(1).fill(1), edge: new Float32Array(0), over: 0, lee: 1 }));
      if (frameNo - m.at > 14 + (o.id % 9) || frameNo - m.at < 0) { m.at = frameNo; m.lee = indoors([c[0], c[1] + 0.02, c[2]], d) ? 0 : 1; const g = !m.lee ? null : cast(o, [c[0], c[1] + 0.02, c[2]], [-d[0], Math.max(0, -d[1]), -d[2]], 6); const size = g?.o ? Math.max(0.3, 1.6 * Math.sqrt(g.o.half[0] * g.o.half[1] + g.o.half[1] * g.o.half[2] + g.o.half[0] * g.o.half[2])) : 1; m.calm[0] = g ? clamp((g.t / size - 0.3) / 5, 0.04, 1) : 1; }
      if (!m.lee) return; const A = 4 * (h[1] * h[2] * Math.abs(dot(d, ax[0])) + h[0] * h[2] * Math.abs(dot(d, ax[1])) + h[0] * h[1] * Math.abs(dot(d, ax[2]))), k = 0.5 * RHO * 1.1 * A * s * m.calm[0], most = 0.5 * o.mass / dt, f: Vec3 = [Math.min(k, most) * rel[0], Math.min(k, most) * rel[1], Math.min(k, most) * rel[2]];
      // lying flat, the air passing over it lifts it a little (Wills, Lee and Wyatt 2002)
      if (Math.abs(lv.y) < 0.5 && c[1] < w.floor + 0.4) { const thin = h.indexOf(Math.min(...h)) as 0 | 1 | 2, up = Math.abs(ax[thin][1]); if (up > 0.8) f[1] += 0.3 * 0.5 * RHO * s * s * m.calm[0] * 4 * h[(thin + 1) % 3] * h[(thin + 2) % 3]; }
      if (o.cl.asleep && hyp2(f[0], f[2]) < 0.4 * (o.mass * G - f[1])) return; give(o, c, f); if (s > 0 && len([lv.x, lv.y, lv.z]) > 6) out.flying++; return;
    }
    const u0 = w.vel(c), s0 = len(u0); if (s0 < 1) return; const d0 = scaleTo(u0, 1 / s0); if (!m) memos.set(o, (m = { at: -99, epoch: -1, p: [1e9, 0, 0], d: d0, see: new Uint8Array(30), calm: new Float32Array(30), edge: new Float32Array(30), over: 0, lee: 1 }));
    const age = frameNo - m.at, shifted = Math.abs(o.wp[0] - m.p[0]) + Math.abs(o.wp[1] - m.p[1]) + Math.abs(o.wp[2] - m.p[2]) > 0.08; if (m.epoch < 0 || (age > 6 + (o.id % 7) && (shifted || m.epoch !== epoch || dot(m.d, d0) < 0.96)) || age > 150 + (o.id % 40)) look(o, m, c, ax, d0); if (!m.lee) return;
    const big = Math.max(h[0], h[1], h[2]) > 0.9, most = Math.max(h[0] * h[1], h[1] * h[2], h[0] * h[2]); let lift = 0;
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, k = (i + 2) % 3, long = h[j] >= h[k] ? j : k, dA = 4 * h[j] * h[k] / 5; if (dA < 2e-4) continue; const wide = big && h[j] * h[k] > 0.05 * most, thin = h[i] < 0.4, seen: (Vec3 | null)[] = [null, null, null, null, null];      // (the gust is looked up all along a big face that is out in it; both sides of something thin are in the same one, and in a room there is none)
      for (const s of [0, 1]) for (let e = 0; e < 5; e++) {
        const id = (2 * i + s) * 5 + e, see = m.see[id]; if (!see) continue; const sg = s ? 1 : -1, n: Vec3 = [sg * ax[i][0], sg * ax[i][1], sg * ax[i][2]], a = FR[e] * h[long], p: Vec3 = [c[0] + n[0] * h[i] + ax[long][0] * a, c[1] + n[1] * h[i] + ax[long][1] * a, c[2] + n[2] * h[i] + ax[long][2] * a];
        const u = wide && see === 1 ? (thin ? (seen[e] ??= w.vel(p)) : w.vel(p)) : u0, r: Vec3 = [p[0] - o.wp[0], p[1] - o.wp[1], p[2] - o.wp[2]], rel: Vec3 = [u[0] - lv.x - (av.y * r[2] - av.z * r[1]), u[1] - lv.y - (av.z * r[0] - av.x * r[2]), u[2] - lv.z - (av.x * r[1] - av.y * r[0])], U = len(rel); if (U < 0.3) continue; const q0 = 0.5 * RHO * U * U, fall = w.drop ? w.drop(p) : 0; let P: number;         // pressure on the face, above that of the still air far off
        if (see === 2) P = cpi * q0 - fall * 0.45;                                            // in a room: a little air always leaks out
        else { const Cs = o.cl.parts.length > 12 ? 0.62 + (big ? 0.55 : 0.95) * Math.exp(-m.edge[id] / 0.55) : 0.6, co = dot(n, rel) / U; const calm = m.calm[id]; P = (cpe(co, Cs) * calm - (co < -0.3 ? 0.45 * (1 - calm) : 0)) * q0 - fall;          // (in the wake of something else the air pulls on every side alike)
          if (o.cl.parts.length > 12 && !loose && n[1] > 0.25) lift += -P * n[1] * dA; }
        give(o, p, [-n[0] * P * dA, -n[1] * P * dA, -n[2] * P * dA]);
      }
    }
    out.peak = Math.max(out.peak, lift / Math.max(1e-3, 4 * Math.max(h[0] * h[1], h[1] * h[2], h[0] * h[2])));
    // what is laid over a roof comes off when the pull on it has beaten its weight and its nails for a tenth of a second
    if (lift > 0 && o.cl.anchored) { let hold = 0; for (const l of o.links) { const b = l.a === o ? l.b : l.a; if (b && b.mat !== o.mat) hold += l.Tcap; } if (hold > 0 && o.mat.brittle && lift > 0.87 * o.mass * G + hold) { if ((m.over += dt) > 0.1) { m.over = 0; sim.detach(o); } } else m.over = Math.max(0, m.over - dt); }
  }
  const scaleTo = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
  const out: Air = {
    cpi: 0, open: 0, flying: 0, peak: 0, push: 0,
    frame(dt) { const g = out.frames(dt); while (!g.next().done); },
    *frames(dt) {
      frameNo++; if (sim.links.length !== had || sim.objects.length !== last) { epoch++; had = sim.links.length; last = sim.objects.length; } out.flying = 0; rooms(dt); out.cpi = cpi;
      let rays = 0; for (const o of sim.objects) if (!o.held && !o.ghost && !(w.skip && o.ext.length && w.skip(o))) { load(o, dt); if (memos.get(o)?.at === frameNo && ++rays % 6 === 0) yield; } if (memos.size > sim.objects.length + 200) { const alive = new Set(sim.objects); memos.forEach((_, o) => { if (!alive.has(o)) memos.delete(o); }); }
    },
  };
  return out;
}
