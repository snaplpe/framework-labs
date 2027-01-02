// From a lab scene to an engineering model.
//
// The lab knows a building as parts (each a kind, a place and a turn) and fixings (where two parts touch and are held together).
// The Analysis engine wants nodes, members, plates, supports and loads. This file makes the second from the first, and says in
// plain words what it took in, what it left out and what it assumed (the report).
//
// What it does, in short:
//   * Bar-shaped structural parts (roles.ts) become frame members along their centre lines, with the section the lab gives them.
//   * Floor, wall and roof panels become plates: each panel is cut into a grid of them along its middle surface.
//   * Where two structural parts are fixed together they are joined rigidly, all along the fixing: at its ends, at points no more
//     than the mesh size apart (0.75 m), and at every node of a panel that falls on it.
//     A member is joined at the point of its own centre line nearest the fixing, across a stiff arm. A panel's middle surface is
//     carried on to the line where it meets the other panel's (a wall runs down to the middle of the floor it stands on).
//   * A part fixed to the ground, or standing on something that lies on the ground, is supported there.
//   * Everything else that is fixed on is weight, passed down to whatever holds it until it reaches the structure or the ground.
//
// It reads the lab's data and changes nothing in it.

import { localAxes } from '../frame.ts';
import type { LineLoad, Material, MemberDef, Model, NodeDef, NodeLoad, PlateDef, PointLoad, Section, SupportDef, Vec3 } from '../model.ts';
import { solve } from '../solve.ts';
import { torsionConstant } from '../torsion.ts';
import { poisson, shearModulus } from './materials.ts';
import { isConvex, meshOutline, tidyOutline, type Cut, type P } from './outline.ts';
import { CROSS_LAMINATED, LAYUPS, crossLaminated } from './timber.ts';
import { roleOf, type LabCatalogue, type LabSection } from './roles.ts';

export interface LabPart { kind: string; pos: number[]; quat: { x: number; y: number; z: number; w: number }; L?: number; scale?: number[]; k?: { s: number; e: number }; broken?: boolean; piece?: unknown }
export interface LabLink { a: number; b: number; at: number[]; n: number[]; t: number[]; len: number; wide: number }      // b: -1 for the ground
export interface LabScene { parts: LabPart[]; links: LabLink[] }

export interface Options {
  mass?: number[];                  // the lab's own mass for each part, kg. Without it: density times size
  g?: number;                       // 9.81
  bases?: 'fixed' | 'pinned';       // how the structure is held where it meets the ground: fixed unless said
  mesh?: number;                    // the largest a plate may be along a side, and how far apart a long fixing is joined, m: 0.75 unless said
}
export type PartRole = 'frame' | 'plate' | 'panel' | 'carried' | 'foundation' | 'not-held' | 'loose' | 'broken';
export interface Report {
  // How many parts of each. frame: bars analysed as members. plates: panels analysed as plates. panels: panels that cannot be analysed (an
  // odd shape, or held by nothing that is). loose: left out, fixed to nothing or only to other things that nothing holds.
  frame: number; plates: number; panels: number; carried: number; foundations: number; notHeld: number; loose: number; broken: number;
  timber: number;                   // how many of the panels analysed as plates are cross-laminated timber, taken as their layers (timber.ts)
  // N. structure: the members' and plates' own weight. carried: put on them by what they carry. toGround: reaches the ground without passing through the structure.
  weight: { structure: number; carried: number; toGround: number; leftOut: number };
  notes: string[];                  // what was assumed and what was left out, in plain words
}
export interface Converted {
  model: Model | null;              // null when the scene has nothing the engine can analyse
  report: Report;
  // One per lab part. members: the model's members made from it, with where each starts and ends along the part, m. plates: the model's plates made from it.
  parts: { role: PartRole; weight: number; members: { id: string; from: number; to: number }[]; plates: string[] }[];
}

const LINK = 1e12, TURN = 1e10;      // how stiff a link between two panels is: N/m, and N m/rad
/**
 * Two joints of a panel closer together than this are one place, and a fixing no longer than this is joined at its middle: metres.
 * It is a length of the building, about as much as a panel is thick, below which plates cannot tell two places apart. It does not
 * shrink with the mesh: if it did, the same building cut finer would be joined differently, and would be a different building.
 * Only a mesh coarser than five times this widens it (to a fifth of the mesh size), so that no plate comes out a sliver.
 */
const ONE_PLACE = 0.15;
const sub = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const neg = (a: Vec3): Vec3 => [-a[0], -a[1], -a[2]];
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
  // A panel that can be cut into plates: its middle, the two directions it spreads in and the one it is thin in, how far it reaches each
  // way from its middle, and its thickness: for stretching and weight (its area over its width), and for bending (from its second moment).
  // outline: for a flat panel that is not a rectangle (a gable), its corners in (u, v), anticlockwise. u and v are then the box around it.
  slab?: { o: Vec3; eu: Vec3; ev: Vec3; en: Vec3; u: [number, number]; v: [number, number]; t: number; tb: number; outline?: P[] };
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
  const g = options.g ?? 9.81, bases = options.bases ?? 'fixed', hmax = options.mesh ?? 0.75, DOWN: Vec3 = [0, -1, 0], notes: string[] = [];
  const near = Math.max(ONE_PLACE, hmax / 5);      // joints closer together than this are one
  if (!(hmax > 0 && Number.isFinite(hmax))) throw new RangeError('the mesh size has to be a length above nought');

  // ---- what each part is
  const info: Info[] = scene.parts.map((p, i): Info => {
    const M = cat.MEMBERS[p.kind], S = cat.SOLIDS[p.kind];
    if (M) {
      const L = p.L ?? M.L, scale: [number, number] = [p.scale?.[0] ?? 1, p.scale?.[1] ?? 1], sec = cat.scaleSection(M.section, scale[0], scale[1]), mat = cat.MATERIALS[M.material], x = turned(p.quat, [1, 0, 0]), y = turned(p.quat, [0, 1, 0]);
      const wide = [2 * sec.box[2], 2 * sec.box[3]], role: PartRole = p.broken || p.piece ? 'broken' : roleOf(p.kind, cat).role, thin = wide[0] <= wide[1] ? 0 : 1, across = 1 - thin;
      const f: Info = { role, mass: options.mass?.[i] ?? mat.density * sec.A * L, links: [], grounded: false, thick: Math.min(L, ...wide), size: Math.max(...wide),
        bar: { a: along(p.pos, x, -L / 2), x, y, L, A: sec.A, base: M.section, scale, material: M.material, soft: p.k?.e ?? 1 } };
      // A panel can be cut into plates if it is a flat sheet lying along its own length: wide and long compared with its depth, and solid or
      // cored. A folded sheet (corrugated, decking, piling) bends many times more stiffly along its folds than a flat plate of its metal,
      // and hardly at all across them: no one thickness stands for it.
      if (role !== 'panel') return f;
      if (wide[across] >= 1.5 * wide[thin] && L >= 1.5 * wide[thin]) {
        const z = cross(x, y), c = sec.box[across], h = sec.box[2 + across], t = sec.A / wide[across], tb = Math.cbrt(12 * (thin === 0 ? sec.Izz : sec.Iyy) / wide[across]);
        if (tb <= 2 * t) f.slab = { o: [p.pos[0], p.pos[1], p.pos[2]], eu: x, ev: across === 0 ? y : z, en: thin === 0 ? y : z, u: [-L / 2, L / 2], v: [c - h, c + h], t, tb };
      }
      // A panel can also be a flat shape lying across its own length: its "length" is its thickness and its section is its shape (a
      // gable: a triangle 140 mm "long"). That can be cut into plates if the shape has no dent and no hole (outline.ts).
      else if (1.5 * L <= Math.min(...wide)) {
        const outline = tidyOutline(sec.outer ?? []);
        if (!sec.holes?.length && isConvex(outline)) f.slab = { o: [p.pos[0], p.pos[1], p.pos[2]], eu: y, ev: cross(x, y), en: x, u: [sec.box[0] - sec.box[2], sec.box[0] + sec.box[2]], v: [sec.box[1] - sec.box[3], sec.box[1] + sec.box[3]], t: L, tb: L, outline };
      }
      return f;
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
    if (l.b >= 0) info[l.b].links.push({ link: l, other: l.a, n: neg(n) }); else info[l.a].grounded = true;
  }
  for (const f of info) {
    if (f.role === 'broken') continue;
    const S = f.slab, low = !S || Math.abs(S.eu[1]) * (S.u[1] - S.u[0]) + Math.abs(S.ev[1]) * (S.v[1] - S.v[0]) + Math.abs(S.en[1]) * S.t <= 0.6;
    if (!f.links.length) f.role = 'loose';
    else if (f.role !== 'frame' && f.grounded && low) f.role = 'foundation';        // something low lying on the ground (a slab, a plinth course): it holds what stands on it
    else if (f.role === 'panel' && S) f.role = 'plate';
  }

  // ---- the structure: which bars and panels are in it, and where they are joined
  interface Point { part: number; at: Vec3; s: number; u: number; v: number }      // on a bar: s along it. On a panel: u, v across it
  let pts: Point[] = [], of: number[] = [], held = new Set<number>(), byPart = new Map<number, number[]>();
  let onLink: [number, number][][] = [], madeFor: number[] = [], now = -1;      // for each fixing, the points of panels it is joined at, each with its panel; for each such point, the fixing it was last joined for; and the fixing being joined now
  const top = (k: number): number => { while (of[k] !== k) { of[k] = of[of[k]]; k = of[k]; } return k; };
  const join = (a: number, b: number) => { const ra = top(a), rb = top(b); if (ra !== rb) of[Math.max(ra, rb)] = Math.min(ra, rb); };      // the lowest point of a group speaks for it
  const isFrame = (i: number) => i >= 0 && info[i].role === 'frame', isPlate = (i: number) => i >= 0 && info[i].role === 'plate', inStructure = (i: number) => isFrame(i) || isPlate(i);
  /** The point on bar i's centre line nearest to `where` (a point already there, if one is close by). */
  const pointOnBar = (i: number, where: ArrayLike<number>): number => {
    const b = info[i].bar!, snap = Math.min(Math.max(0.01, info[i].thick / 2), b.L / 10), mine = byPart.get(i)!;
    const s = clamp(dot(sub(where, b.a), b.x), 0, b.L);
    for (const k of mine) if (Math.abs(pts[k].s - s) <= snap) return k;
    pts.push({ part: i, s, at: along(b.a, b.x, s), u: 0, v: 0 }); of.push(pts.length - 1); mine.push(pts.length - 1);
    return pts.length - 1;
  };
  /** The point of panel i's middle surface square under `at` (the one already there, if there is one). */
  const pointOnSlab = (i: number, at: Vec3): number => {
    const S = info[i].slab!, r = sub(at, S.o), u = dot(r, S.eu), v = dot(r, S.ev), mine = byPart.get(i)!;
    for (const k of mine) if (Math.abs(pts[k].u - u) < 1e-7 && Math.abs(pts[k].v - v) < 1e-7) return k;
    pts.push({ part: i, s: 0, at, u, v }); of.push(pts.length - 1); mine.push(pts.length - 1);
    return pts.length - 1;
  };
  /**
   * Where panel x is joined, for a fixing at `s` to part y. Two panels that meet at an angle are joined on the line where their middle
   * surfaces cross: the point of that line level with s. Otherwise (a bar, the ground, a panel lying in the same plane or flat against
   * this one, or two panels at so slight an angle that the line is further off than they are thick): square under s itself.
   */
  const meet = (x: number, y: number, s: Vec3): Vec3 => {
    if (!isPlate(y)) return s;
    const X = info[x].slab!, Y = info[y].slab!, d = cross(X.en, Y.en), rows = [X.en, Y.en, d], rhs = [dot(X.en, X.o), dot(Y.en, Y.o), dot(d, s)], det3 = (m: Vec3[]) => dot(m[0], cross(m[1], m[2])), D = det3(rows);
    const crossing = [0, 1, 2].map((c) => det3(rows.map((row, k) => row.map((v, j) => (j === c ? rhs[k] : v)) as Vec3)) / D) as Vec3;
    return Math.hypot(...sub(crossing, s)) <= info[x].thick + info[y].thick ? crossing : s;       // parallel panels have no crossing: what comes out is not a number, and not near
  };
  /** The point of part x (a bar or a panel) for a fixing at `s` to part y (-1: the ground, or something that lies on it). */
  const pointOf = (x: number, s: Vec3, y: number): number => (isPlate(x) ? pointOnSlab(x, meet(x, y, s)) : pointOnBar(x, s));
  /** Notes that point k of part x is one of the places the fixing being joined now is joined at. */
  const mark = (x: number, k: number): number => { if (isPlate(x)) { (onLink[now] ??= []).push([x, k]); madeFor[k] = now; } return k; };
  /** A fixing cut into equal pieces no longer or wider than the mesh size: the middle of each. This is where weight that comes through the fixing is put. */
  const stations = (l: LabLink): Vec3[] => {
    const t = unit(l.t), across = cross(unit(l.n), t), n = Math.max(1, Math.ceil(l.len / hmax - 1e-9)), m = Math.max(1, Math.ceil(l.wide / hmax - 1e-9)), at: Vec3[] = [];
    for (let k = 0; k < n; k++) for (let q = 0; q < m; q++) at.push(along(along(l.at, t, l.len * ((k + 0.5) / n - 0.5)), across, l.wide * ((q + 0.5) / m - 0.5)));
    return at;
  };
  /**
   * Where two parts are joined along one way of a fixing (its length, or its width), measured from its middle: at its two ends and at
   * each cut between its mesh-sized pieces, so that it is joined from end to end. One no longer than `near`, within which joints are
   * made one anyway, is joined at its middle. The pieces are never shorter than twice `near`, however fine the mesh: two joints of one
   * fixing must not come out as one place. Nodes that a finer mesh puts between them are joined as well, further on.
   */
  const cuts = (extent: number): number[] => {
    if (extent <= near + 1e-9) return [0];
    const n = Math.max(1, Math.min(Math.ceil(extent / hmax - 1e-9), Math.floor(extent / (2 * near) + 1e-9)));
    return Array.from({ length: n + 1 }, (_, k) => extent * (k / n - 0.5));
  };
  /** The places over a fixing where the two parts are joined: its middle if it joins two bars, otherwise from end to end of it both ways (see cuts). */
  const seam = (l: LabLink): Vec3[] => {
    if (!isPlate(l.a) && !isPlate(l.b)) return [l.at as Vec3];
    const t = unit(l.t), across = cross(unit(l.n), t), at: Vec3[] = [];
    for (const a of cuts(l.len)) for (const b of cuts(l.wide)) at.push(along(along(l.at, t, a), across, b));
    return at;
  };
  /**
   * Part m of the structure is fixed at `p` to q, which is not analysed; `towards` points from q to m. If q lies on the ground m is held
   * there. Otherwise m is tied to whatever part of the structure q is fixed to on its other side, right behind that spot.
   */
  const through = (m: number, q: number, p: Vec3, towards: Vec3, seen: Set<number>, depth: number): void => {
    if (info[q].grounded) { held.add(mark(m, pointOf(m, p, -1))); return; }
    for (const e of info[q].links) {
      const s = e.other;
      if (s < 0 || s === m || seen.has(s) || dot(e.n, towards) > -0.5) continue;      // only what is on the far side of q from m
      const t = unit(e.link.t), across = cross(e.n, t), d = sub(p, e.link.at), h = dot(d, e.n), reach = (info[m].slab ? info[m].thick : info[m].size) / 2;
      if (Math.abs(dot(d, t)) > e.link.len / 2 + reach || Math.abs(dot(d, across)) > e.link.wide / 2 + reach || Math.abs(h) > 1.5 * info[q].thick + 0.01) continue;
      const behind: Vec3 = [p[0] - e.n[0] * h, p[1] - e.n[1] * h, p[2] - e.n[2] * h];
      if (inStructure(s)) join(mark(m, pointOf(m, p, s)), pointOf(s, behind, m));
      else if (depth < 3) through(m, s, behind, neg(e.n), new Set([...seen, s]), depth + 1);
    }
  };
  /**
   * Joins part x, at `s`, to what fixing `li` fixes it to: part y, which lies the way `n` points from x (-1: the ground). If y is not
   * analysed, x is held or tied through it, from the place on the fixing's own face that is square to s.
   */
  const fixAt = (li: number, x: number, y: number, s: Vec3, n: Vec3): void => {
    now = li;
    if (y < 0) held.add(mark(x, pointOf(x, s, -1)));
    else if (inStructure(y)) join(mark(x, pointOf(x, s, y)), mark(y, pointOf(y, s, x)));
    else through(x, y, along(s, n, dot(sub(scene.links[li].at, s), n)), neg(n), new Set([y]), 0);
  };
  for (;;) {
    pts = []; of = []; held = new Set(); byPart = new Map(); onLink = []; madeFor = [];
    info.forEach((f, i) => {
      if (f.role === 'frame') { byPart.set(i, []); pts.push({ part: i, s: 0, at: f.bar!.a, u: 0, v: 0 }, { part: i, s: f.bar!.L, at: along(f.bar!.a, f.bar!.x, f.bar!.L), u: 0, v: 0 }); of.push(pts.length - 2, pts.length - 1); byPart.get(i)!.push(pts.length - 2, pts.length - 1); }
      else if (f.role === 'plate') byPart.set(i, []);
    });
    scene.links.forEach((l, li) => {
      if (inStructure(l.a)) for (const s of seam(l)) fixAt(li, l.a, l.b, s, unit(l.n));
      else if (inStructure(l.b)) for (const s of seam(l)) fixAt(li, l.b, l.a, s, neg(unit(l.n)));
    });
    // a part is in the structure only if it is joined, through other parts of it, to somewhere the structure is held
    const group = new Map<number, number>(), g0 = (k: number): number => { let r = k; while (group.get(r) !== r) r = group.get(r)!; return r; };
    for (let k = 0; k < pts.length; k++) group.set(top(k), top(k));
    for (const mine of byPart.values()) for (const k of mine) { const a = g0(top(mine[0])), b = g0(top(k)); if (a !== b) group.set(b, a); }
    const firm = new Set([...held].map((k) => g0(top(k))));
    let dropped = 0;
    for (const [i, mine] of byPart) if (!mine.length || !firm.has(g0(top(mine[0])))) { info[i].role = info[i].role === 'plate' ? 'panel' : 'not-held'; dropped++; }
    if (!dropped) break;
  }

  // ---- each panel's grid: a line through every place it is joined. Lines closer together than `near` are made one,
  // and joints of one panel that land on the same crossing of its grid are one joint.
  interface Grid { U: number[]; V: number[]; node: number[]; cut?: Cut }       // cut: for a panel that is not a rectangle, its nodes and plates (there are no lines then)
  /**
   * The lines of a grid one way, and which of them a joint at `v` is on. Joints within `w` of each other share a line, drawn where most of
   * them are, and no two lines are closer than half of `w`. An edge of the panel is a line too, unless a line through a joint runs within
   * `w` of it: then the panel ends at that line instead (cut back, or carried on, to where it is joined). Gaps are cut down to the mesh size.
   */
  const linesOf = (edge: [number, number], joined: number[], w: number): { lines: number[]; on: (v: number) => number } => {
    const sorted = [...joined].sort((a, b) => a - b), kept: { from: number; line: number }[] = [];
    for (let k = 0; k < sorted.length;) {
      const from = sorted[k], choice = { low: from, high: from, most: 0 };
      let end = k;
      while (end < sorted.length && sorted[end] <= from + w) {
        let run = end;
        while (run < sorted.length && sorted[run] - sorted[end] < 1e-7) run++;
        if (run - end > choice.most) { choice.most = run - end; choice.low = sorted[end]; }
        if (run - end >= choice.most) choice.high = sorted[end];
        end = run;
      }
      // where as many joints sit at two places, the lower; in the last group the higher, so that a joint right at the far edge stays there
      const line = end === sorted.length ? choice.high : choice.low, before = kept[kept.length - 1];
      if (!before || line - before.line >= w / 2) kept.push({ from, line });       // a line that comes out less than half of w after the last one is not drawn: its joints go on that one
      k = end;
    }
    const at = kept.map((group) => group.line), coarse = [...at, ...edge.filter((e) => !at.some((v) => Math.abs(v - e) <= w))].sort((a, b) => a - b), lines = [coarse[0]];
    for (let k = 1; k < coarse.length; k++) {
      const parts = Math.max(1, Math.ceil((coarse[k] - coarse[k - 1]) / hmax - 1e-9));
      for (let q = 1; q <= parts; q++) lines.push(q === parts ? coarse[k] : coarse[k - 1] + (coarse[k] - coarse[k - 1]) * q / parts);
    }
    return { lines, on: (v) => { let k = kept.length - 1; while (v < kept[k].from) k--; return lines.indexOf(at[k]); } };
  };
  const grids = new Map<number, Grid>(), cellOf: number[] = [], lineAt: [number, number][] = [], fixings = pts.length;      // fixings: the points from here on are nodes joined further on, not joints of the fixings themselves       // for each point of a panel: the crossing of its grid it is on, and the two lines that cross there
  /** Cuts a panel that is not a rectangle from its middle to the middle of each side, with a node on a side wherever it is joined there (outline.ts). */
  const cutUp = (i: number): void => {
    const mine = byPart.get(i)!, O = info[i].slab!.outline!, shortest = Math.min(...O.map((a, k) => Math.hypot(O[(k + 1) % O.length][0] - a[0], O[(k + 1) % O.length][1] - a[1])));
    const cut = meshOutline(O, hmax, mine.map((k): P => [pts[k].u, pts[k].v]), Math.min(near, shortest / 4), { from: mine.filter((k) => k < fixings).length, w: hmax / 5 }), first = new Map<number, number>();
    mine.forEach((k, q) => { const cell = cut.on[q], before = first.get(cell); cellOf[k] = cell; if (before === undefined) first.set(cell, k); else join(k, before); });
    grids.set(i, { U: [], V: [], node: new Array<number>(cut.at.length).fill(-1), cut });
  };
  /** Puts each point of a rectangular panel on the crossing of its two lines. Points of one panel on the same crossing are one joint. */
  const settle = (i: number): void => {
    const G = grids.get(i)!, iu = new Map(G.U.map((v, q) => [v, q])), iv = new Map(G.V.map((v, q) => [v, q])), first = new Map<number, number>();
    for (const k of byPart.get(i)!) { const cell = iu.get(lineAt[k][0])! * G.V.length + iv.get(lineAt[k][1])!, before = first.get(cell); cellOf[k] = cell; if (before === undefined) first.set(cell, k); else join(k, before); }
    G.node = new Array<number>(G.U.length * G.V.length).fill(-1);
  };
  for (const [i, mine] of byPart) {
    if (!isPlate(i)) continue;
    if (info[i].slab!.outline) { cutUp(i); continue; }
    const S = info[i].slab!, w = Math.min(near, (S.u[1] - S.u[0]) / 4, (S.v[1] - S.v[0]) / 4), gu = linesOf(S.u, mine.map((k) => pts[k].u), w), gv = linesOf(S.v, mine.map((k) => pts[k].v), w);
    for (const k of mine) lineAt[k] = [gu.lines[gu.on(pts[k].u)], gv.lines[gv.on(pts[k].v)]];
    grids.set(i, { U: gu.lines, V: gv.lines, node: [] });
    settle(i);
  }
  const gridAt = (i: number, cell: number): Vec3 => { const S = info[i].slab!, G = grids.get(i)!, [u, v] = G.cut ? G.cut.at[cell] : [G.U[Math.floor(cell / G.V.length)], G.V[cell % G.V.length]]; return [S.o[0] + S.eu[0] * u + S.ev[0] * v, S.o[1] + S.eu[1] * u + S.ev[1] * v, S.o[2] + S.eu[2] * u + S.ev[2] * v]; };

  // ---- a fixing joins two parts all along it. So far it is joined at its own joints; but a line of a panel's grid that was drawn through
  // some other joint can cross it between two of those, and the node there would be left loose: the seam would gape at it. Every node
  // of a panel that lies on a fixing is joined across it, as the fixing's own joints are: to the other part, which for a panel gives that
  // one a line through the place too (or uses a line it has within the distance at which joints are made one), and so on until nothing
  // is left loose. Lines are only ever added, never moved, and none is added within a fifth of the mesh size of another: so this ends.
  // (A fifth of the mesh size, not `near`: these are nodes of the mesh, which may be closer together than two joints can be.)
  // Only for a fixing that runs along the lines of the panel (the corners of the block of crossings its joints span are joints of it): a
  // bar lying slantwise across a floor is joined where it is fixed and nowhere else. A panel that is not a rectangle has no lines: there
  // it is the nodes on each of its sides between the two outermost joints the fixing has on that side. Joined, such a node becomes a
  // place the panel has to have a node, and the panel is cut again.
  /**
   * The line of `lines` that a node joined at v goes on. If the joints of its fixing are all on one line this way (`theirs`), that
   * one: the fixing runs along it, and a joint that was moved onto a line shared with others is followed there. Otherwise the nearest
   * line, if that is within a fifth of the mesh size; otherwise one of its own, drawn through it.
   */
  const lineFor = (lines: number[], v: number, theirs: Set<number>): number => {
    const [only] = theirs;
    if (theirs.size === 1) return only;
    const nearest = lines.reduce((best, q) => (Math.abs(q - v) < Math.abs(best - v) ? q : best));
    if (Math.abs(nearest - v) <= hmax / 5) return nearest;
    lines.push(v); lines.sort((a, b) => a - b);
    return v;
  };
  const tied = new Set<string>();
  for (let from = pts.length, more = true; more; from = pts.length) {
    more = false;
    scene.links.forEach((l, li) => {
      const n = unit(l.n);
      for (const [x, y, towards] of [[l.a, l.b, n], [l.b, l.a, neg(n)]] as [number, number, Vec3][]) {
        if (!isPlate(x)) continue;
        const G = grids.get(x)!, nv = G.V.length, here = (onLink[li] ?? []).filter(([i, k]) => i === x && k < from).map(([, k]) => cellOf[k]);
        if (!here.length) continue;
        const at = new Set(here), loose: number[] = [];
        if (G.cut) {
          const P = G.cut.at, O = info[x].slab!.outline!;
          O.forEach((a, q) => {
            const b = O[(q + 1) % O.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
            /** How far node c is along this side, if it is on it. */
            const alongSide = (c: number): number => { const d = [P[c][0] - a[0], P[c][1] - a[1]], t = d[0] * e[0] + d[1] * e[1]; return Math.abs(d[0] * e[1] - d[1] * e[0]) < 1e-7 ? t : NaN; };
            const joints = [...at].map(alongSide).filter((t) => !Number.isNaN(t)), first = Math.min(...joints), last = Math.max(...joints);
            P.forEach((_, c) => { const t = alongSide(c); if (t > first && t < last) loose.push(c); });
          });
        } else {
          const us = here.map((c) => Math.floor(c / nv)), vs = here.map((c) => c % nv), u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
          if ([u0 * nv + v0, u0 * nv + v1, u1 * nv + v0, u1 * nv + v1].every((c) => at.has(c))) for (let a = u0; a <= u1; a++) for (let b = v0; b <= v1; b++) loose.push(a * nv + b);
        }
        for (const c of loose) {
          const [u, v] = G.cut ? G.cut.at[c] : [G.U[Math.floor(c / nv)], G.V[c % nv]], key = `${li} ${x} ${u} ${v}`;
          if (at.has(c) || tied.has(key)) continue;
          tied.add(key); more = true;
          fixAt(li, x, y, gridAt(x, c), towards);
        }
      }
    });
    const touched = new Set<number>();
    for (let k = from; k < pts.length; k++) {
      const i = pts[k].part, G = grids.get(i);
      if (!G) continue;
      touched.add(i);
      if (G.cut) continue;
      const theirs = (way: 0 | 1) => new Set((onLink[madeFor[k]] ?? []).filter(([p, q]) => p === i && q < from).map(([, q]) => lineAt[q][way]));
      lineAt[k] = [lineFor(G.U, pts[k].u, theirs(0)), lineFor(G.V, pts[k].v, theirs(1))];
    }
    for (const i of touched) (grids.get(i)!.cut ? cutUp : settle)(i);
  }

  // ---- nodes: one where the panels of a joint meet, with the bars of the joint on stiff arms from it
  const nodes: NodeDef[] = [], members: MemberDef[] = [], plates: PlateDef[] = [], supports: SupportDef[] = [], nodeLoads: NodeLoad[] = [], lineLoads: LineLoad[] = [], pointLoads: PointLoad[] = [];
  const newNode = (at: Vec3): number => { nodes.push({ id: `N${nodes.length + 1}`, at }); return nodes.length - 1; };
  const nodeOf = new Int32Array(pts.length).fill(-1), joints = new Map<number, number[]>();
  pts.forEach((_, k) => { const r = top(k); if (!joints.has(r)) joints.set(r, []); joints.get(r)!.push(k); });
  let ties = 0;
  for (const list of joints.values()) {
    const places: { at: Vec3; node: number }[] = [];
    for (const k of list) {
      const i = pts[k].part;
      if (!isPlate(i)) continue;
      const G = grids.get(i)!, cell = cellOf[k];
      if (G.node[cell] < 0) {
        const at = gridAt(i, cell);
        let here = places.find((q) => Math.hypot(...sub(q.at, at)) < 1e-7);
        if (!here) { here = { at, node: newNode(at) }; places.push(here); }
        G.node[cell] = here.node;
      }
      nodeOf[k] = G.node[cell];
    }
    // Panels that are joined but do not meet in one place (fixed face to face, either side of a beam, or moved onto their own grids): a short
    // link between their nodes. However short it is, it resists being stretched or slid by LINK newtons a metre, and being bent or twisted by
    // TURN newton metres a radian: hundreds of times what the parts it joins can.
    for (let q = 1; q < places.length; q++) {
      const d = Math.hypot(...sub(places[q].at, places[0].at)), area = LINK * d, second = TURN * d;       // of a material with E = G = 1
      members.push({ id: `link-${++ties}`, from: nodes[places[0].node].id, to: nodes[places[q].node].id, material: { name: 'stiff link', E: 1, G: 1, density: 0 }, section: { A: area, Asy: area, Asz: area, Iz: second, Iy: second, J: second } });
    }
    const main = places.length ? places[0].node : newNode(pts[list[0]].at);
    for (const k of list) if (!isPlate(pts[k].part)) nodeOf[k] = main;
  }
  const out: Converted['parts'] = info.map((f) => ({ role: f.role, weight: f.mass * g, members: [], plates: [] }));

  // ---- members
  /** For each frame part, its stretches in order: where each starts and ends, and the member made of it (or the node it is part of, inside a stiff joint). */
  interface Stretch { from: number; to: number; id?: string; node: number }
  const stretches = new Map<number, Stretch[]>();
  const onNode = (n: number, at: Vec3, W: number) => { const r = sub(at, nodes[n].at); nodeLoads.push({ node: nodes[n].id, force: [0, -W, 0], moment: cross(r, [0, -W, 0]) }); };
  let ownWeight = 0, softened = 0;
  const materialOf = (name: string, soft: number): { material: Material; spec: LabCatalogue['MATERIALS'][string] } => {
    const spec = cat.MATERIALS[name], G = shearModulus(name, spec.E);
    if (!G.decided) { const note = `The shear stiffness of ${spec.name} is not in the engine's tables: the usual ratio for metals was used.`; if (!notes.includes(note)) notes.push(note); }
    if (soft < 1) softened++;
    return { spec, material: { name: spec.name, E: spec.E * soft, G: G.G * soft, density: spec.density } };
  };
  for (const [i, mine] of byPart) {
    if (!isFrame(i)) continue;
    const f = info[i], b = f.bar!, { material, spec } = materialOf(b.material, b.soft), { section, turn } = sectionOf(cat, b.base, b.scale[0], b.scale[1]);
    const flat = localAxes(b.a, along(b.a, b.x, b.L)), roll = Math.atan2(dot(b.y, flat.z), dot(b.y, flat.y)) + turn;
    const order = [...mine].sort((p, q) => pts[p].s - pts[q].s), list: Stretch[] = [];
    ownWeight += spec.density * b.A * b.L * g;
    for (let k = 0; k + 1 < order.length; k++) {
      const p = pts[order[k]], q = pts[order[k + 1]], na = nodeOf[order[k]], nb = nodeOf[order[k + 1]];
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

  // ---- plates: each panel cut along the lines of its grid
  let laminated = 0, shaped = 0;
  for (const [i, G] of grids) {
    const f = info[i], S = f.slab!, nu = G.U.length, nv = G.V.length, { material } = materialOf(f.bar!.material, f.bar!.soft);
    const area = S.outline ? S.outline.reduce((t, a, k) => t + (a[0] * S.outline![(k + 1) % S.outline!.length][1] - S.outline![(k + 1) % S.outline!.length][0] * a[1]) / 2, 0) : (G.U[nu - 1] - G.U[0]) * (G.V[nv - 1] - G.V[0]);
    // together the plates weigh what the lab says the panel weighs (its middle surface is a little larger than the panel where it was carried on to a joint)
    const plateMaterial: Material = { ...material, nu: poisson(f.bar!.material), density: f.mass / (S.t * area) };
    // what the plates bend and stretch as: cross-laminated timber as its layers, outer boards along the panel's length (timber.ts);
    // a cored panel as thicker in bending than in stretching; anything else as its material, the same every way
    const cored = Math.abs(S.tb - S.t) > 1e-9 * S.t, timber = !cored && CROSS_LAMINATED.has(f.bar!.material);
    const built: Partial<PlateDef> = timber ? { layers: crossLaminated(S.t, material.E, material.G), along: S.eu } : cored ? { bendingThickness: S.tb } : {};
    if (timber) laminated++;
    ownWeight += f.mass * g;
    for (let cell = 0; cell < G.node.length; cell++) if (G.node[cell] < 0) G.node[cell] = newNode(gridAt(i, cell));
    if (G.cut) { shaped++;
      G.cut.quads.forEach((q, k) => { const id = `${scene.parts[i].kind}-${i + 1}.${k + 1}`; plates.push({ id, nodes: q.map((cell) => nodes[G.node[cell]].id) as PlateDef['nodes'], material: plateMaterial, thickness: S.t, ...built }); out[i].plates.push(id); });
      continue; }
    for (let a = 0; a + 1 < nu; a++) for (let b = 0; b + 1 < nv; b++) {
      const id = `${scene.parts[i].kind}-${i + 1}.${a + 1}.${b + 1}`, corner = (p: number, q: number) => nodes[G.node[p * nv + q]].id;
      plates.push({ id, nodes: [corner(a, b), corner(a + 1, b), corner(a + 1, b + 1), corner(a, b + 1)], material: plateMaterial, thickness: S.t, ...built });
      out[i].plates.push(id);
    }
  }
  for (const n of new Set([...held].map((k) => nodeOf[k]))) supports.push({ node: nodes[n].id, fix: bases });

  // ---- weight: everything that is not part of the structure hands its weight to what holds it up
  const carried = info.map((f) => f.mass * g), weight = { structure: ownWeight, carried: 0, toGround: 0, leftOut: 0 };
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
  /**
   * A load at (u, v) on a panel, shared among the corners of the plate it falls on by how near each is, so that together the shares
   * act at that place: the grid crossings it goes to, each with its share. A place beyond the panel's edge counts as on the edge.
   */
  const sharesOn = (G: Grid, u: number, v: number): [number, number][] => {
    if (G.cut) {
      // not a rectangle: find the plate the place is in, and where in it (stepping, as the plate's sides are straight)
      for (const q of G.cut.quads) {
        const c = q.map((cell) => G.cut!.at[cell]);
        let xi = 0, eta = 0;
        const N = () => [(1 - xi) * (1 - eta) / 4, (1 + xi) * (1 - eta) / 4, (1 + xi) * (1 + eta) / 4, (1 - xi) * (1 + eta) / 4];
        for (let step = 0; step < 12; step++) {
          const n = N(), dxi = [-(1 - eta) / 4, (1 - eta) / 4, (1 + eta) / 4, -(1 + eta) / 4], deta = [-(1 - xi) / 4, -(1 + xi) / 4, (1 + xi) / 4, (1 - xi) / 4];
          const f = [0, 1].map((k) => c.reduce((t, p, i) => t + n[i] * p[k], 0) - (k ? v : u)), a = [0, 1].map((k) => c.reduce((t, p, i) => t + dxi[i] * p[k], 0)), b = [0, 1].map((k) => c.reduce((t, p, i) => t + deta[i] * p[k], 0)), det = a[0] * b[1] - b[0] * a[1];
          xi -= (b[1] * f[0] - b[0] * f[1]) / det; eta -= (-a[1] * f[0] + a[0] * f[1]) / det;
        }
        if (Math.abs(xi) <= 1 + 1e-9 && Math.abs(eta) <= 1 + 1e-9) return N().map((w, i): [number, number] => [q[i], w]).filter(([, w]) => Math.abs(w) > 1e-12);
      }
      return [[G.cut.at.reduce((best, q, k) => (Math.hypot(q[0] - u, q[1] - v) < Math.hypot(G.cut!.at[best][0] - u, G.cut!.at[best][1] - v) ? k : best), 0), 1]];      // on no plate: the nearest node has it all
    }
    // between which two lines each way, and how far from the first to the second
    const between = (lines: number[], x: number): [number, number] => { const at = clamp(x, lines[0], lines[lines.length - 1]); let k = 0; while (k + 2 < lines.length && at > lines[k + 1]) k++; return [k, (at - lines[k]) / (lines[k + 1] - lines[k])]; };
    const [a, s] = between(G.U, u), [b, r] = between(G.V, v), nv = G.V.length;
    return ([[a * nv + b, (1 - s) * (1 - r)], [(a + 1) * nv + b, s * (1 - r)], [(a + 1) * nv + b + 1, s * r], [a * nv + b + 1, (1 - s) * r]] as [number, number][]).filter(([, w]) => w > 1e-12);
  };
  const onPlates = new Map<string, number>();       // node -> the weight put on it through panels, N
  /** W newtons from the fixing `l` onto part r of the structure: spread along as much of a member as the fixing covers, or shared among the corners of the plates of a panel that the fixing lies on. */
  const putOn = (r: number, l: LabLink, W: number) => {
    weight.carried += W;
    if (isPlate(r)) {
      const S = info[r].slab!, G = grids.get(r)!, at = stations(l);
      for (const p of at) { const d = sub(p, S.o); for (const [cell, share] of sharesOn(G, dot(d, S.eu), dot(d, S.ev))) { const id = nodes[G.node[cell]].id; onPlates.set(id, (onPlates.get(id) ?? 0) + W / at.length * share); } }
      return;
    }
    const b = info[r].bar!, [lo, hi] = spanOf(b, l);
    place(stretches.get(r)!, lo, hi, W, lineLoads, pointLoads, (st, at, share) => onNode(st.node, along(b.a, b.x, at), share));
  };
  const waiting = info.map(() => 0), hold = info.map((f, q) => (inStructure(q) || f.role === 'loose' ? [] : holders(q)));
  hold.forEach((h) => { for (const { e } of h) if (e.other >= 0 && !inStructure(e.other)) waiting[e.other]++; });
  const ready = info.map((_, q) => q).filter((q) => !inStructure(q) && info[q].role !== 'loose' && waiting[q] === 0);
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
      if (W === 0) { if (e.other >= 0 && !inStructure(e.other) && --waiting[e.other] === 0) ready.push(e.other); return; }
      if (e.other < 0) weight.toGround += W;
      else if (inStructure(e.other)) putOn(e.other, e.link, W);
      else { carried[e.other] += W; arriving[e.other].push({ link: e.link, W }); if (--waiting[e.other] === 0) ready.push(e.other); }
    });
  }
  const count = (role: PartRole) => info.filter((f) => f.role === role).length;
  // left out: what stands loose, and what is fixed only to other things that nothing holds (with whatever had been passed to it)
  const loose = info.filter((f) => f.role === 'loose'), cut = info.filter((f, q) => adrift.includes(q) || (!inStructure(q) && f.role !== 'loose' && !ready.includes(q)));
  const looseWeight = loose.reduce((t, f) => t + f.mass * g, 0), cutWeight = info.reduce((t, f, q) => t + (cut.includes(f) ? carried[q] : 0), 0);
  weight.leftOut = looseWeight + cutWeight;
  cut.forEach((f) => { f.role = 'loose'; });

  // ---- the report
  const report: Report = { frame: count('frame'), plates: count('plate'), panels: count('panel'), carried: count('carried'), foundations: count('foundation'), notHeld: count('not-held'), loose: loose.length + cut.length, broken: count('broken'), timber: laminated, weight, notes };
  const kg = (N: number) => `${Math.round(N / g).toLocaleString('en')} kg`, s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`, analysed = report.frame + report.plates;
  if (analysed) notes.unshift(`${[report.frame ? `${s(report.frame, 'part', 'parts')} as frame members (beams, columns, posts)` : '', report.plates ? `${s(report.plates, 'floor, wall or roof panel', 'floor, wall and roof panels')} as ${plates.length} plates` : ''].filter(Boolean).join(' and ')} ${analysed === 1 ? 'is' : 'are'} analysed, weighing ${kg(weight.structure)}. Where the lab has two of them fixed together they are joined rigidly, and fixings are taken to be strong enough: this analysis does not check them.`);
  else notes.push('There is nothing here to analyse: no beams, columns, floors or walls that are held up.');
  if (report.plates) notes.push(`Panels are joined to each other and to members along each fixing from end to end, at points no more than ${hmax} m apart and at every node of a panel that falls on the fixing, and each panel's middle surface is cut back or carried on to where it meets its neighbour's. Joints of one panel closer together than ${+near.toFixed(3)} m are made one.`);
  if (laminated) notes.push(`${s(laminated, 'panel is', 'panels are')} cross-laminated timber, taken as layers of boards: the layup the makers use for the nearest standard thickness (${LAYUPS.map(([t, mm]) => `${t * 1000} mm as ${mm.join('-')}`).join(', ')}), outer boards along its length. The boards are taken to carry nothing across their grain, to have 0.7 of their shear stiffness in the plane of the panel (they are not glued edge to edge), and a rolling shear stiffness of E/220. These are the makers' usual design figures, not a test of these panels.`);
  if (report.plates > laminated) notes.push(`Every ${laminated ? 'other ' : ''}panel is taken to be as stiff one way as the other. That is right for a solid slab; it is too stiff across the cores of a hollow plank, and takes no account of the grain of a sheet of plywood or board.`);
  if (ties) notes.push(`${s(ties, 'joint links', 'joints link')} panels that do not meet in one place (fixed face to face, either side of a beam, or through a part between them): each is a short stiff link.`);
  if (shaped) notes.push(`${s(shaped, 'panel is a flat shape that is not a rectangle (a gable)', 'panels are flat shapes that are not rectangles (gables)')}: ${shaped === 1 ? 'it is' : 'each is'} cut into four-cornered plates from its middle to the middle of each side, and joined on its sides where it is fixed there. What lies on a side with its own middle further out (a roof panel on a gable's slope) is joined to it by a short stiff link.`);
  if (report.panels) notes.push(`${s(report.panels, 'panel is', 'panels are')} not analysed: a folded sheet (corrugated, decking, piling), which no flat plate can stand for, a flat shape with a dent or a hole in its outline, or a panel held up by nothing that is analysed. ${report.panels === 1 ? 'It counts' : 'They count'} as weight on whatever holds ${report.panels === 1 ? 'it' : 'them'} up.`);
  if (report.foundations) notes.push(`${s(report.foundations, 'part lies', 'parts lie')} on the ground and ${report.foundations === 1 ? 'acts as a foundation' : 'act as foundations'}: what stands on ${report.foundations === 1 ? 'it' : 'them'} is held there${bases === 'fixed' ? ', unable to turn' : ', free to turn'}.`);
  if (report.carried) notes.push(`${s(report.carried, 'other part counts', 'other parts count')} as weight only (cladding, fittings, loads).`);
  if (report.notHeld) notes.push(`${s(report.notHeld, 'bar-shaped part is', 'bar-shaped parts are')} held up only by parts that are not analysed, so the structure cannot include ${report.notHeld === 1 ? 'it' : 'them'}: ${report.notHeld === 1 ? 'it counts' : 'they count'} as weight.`);
  if (report.broken) notes.push(`${s(report.broken, 'broken part or fragment is', 'broken parts or fragments are')} not part of the structure: weight only.`);
  if (softened) notes.push(`${s(softened, 'part has', 'parts have')} lost stiffness to heat, and ${softened === 1 ? 'is' : 'are'} analysed as soft as the lab has ${softened === 1 ? 'it' : 'them'}.`);
  if (loose.length) notes.push(`${s(loose.length, 'part stands', 'parts stand')} loose, fixed to nothing: left out (${kg(looseWeight)}).`);
  if (cut.length) notes.push(`${s(cut.length, 'part is', 'parts are')} fixed only to other parts that nothing holds up, with no way down to the structure or the ground: left out, with what ${cut.length === 1 ? 'it carries' : 'they carry'} (${kg(cutWeight)}).`);
  if (weight.carried) notes.push(`${kg(weight.carried)} of carried weight is put on the structure: on the centre line of the member that holds it, spread along the length it is fixed over, or shared among the corners of the plates of a panel that it is fixed over.`);
  if (weight.toGround) notes.push(`${kg(weight.toGround)} reaches the ground through parts that are not analysed (foundations and what stands only on them).`);
  if (!options.mass) notes.push('Weights are worked out from size and density. For made-up units (windows, curtain wall) the lab\'s own figure can differ by a few percent.');

  info.forEach((f, i) => { out[i].role = f.role; });
  for (const [node, W] of onPlates) nodeLoads.push({ node, force: [0, -W, 0] });
  const model: Model | null = analysed ? { nodes, members, plates, supports, cases: [{ id: 'weight', gravity: [0, -g, 0], ...(nodeLoads.length ? { nodeLoads } : {}), ...(pointLoads.length ? { pointLoads } : {}), ...(lineLoads.length ? { lineLoads } : {}) }] } : null;
  return { model, report, parts: out };
}
