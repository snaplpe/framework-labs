// From a lab scene to an engineering model.
//
// The lab knows a building as parts (each a kind, a place and a turn) and fixings (where two parts touch and are held together).
// The Analysis engine wants nodes, members, supports and loads. This file makes the second from the first, and says in plain
// words what it took in, what it left out and what it assumed (the report).
//
// What it does, in short:
//   * Bar-shaped structural parts (roles.ts) become frame members along their centre lines, with the section the lab gives them.
//   * Where two of them are fixed together they are joined rigidly. Each is joined at the point of its own centre line nearest
//     the fixing, and the gap between the two points is a stiff arm (a beam sitting on a post is joined half its depth above it).
//   * A part fixed to the ground, or standing on something that lies on the ground, is supported there.
//   * Floors, walls and roof panels are not analysed yet. Each is weight on what holds it up, and a member standing on one is
//     tied straight through it to the member underneath.
//   * Everything else that is fixed on is weight, passed down to whatever holds it until it reaches the frame or the ground.
//
// It reads the lab's data and changes nothing in it.

import { localAxes } from '../frame.ts';
import type { LineLoad, Material, MemberDef, Model, NodeDef, NodeLoad, PointLoad, Section, SupportDef, Vec3 } from '../model.ts';
import { solve } from '../solve.ts';
import { torsionConstant } from '../torsion.ts';
import { shearModulus } from './materials.ts';
import { roleOf, type LabCatalogue, type LabSection } from './roles.ts';

export interface LabPart { kind: string; pos: number[]; quat: { x: number; y: number; z: number; w: number }; L?: number; scale?: number[]; k?: { s: number; e: number }; broken?: boolean; piece?: unknown }
export interface LabLink { a: number; b: number; at: number[]; n: number[]; t: number[]; len: number; wide: number }      // b: -1 for the ground
export interface LabScene { parts: LabPart[]; links: LabLink[] }

export interface Options {
  mass?: number[];                  // the lab's own mass for each part, kg. Without it: density times size
  g?: number;                       // 9.81
  bases?: 'fixed' | 'pinned';       // how a member is held where it meets the ground: fixed unless said
}
export type PartRole = 'frame' | 'panel' | 'carried' | 'foundation' | 'not-held' | 'loose' | 'broken';
export interface Report {
  frame: number; panels: number; carried: number; foundations: number; notHeld: number; loose: number; broken: number;      // how many parts of each
  weight: { frame: number; onFrame: number; toGround: number; leftOut: number };      // N. frame: the members' own; onFrame: put on them by what they carry; toGround: reaches the ground without passing through the frame
  notes: string[];                  // what was assumed and what was left out, in plain words
}
export interface Converted {
  model: Model | null;              // null when the scene has nothing a frame analysis can take
  report: Report;
  parts: { role: PartRole; weight: number; members: { id: string; from: number; to: number }[] }[];      // one per lab part. members: the model's members made from it, with where each starts and ends along the part, m
}

const sub = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const along = (a: ArrayLike<number>, x: ArrayLike<number>, s: number): Vec3 => [a[0] + x[0] * s, a[1] + x[1] * s, a[2] + x[2] * s];
const unit = (v: ArrayLike<number>): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const turned = (q: LabPart['quat'], v: Vec3): Vec3 => { const tx = 2 * (q.y * v[2] - q.z * v[1]), ty = 2 * (q.z * v[0] - q.x * v[2]), tz = 2 * (q.x * v[1] - q.y * v[0]);
  return [v[0] + q.w * tx + q.y * tz - q.z * ty, v[1] + q.w * ty + q.z * tx - q.x * tz, v[2] + q.w * tz + q.x * ty - q.y * tx]; };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Info {
  role: PartRole; mass: number; links: { link: LabLink; other: number; n: Vec3 }[]; grounded: boolean;
  thick: number; size: number;      // the smallest and the largest way across it
  bar?: { a: Vec3; x: Vec3; y: Vec3; L: number; A: number; base: LabSection; scale: [number, number]; material: string; soft: number };      // bar-shaped parts: start, axis, the section's own "up", length, area
}

const made = new WeakMap<LabSection, Map<string, { section: Section; turn: number }>>();

/**
 * The engine's section for a lab section resized by sy and sz, and the turn of its axes. Where the lab's axes are not the section's
 * principal axes (an angle, a Z) the engine's axes are turned to them. Kept, because the torsion constant takes a moment to work out.
 */
function sectionOf(cat: LabCatalogue, base: LabSection, sy: number, sz: number): { section: Section; turn: number } {
  let mine = made.get(base);
  if (!mine) made.set(base, mine = new Map());
  const key = `${sy} ${sz}`, had = mine.get(key);
  if (had) return had;
  const s = cat.scaleSection(base, sy, sz), J = torsionConstant(s.outer, s.holes);
  const turn = s.Iyz === 0 ? 0 : 0.5 * Math.atan2(2 * s.Iyz, s.Izz - s.Iyy), c = Math.cos(turn), sn = Math.sin(turn);
  const got = { turn, section: { A: s.A, J,
    Iz: c * c * s.Izz + sn * sn * s.Iyy + 2 * sn * c * s.Iyz, Iy: sn * sn * s.Izz + c * c * s.Iyy - 2 * sn * c * s.Iyz,
    Asy: 1 / (c * c / s.Avy + sn * sn / s.Avz), Asz: 1 / (sn * sn / s.Avy + c * c / s.Avz) } };
  mine.set(key, got);
  return got;
}

export function fromLab(scene: LabScene, cat: LabCatalogue, options: Options = {}): Converted {
  const g = options.g ?? 9.81, bases = options.bases ?? 'fixed', DOWN: Vec3 = [0, -1, 0], notes: string[] = [];

  // ---- what each part is
  const info: Info[] = scene.parts.map((p, i): Info => {
    const M = cat.MEMBERS[p.kind], S = cat.SOLIDS[p.kind];
    if (M) {
      const L = p.L ?? M.L, scale: [number, number] = [p.scale?.[0] ?? 1, p.scale?.[1] ?? 1], sec = cat.scaleSection(M.section, scale[0], scale[1]), mat = cat.MATERIALS[M.material], x = turned(p.quat, [1, 0, 0]);
      const wide = [2 * sec.box[2], 2 * sec.box[3]];
      return { role: p.broken || p.piece ? 'broken' : roleOf(p.kind, cat).role, mass: options.mass?.[i] ?? mat.density * sec.A * L, links: [], grounded: false, thick: Math.min(...wide), size: Math.max(...wide),
        bar: { a: along(p.pos, x, -L / 2), x, y: turned(p.quat, [0, 1, 0]), L, A: sec.A, base: M.section, scale, material: M.material, soft: p.k?.e ?? 1 } };
    }
    if (S) {
      const d = S.dims.map((v, k) => v * (p.scale?.[k] ?? 1));
      return { role: p.broken || p.piece ? 'broken' : 'carried', mass: options.mass?.[i] ?? S.density * d[0] * d[1] * d[2] * (S.shape === 'cyl' ? Math.PI / 4 : 1), links: [], grounded: false, thick: Math.min(...d), size: Math.max(...d) };
    }
    throw new Error(`part ${i} is a "${p.kind}", which is not in the lab's catalogue`);
  });
  for (const l of scene.links) {
    const n = unit(l.n);
    info[l.a].links.push({ link: l, other: l.b, n });
    if (l.b >= 0) info[l.b].links.push({ link: l, other: l.a, n: [-n[0], -n[1], -n[2]] }); else info[l.a].grounded = true;
  }
  for (const f of info) {
    if (f.role === 'broken') continue;
    if (!f.links.length) f.role = 'loose';
    else if (f.role !== 'frame' && f.grounded) f.role = 'foundation';
  }

  // ---- the frame: which bars are in it, and where they are joined
  interface Point { part: number; s: number; at: Vec3 }
  let pts: Point[] = [], of: number[] = [], held = new Set<number>(), byPart = new Map<number, number[]>();
  const top = (k: number): number => { while (of[k] !== k) { of[k] = of[of[k]]; k = of[k]; } return k; };
  const join = (a: number, b: number) => { const ra = top(a), rb = top(b); if (ra !== rb) of[Math.max(ra, rb)] = Math.min(ra, rb); };      // the lowest point of a group speaks for it
  /** The point on bar i's centre line nearest to `where` (a point already there, if one is close by). */
  const pointOn = (i: number, where: ArrayLike<number>): number => {
    const b = info[i].bar!, snap = Math.min(Math.max(0.01, info[i].thick / 2), b.L / 10), mine = byPart.get(i)!;
    const s = clamp(dot(sub(where, b.a), b.x), 0, b.L);
    for (const k of mine) if (Math.abs(pts[k].s - s) <= snap) return k;
    pts.push({ part: i, s, at: along(b.a, b.x, s) }); of.push(pts.length - 1); mine.push(pts.length - 1);
    return pts.length - 1;
  };
  const isFrame = (i: number) => i >= 0 && info[i].role === 'frame';
  /** Bar m is fixed at `p` to q, which is not analysed. If q lies on the ground m is held there; otherwise m is tied to whatever frame member q is fixed to right behind that spot. */
  const through = (m: number, q: number, p: Vec3, seen: Set<number>, depth: number): void => {
    if (info[q].grounded) { held.add(pointOn(m, p)); return; }
    for (const e of info[q].links) {
      const s = e.other;
      if (s < 0 || s === m || seen.has(s)) continue;
      const t = unit(e.link.t), across = cross(e.n, t), d = sub(p, e.link.at), h = dot(d, e.n), reach = info[m].size / 2;
      if (Math.abs(dot(d, t)) > e.link.len / 2 + reach || Math.abs(dot(d, across)) > e.link.wide / 2 + reach || Math.abs(h) > 1.5 * info[q].thick + 0.01) continue;
      const behind: Vec3 = [p[0] - e.n[0] * h, p[1] - e.n[1] * h, p[2] - e.n[2] * h];
      if (isFrame(s)) join(pointOn(m, p), pointOn(s, behind));
      else if (depth < 3) through(m, s, behind, new Set([...seen, s]), depth + 1);
    }
  };
  for (;;) {
    pts = []; of = []; held = new Set(); byPart = new Map();
    info.forEach((f, i) => { if (f.role === 'frame') { byPart.set(i, []); pts.push({ part: i, s: 0, at: f.bar!.a }, { part: i, s: f.bar!.L, at: along(f.bar!.a, f.bar!.x, f.bar!.L) }); of.push(pts.length - 2, pts.length - 1); byPart.get(i)!.push(pts.length - 2, pts.length - 1); } });
    for (const l of scene.links) {
      const fa = isFrame(l.a), fb = isFrame(l.b), at = l.at as Vec3;
      if (l.b < 0) { if (fa) held.add(pointOn(l.a, at)); }
      else if (fa && fb) join(pointOn(l.a, at), pointOn(l.b, at));
      else if (fa) through(l.a, l.b, at, new Set([l.b]), 0);
      else if (fb) through(l.b, l.a, at, new Set([l.a]), 0);
    }
    // a bar is in the frame only if it is joined, through other bars, to somewhere the frame is held
    const group = new Map<number, number>(), g0 = (k: number): number => { let r = k; while (group.get(r) !== r) r = group.get(r)!; return r; };
    for (let k = 0; k < pts.length; k++) group.set(top(k), top(k));
    for (const mine of byPart.values()) for (const k of mine) { const a = g0(top(mine[0])), b = g0(top(k)); if (a !== b) group.set(b, a); }
    const firm = new Set([...held].map((k) => g0(top(k))));
    let dropped = 0;
    for (const [i, mine] of byPart) if (!firm.has(g0(top(mine[0])))) { info[i].role = 'not-held'; dropped++; }
    if (!dropped) break;
  }

  // ---- nodes and members
  const nodes: NodeDef[] = [], nodeOf = new Map<number, number>(), members: MemberDef[] = [], supports: SupportDef[] = [], nodeLoads: NodeLoad[] = [], lineLoads: LineLoad[] = [], pointLoads: PointLoad[] = [];
  const node = (k: number): number => { const r = top(k); let n = nodeOf.get(r); if (n === undefined) { n = nodes.length; nodes.push({ id: `N${n + 1}`, at: pts[r].at }); nodeOf.set(r, n); } return n; };
  const out: Converted['parts'] = info.map((f) => ({ role: f.role, weight: f.mass * g, members: [] }));
  /** For each frame part, its stretches in order: where each starts and ends, and the member made of it (or the node it is part of, inside a stiff joint). */
  interface Stretch { from: number; to: number; id?: string; node: number }
  const stretches = new Map<number, Stretch[]>();
  const onNode = (n: number, at: Vec3, W: number) => { const r = sub(at, nodes[n].at); nodeLoads.push({ node: nodes[n].id, force: [0, -W, 0], moment: cross(r, [0, -W, 0]) }); };
  let weightFrame = 0, softened = 0;
  for (const [i, mine] of byPart) {
    const f = info[i], b = f.bar!, spec = cat.MATERIALS[b.material], G = shearModulus(b.material, spec.E), { section, turn } = sectionOf(cat, b.base, b.scale[0], b.scale[1]);
    if (!G.decided) notes.push(`The shear stiffness of ${spec.name} is not in the engine's tables: the usual ratio for metals was used.`);
    if (b.soft < 1) softened++;
    const material: Material = { name: spec.name, E: spec.E * b.soft, G: G.G * b.soft, density: spec.density };
    const flat = localAxes(b.a, along(b.a, b.x, b.L)), roll = Math.atan2(dot(b.y, flat.z), dot(b.y, flat.y)) + turn;
    const order = [...mine].sort((p, q) => pts[p].s - pts[q].s), list: Stretch[] = [];
    weightFrame += spec.density * b.A * b.L * g;
    for (let k = 0; k + 1 < order.length; k++) {
      const p = pts[order[k]], q = pts[order[k + 1]], na = node(order[k]), nb = node(order[k + 1]);
      if (na === nb) { list.push({ from: p.s, to: q.s, node: na }); onNode(na, along(b.a, b.x, (p.s + q.s) / 2), spec.density * b.A * (q.s - p.s) * g); continue; }      // inside a stiff joint: nothing to analyse, only its weight
      const id = `${scene.parts[i].kind}-${i + 1}` + (order.length > 2 ? `.${k + 1}` : ''), oa = sub(p.at, nodes[na].at), ob = sub(q.at, nodes[nb].at), offset: MemberDef['offset'] = {};
      if (Math.hypot(...oa) > 1e-9) offset.from = oa;
      if (Math.hypot(...ob) > 1e-9) offset.to = ob;
      members.push({ id, from: nodes[na].id, to: nodes[nb].id, material, section, ...(Math.abs(roll) > 1e-12 ? { roll } : {}), ...(offset.from || offset.to ? { offset } : {}) });
      list.push({ from: p.s, to: q.s, id, node: na });
      out[i].members.push({ id, from: p.s, to: q.s });
    }
    stretches.set(i, list);
  }
  for (const n of new Set([...held].map(node))) supports.push({ node: nodes[n].id, fix: bases });

  // ---- weight: everything that is not a frame member hands its weight to what holds it up
  const carried = info.map((f) => (f.role === 'frame' ? 0 : f.mass * g)), weight = { frame: weightFrame, onFrame: 0, toGround: 0, leftOut: 0 };
  // Who can hold whom up. The frame, a foundation and the ground can hold anything; a panel can hold panels and fittings; a fitting
  // only other fittings (a floor does not rest on the light fixed beneath it, or on the glazing that stands under its edge).
  const rank = (i: number) => (i < 0 || info[i].role === 'frame' || info[i].role === 'foundation' ? 3 : info[i].role === 'panel' || info[i].role === 'not-held' ? 2 : 1);
  const beneath = (e: Info['links'][number]) => dot(e.n, DOWN) > 0.5;       // the other part is under this one
  // A part stands if it rests on the ground, the frame, a foundation, or on another part that stands (and may hold it). That tells a
  // floor resting on a wall, which stands on the floor below, from a light fixed under the floor, which stands on nothing.
  const stands = info.map((_, i) => rank(i) === 3);
  for (let more = true; more;) {
    more = false;
    info.forEach((f, q) => { if (!stands[q] && f.role !== 'loose' && f.links.some((e) => beneath(e) && (e.other < 0 || (stands[e.other] && rank(e.other) >= rank(q))))) { stands[q] = true; more = true; } });
  }
  // What does not stand hangs from something or is fixed to its side: each such part is held by parts that were held before it was,
  // counted in fixings out from the parts that stand.
  const turn = info.map((_, i) => (stands[i] ? 0 : Infinity)), queue = info.map((_, i) => i).filter((i) => stands[i]);
  for (let k = 0; k < queue.length; k++) for (const e of info[queue[k]].links) if (e.other >= 0 && turn[e.other] === Infinity) { turn[e.other] = turn[queue[k]] + 1; queue.push(e.other); }
  /** The fixings that hold part q up, each with its share of the weight by its size. A part that stands: the ones it rests on. Any other: the ones that fix it to parts held before it was. */
  const holders = (q: number): { e: Info['links'][number]; share: number }[] => {
    const these = info[q].links.filter((e) => (stands[q] ? beneath(e) && (e.other < 0 || (stands[e.other] && rank(e.other) >= rank(q))) : e.other >= 0 && turn[e.other] < turn[q]));
    const area = these.map((e) => e.link.len * e.link.wide), all = area.reduce((s, v) => s + v, 0);
    return these.map((e, k) => ({ e, share: all > 0 ? area[k] / all : 1 / these.length }));
  };
  type Bar = NonNullable<Info['bar']>;
  /** Where along bar b the fixing l sits: from, to. */
  const spanOf = (b: Bar, l: LabLink): [number, number] => {
    const t = unit(l.t), across = cross(unit(l.n), t), mid = dot(sub(l.at, b.a), b.x), reach = (Math.abs(dot(t, b.x)) * l.len + Math.abs(dot(across, b.x)) * l.wide) / 2;
    return [clamp(mid - reach, 0, b.L), clamp(mid + reach, 0, b.L)];
  };
  /** W newtons, spread evenly from lo to hi along a bar (all at one place if they are the same), put on the stretches it falls on. */
  const place = (list: Stretch[], lo: number, hi: number, W: number, lines: LineLoad[], points: PointLoad[], lump: (st: Stretch, s: number, W: number) => void) => {
    const spread = hi - lo > 1e-6;
    for (const st of list) {
      const a = spread ? Math.max(lo, st.from) : lo, z = spread ? Math.min(hi, st.to) : lo;
      if (spread ? z - a <= 1e-9 : a < st.from || a > st.to) continue;
      const share = spread ? W * (z - a) / (hi - lo) : W;
      if (st.id === undefined) lump(st, (a + z) / 2, share);
      else if (spread) lines.push({ member: st.id, a: a - st.from, b: z - st.from, w1: [0, -share / (z - a), 0] });
      else points.push({ member: st.id, a: a - st.from, force: [0, -W, 0] });
      if (!spread) break;
    }
  };
  /** W newtons from the fixing `l` onto frame part r: spread along as much of r as the fixing covers. */
  const putOn = (r: number, l: LabLink, W: number) => {
    const b = info[r].bar!, [lo, hi] = spanOf(b, l);
    weight.onFrame += W;
    place(stretches.get(r)!, lo, hi, W, lineLoads, pointLoads, (st, at, share) => onNode(st.node, along(b.a, b.x, at), share));
  };
  const waiting = info.map(() => 0), hold = info.map((f, q) => (f.role === 'frame' || f.role === 'loose' ? [] : holders(q)));
  hold.forEach((h) => { for (const { e } of h) if (e.other >= 0 && !isFrame(e.other)) waiting[e.other]++; });
  const ready = info.map((_, q) => q).filter((q) => !isFrame(q) && info[q].role !== 'loose' && waiting[q] === 0);
  const adrift: number[] = [];
  const arriving: { link: LabLink; W: number }[][] = info.map(() => []);        // what has been passed to each part, and through which fixing
  /**
   * A bar that is not analysed (a floor plank, a roof panel, a gutter) lying over two or more places that hold it up: how much of
   * what it weighs and carries goes to each holder. Worked out as engineers take loads down by hand: the bar as a continuous beam over
   * its supports. Null if it is held at one place only, or stands upright: then the holders share by the size of their fixings.
   */
  const takeDown = (q: number): number[] | null => {
    const b = info[q].bar;
    if (!b || Math.abs(dot(b.x, DOWN)) > 0.95) return null;
    const rests: { s: number; h: number; at: number }[] = [], tol = Math.max(0.001, b.L / 1000);
    hold[q].forEach(({ e }, h) => { const [lo, hi] = spanOf(b, e.link); if (hi - lo > 2 * info[q].thick) rests.push({ s: lo, h, at: -1 }, { s: hi, h, at: -1 }); else rests.push({ s: (lo + hi) / 2, h, at: -1 }); });      // a long bearing holds at both its ends
    // bearings closer together than the bar is deep are one support
    rests.sort((x, y) => x.s - y.s);
    const places: number[] = [];
    for (let k = 0, first = 0; k < rests.length; k++) {
      if (k > 0 && rests[k].s - rests[first].s > info[q].thick) first = k;
      if (first === k) places.push(rests[k].s < tol ? 0 : rests[k].s > b.L - tol ? b.L : rests[k].s);
      rests[k].at = places.length - 1;
    }
    const total = carried[q];
    for (let on = places.map(() => true); ;) {
      const used = places.filter((_, k) => on[k]);
      if (used.length < 2) return null;
      const at = [...new Set([0, b.L, ...used])].sort((x, y) => x - y), list: Stretch[] = [], lines: LineLoad[] = [], points: PointLoad[] = [];
      // how stiff it is makes no difference to how a uniform beam shares load between rigid supports
      const beam: Model = { nodes: at.map((v, k) => ({ id: `${k}`, at: [v, 0, 0] })), members: [], cases: [{ id: 'w', lineLoads: lines, pointLoads: points }],
        supports: at.map((v, k) => ({ node: `${k}`, fix: [...(k === 0 ? ['ux' as const] : []), ...(used.includes(v) ? ['uy' as const] : []), 'uz' as const, 'rx' as const, 'ry' as const] })) };
      for (let k = 0; k + 1 < at.length; k++) { beam.members.push({ id: `${k}`, from: `${k}`, to: `${k + 1}`, material: { E: 1, G: 1 }, section: { A: 1, Iz: 1, Iy: 1, J: 1 } }); list.push({ from: at[k], to: at[k + 1], id: `${k}`, node: -1 }); }
      place(list, 0, b.L, info[q].mass * g, lines, points, () => {});
      for (const a of arriving[q]) { const [lo, hi] = spanOf(b, a.link); place(list, lo, hi, a.W, lines, points, () => {}); }
      const R = solve(beam, { stations: 2 }).cases.w.reactions, up = places.map((v, k) => (on[k] ? R[`${at.indexOf(v)}`][1] : 0));
      // A bar lying over several supports is not held down by one of them: where the answer says it would lift off a support, that
      // support holds nothing and the others share. With only two left there is no choice: one of them then does hold it down.
      const lifts = up.reduce((worst, r, k) => (r < up[worst] ? k : worst), 0);
      if (used.length > 2 && up[lifts] < -1e-9 * Math.abs(total)) { on[lifts] = false; continue; }
      const out = hold[q].map(() => 0);
      places.forEach((_, k) => {       // each support's reaction, shared between the fixings that meet there by their size
        const here = rests.filter((r) => r.at === k), size = here.map((r) => hold[q][r.h].share / rests.filter((o) => o.h === r.h).length), all = size.reduce((t, v) => t + v, 0);
        here.forEach((r, n) => { out[r.h] += up[k] * (all > 0 ? size[n] / all : 1 / here.length); });
      });
      return out;
    }
  };
  for (let k = 0; k < ready.length; k++) {
    const q = ready[k];
    if (!hold[q].length) { adrift.push(q); continue; }            // fixed to nothing that can hold it
    const each = takeDown(q) ?? hold[q].map((h) => carried[q] * h.share);
    hold[q].forEach(({ e }, h) => {
      const W = each[h];
      if (W === 0) { if (e.other >= 0 && !isFrame(e.other) && --waiting[e.other] === 0) ready.push(e.other); return; }
      if (e.other < 0) weight.toGround += W;
      else if (isFrame(e.other)) putOn(e.other, e.link, W);
      else { carried[e.other] += W; arriving[e.other].push({ link: e.link, W }); if (--waiting[e.other] === 0) ready.push(e.other); }
    });
  }
  const count = (role: PartRole) => info.filter((f) => f.role === role).length;
  // left out: what stands loose, and what is fixed only to other things that nothing holds (with whatever had been passed to it)
  const loose = info.filter((f) => f.role === 'loose'), cut = info.filter((f, q) => adrift.includes(q) || (!isFrame(q) && f.role !== 'loose' && !ready.includes(q)));
  const looseWeight = loose.reduce((t, f) => t + f.mass * g, 0), cutWeight = info.reduce((t, f, q) => t + (cut.includes(f) ? carried[q] : 0), 0);
  weight.leftOut = looseWeight + cutWeight;
  cut.forEach((f) => { f.role = 'loose'; });

  // ---- the report
  const report: Report = { frame: count('frame'), panels: count('panel'), carried: count('carried'), foundations: count('foundation'), notHeld: count('not-held'), loose: loose.length + cut.length, broken: count('broken'), weight, notes };
  const kg = (N: number) => `${Math.round(N / g).toLocaleString('en')} kg`, s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (report.frame) notes.unshift(`${s(report.frame, 'part is', 'parts are')} analysed as a frame (beams, columns, posts), weighing ${kg(weight.frame)}. Where the lab has two of them fixed together they are joined rigidly, and fixings are taken to be strong enough: this analysis does not check them.`);
  else notes.push(report.panels || report.foundations ? 'There is nothing here for a frame analysis: the building is made of floors, walls and panels, which the engine cannot analyse until it has plate elements.' : 'There is nothing here for a frame analysis: no beams, columns or posts that are held up.');
  if (report.frame && !supports.length) notes.push('Nothing holds the frame: no part of it is fixed to the ground.');
  if (report.panels) notes.push(`${s(report.panels, 'floor, wall or roof panel is', 'floor, wall and roof panels are')} not analysed yet (that needs plate elements). Each counts as weight on whatever holds it up, and a member standing on one is tied straight through it to the member underneath. Panels do not yet stiffen the building sideways.`);
  if (report.foundations) notes.push(`${s(report.foundations, 'part lies', 'parts lie')} on the ground and ${report.foundations === 1 ? 'acts as a foundation' : 'act as foundations'}: what stands on ${report.foundations === 1 ? 'it' : 'them'} is held there${bases === 'fixed' ? ', unable to turn' : ', free to turn'}.`);
  if (report.carried) notes.push(`${s(report.carried, 'other part counts', 'other parts count')} as weight only (cladding, fittings, loads).`);
  if (report.notHeld) notes.push(`${s(report.notHeld, 'bar-shaped part is', 'bar-shaped parts are')} held up only by panels or fittings, which are not analysed yet, so the frame cannot include ${report.notHeld === 1 ? 'it' : 'them'}: ${report.notHeld === 1 ? 'it counts' : 'they count'} as weight.`);
  if (report.broken) notes.push(`${s(report.broken, 'broken part or fragment is', 'broken parts or fragments are')} not part of the frame: weight only.`);
  if (softened) notes.push(`${s(softened, 'member has', 'members have')} lost stiffness to heat, and ${softened === 1 ? 'is' : 'are'} analysed as soft as the lab has ${softened === 1 ? 'it' : 'them'}.`);
  if (loose.length) notes.push(`${s(loose.length, 'part stands', 'parts stand')} loose, fixed to nothing: left out (${kg(looseWeight)}).`);
  if (cut.length) notes.push(`${s(cut.length, 'part is', 'parts are')} fixed only to other parts that nothing holds up, with no way down to the frame or the ground: left out, with what ${cut.length === 1 ? 'it carries' : 'they carry'} (${kg(cutWeight)}).`);
  if (weight.onFrame) notes.push(`${kg(weight.onFrame)} of carried weight is put on the frame, each on the centre line of the member that holds it, spread along the length it is fixed over.`);
  if (weight.toGround) notes.push(`${kg(weight.toGround)} reaches the ground through parts that are not analysed (foundations, walls, floors on the ground).`);
  if (!options.mass) notes.push('Weights are worked out from size and density. For made-up units (windows, curtain wall) the lab\'s own figure can differ by a few percent.');

  info.forEach((f, i) => { out[i].role = f.role; });
  const model: Model | null = members.length ? { nodes, members, supports, cases: [{ id: 'weight', gravity: [0, -g, 0], ...(nodeLoads.length ? { nodeLoads } : {}), ...(pointLoads.length ? { pointLoads } : {}), ...(lineLoads.length ? { lineLoads } : {}) }] } : null;
  return { model, report, parts: out };
}
