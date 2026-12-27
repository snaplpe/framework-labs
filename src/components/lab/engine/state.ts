// A scene as plain data: every part, where it is and what state it is in, and every fixing. Reset puts one back, undo goes through a row of them, a project is one kept in a file, and a
// repair is tried out on one.
import { isSolidKind, type MemberKind, type PartKind, type SolidKind } from './parts.ts';
import { qrot, type Quat, type Vec3 } from './math.ts';
import type { Coats } from './coat.ts';
import type { Bow, Break, Fit, Link, Part, Sim, Whole } from './sim.ts';
import type { Bond, Cell } from './fracture.ts';
import { newCar, shiftAt, type Car, type Dent } from './cars.ts';
import { PIECES } from './pieces.ts';

export interface SavedPart {
  kind: string; pos: Vec3; quat: Quat; L?: number; uo?: number; scale: number[]; fullL?: number; k: { s: number; e: number }; lot?: number; coats?: Coats; ck?: string; broken?: boolean;
  piece?: { from: Whole; cells: Cell[]; bonds: Bond[] }; ends?: [Break | null, Break | null]; tough?: number; guard?: number; fits?: Fit[]; bend?: Bow;
  car?: Car; dent?: Dent;      // a vehicle as it has been crumpled, or a piece that came off one (only where a scene is handed over whole: a step back does without)
}
export interface SavedLink { a: number; b: number; at: Vec3; n: Vec3; t: Vec3; len: number; wide: number; T: number; V: number; fits?: Fit[]; firm?: number }      // b: -1 for the ground
export interface Saved { parts: SavedPart[]; links: SavedLink[] }

const isMember = (o: Part): o is Extract<Part, { sec: unknown }> => 'sec' in o, isChunk = (o: Part): o is Extract<Part, { cells: Cell[] }> => 'cells' in o;

const partOf = (sim: Sim, o: Part): SavedPart => {
  const { p, q } = sim.restOf(o), base = { kind: o.kind as string, pos: [p[0], p[1], p[2]] as Vec3, quat: { x: q.x, y: q.y, z: q.z, w: q.w }, k: { ...o.k }, lot: o.lot, coats: o.coats, ck: o.ck, tough: o.tough, guard: o.guard, fits: o.fits };
  return isMember(o) ? { ...base, L: o.L, uo: o.uo, scale: [...o.scale], fullL: o.fullL, ends: o.ends, bend: sim.bowOf(o) } : isChunk(o) ? { ...base, scale: [1, 1, 1], piece: { from: o.from, cells: o.cells, bonds: o.bonds } } : { ...base, scale: [...o.scale], broken: o.broken };
};
/** One part by itself, as it is now. */
export const saveOne = (sim: Sim, o: Part): SavedPart => partOf(sim, o);

/** The scene as it is now. `ids`: which saved part and which saved fixing are the ones that have these ids at present. */
export function save(sim: Sim): { state: Saved; ids: { parts: Map<number, number>; links: Map<number, number> } } {
  const index = new Map<Part, number>(), ids = { parts: new Map<number, number>(), links: new Map<number, number>() };
  const parts = sim.objects.map((o, i): SavedPart => {
    index.set(o, i); ids.parts.set(o.id, i); return partOf(sim, o);
  });
  const links = sim.links.map((l, i): SavedLink => { ids.links.set(l.id, i); const i0 = index.get(l.a)!, p = parts[i0], r = p.quat, w = qrot(r, l.pa); return { a: i0, b: l.b ? index.get(l.b)! : -1, at: [p.pos[0] + w[0], p.pos[1] + w[1], p.pos[2] + w[2]], n: qrot(r, l.na), t: qrot(r, l.ta), len: l.len, wide: l.wide, T: l.Tcap, V: l.Vcap, fits: l.fits, firm: l.firm }; });
  return { state: { parts, links }, ids };
}

// a vehicle made anew takes on the state of the one that was handed over (what it is made to, the catalogue's own, stays its own)
function adopt(to: Car, from: Car): Car { const { spec: _s, base: _b, kind: _k, ...rest } = from; void _s; void _b; void _k; Object.assign(to, rest); return to; }
/** Puts one part there. */
export function putBack(sim: Sim, p: SavedPart): Part {
  const o = ((): Part => {
    if (p.piece) {
      const d = p.dent, car = p.car && PIECES[p.car.kind] ? adopt(newCar(p.car.kind, PIECES[p.car.kind], p.car.seed, [0, 0, 0]), p.car) : null;
      const c = sim.addChunk(p.piece.from, p.piece.cells, p.piece.bonds, p.pos, p.quat, car, d && d.ver && !car ? (q) => shiftAt(d, q) : null, !!d && !car); if (d && !car) c.dent = d; c.k = { ...p.k }; return c;
    }
    if (isSolidKind(p.kind as PartKind)) { const b = sim.addBlock(p.pos, p.quat, p.kind as SolidKind, p.scale as Vec3); b.broken = !!p.broken; b.k = { ...p.k }; if (p.car && b.car) { adopt(b.car, p.car); sim.dented(b); } return b; }
    const m = sim.addMember(p.kind as MemberKind, p.pos, p.quat, p.L, null, p.uo, p.scale as [number, number], p.fullL); m.k = { ...p.k }; if (p.ends) m.ends = p.ends; if (p.bend) sim.bow(m, p.bend); return m;
  })();
  o.lot = p.lot; o.coats = p.coats; o.ck = p.ck; if (p.tough) o.tough = p.tough; if (p.guard) o.guard = p.guard; if (p.fits) o.fits = p.fits; return o;
}
/** And one fixing, between a and b (null: the ground). */
export function tieBack(sim: Sim, l: SavedLink, a: Part, b: Part | null): Link { const k = sim.link(a, b, l.at, l.n, l.len, l.t, l.wide); k.Tcap = l.T; k.Vcap = l.V; if (l.fits) k.fits = l.fits; if (l.firm) k.firm = l.firm; return k; }

/** Puts it there. Nothing is taken away first. Gives back the parts, in the order they were saved in. */
export function load(sim: Sim, s: Saved): Part[] {
  const made = s.parts.map((p) => putBack(sim, p)); for (const l of s.links) tieBack(sim, l, made[l.a], l.b < 0 ? null : made[l.b]); return made;
}
