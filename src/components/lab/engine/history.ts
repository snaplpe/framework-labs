// What has been done to the scene, one step after another, so that it can be taken back and done again. A step is the whole scene as it stood before it, as plain data. Going back changes
// only what is different: a wall that was moved goes back without the rest of the house being built anew. Only after a disaster is everything put back from scratch.
import { coatsKey, type Coats } from './coat.ts';
import type { Link, Part, Sim } from './sim.ts';
import { putBack, save, tieBack, type Saved, type SavedPart } from './state.ts';

/** The scene at one moment. parts, links: what its parts and fixings are called; ids: which of them had which id at that moment; era: between which two disasters it was; pick: the selected part. */
export interface Shot { state: Saved; ids: { parts: Map<number, number>; links: Map<number, number> }; parts: number[]; links: number[]; era: number; pick: number }
export interface Steps { undo: string | null; redo: string | null; n: number }      // n goes up with every step, either way
interface Deps { sim: Sim; whole(s: Saved): Part[]; repaint(o: Part, coats?: Coats): void; picked(): Part | null; pick(o: Part | null): void; changed(): void }      // whole: put all of it back from scratch
export type History = ReturnType<typeof createHistory>;

const MOST = 120, HEAVY = 110000;                            // so many steps at most, and so many parts and fixings in all of them together
const off = (a: number[] | undefined, b: number[] | undefined) => { let d = 0; for (let k = 0; k < (a ?? b ?? []).length; k++) d = Math.max(d, Math.abs((a?.[k] ?? 0) - (b?.[k] ?? 0))); return d; };

export function createHistory(d: Deps) {
  const { sim } = d; let past: { name: string; shot: Shot; key?: string; at: number; turn?: boolean }[] = [], future: { name: string; shot: Shot; before: Shot; turn?: boolean }[] = [], spot: Shot | null = null, era = 1, eras = 1, count = 0;      // (a step that was undone: how it was after it, and before it; spot: the moment the scene was last taken to, until something is done to it)
  // A part that is put back is a new one to the lab. Here it goes on under the name of the one it stands for.
  const partName = new Map<number, number>(), linkName = new Map<number, number>(), nameOf = (id: number) => partName.get(id) ?? id, tieOf = (id: number) => linkName.get(id) ?? id;
  function take(): Shot {
    const { state, ids } = save(sim), o = d.picked(); return { state, ids, parts: sim.objects.map((p) => nameOf(p.id)), links: sim.links.map((l) => tieOf(l.id)), era, pick: o ? sim.objects.indexOf(o) : -1 };
  }
  // is this still the part that was saved, where it was and as it was? (Things settle by a hair; that is no difference.)
  function same(p: SavedPart, o: Part): boolean {
    if (o.held || o.kind !== p.kind) return false; const { p: w, q: r } = sim.restOf(o); if (Math.abs(w[0] - p.pos[0]) + Math.abs(w[1] - p.pos[1]) + Math.abs(w[2] - p.pos[2]) > 6e-3 || 1 - Math.abs(r.x * p.quat.x + r.y * p.quat.y + r.z * p.quat.z + r.w * p.quat.w) > 6e-6) return false;
    if (o.k.s !== p.k.s || o.k.e !== p.k.e || !!o.fire || o.tough !== p.tough || o.guard !== p.guard || o.fits !== p.fits) return false;
    if ('sec' in o) { const a = p.bend, b = sim.bowOf(o), l = o.L * o.L / 10; if ((a || b) && (Math.max(off(a?.z, b?.z), off(a?.y, b?.y)) * l > 2e-3 || Math.max(off(a?.pz, b?.pz), off(a?.py, b?.py)) * l > 3e-4)) return false; }      // (bent another way than it was)
    if ('sec' in o) return !p.piece && o.L === p.L && o.ends === p.ends && o.scale[0] === p.scale[0] && o.scale[1] === p.scale[1]; if ('cells' in o) return p.piece?.cells === o.cells;
    return !p.piece && !!o.broken === !!p.broken && o.scale.every((x, i) => x === p.scale[i]);
  }
  /** Only what is different is touched. null: too much is. */
  function patch(shot: Shot): Part[] | null {
    const s = shot.state, live = new Map(sim.objects.map((o) => [nameOf(o.id), o])), keep = s.parts.map((p, i) => { const o = live.get(shot.parts[i]); return o && same(p, o) ? o : null; }), kept = new Set(keep.filter((o): o is Part => !!o));
    if (kept.size < 0.35 * s.parts.length) return null; for (const o of [...sim.objects]) if (!kept.has(o)) sim.remove(o);
    const ties = new Map(sim.links.map((l) => [tieOf(l.id), l])), hold = s.links.map((l, i) => { const k = ties.get(shot.links[i]); return k && k.a === keep[l.a] && (l.b < 0 ? !k.b : k.b === keep[l.b]) && k.Tcap === l.T && k.Vcap === l.V && k.fits === l.fits ? k : null; }), stay = new Set<Link | null>(hold);
    for (const l of [...sim.links]) if (!stay.has(l)) sim.unlink(l);
    const made = keep.map((o, i) => { const p = s.parts[i]; if (o) { o.lot = p.lot; const worn = 'cells' in o ? o.from.coats : o.coats, wore = p.piece ? p.piece.from.coats : p.coats; if (coatsKey(worn) !== coatsKey(wore)) d.repaint(o, wore); return o; } const n = putBack(sim, p); partName.set(n.id, shot.parts[i]); return n; });
    hold.forEach((k, i) => { if (k) return; const l = s.links[i], n = tieBack(sim, l, made[l.a], l.b < 0 ? null : made[l.b]); linkName.set(n.id, shot.links[i]); }); return made;
  }
  function whole(shot: Shot): Part[] { const made = d.whole(shot.state); made.forEach((o, i) => partName.set(o.id, shot.parts[i])); sim.links.forEach((l, i) => { if (i < shot.links.length) linkName.set(l.id, shot.links[i]); }); return made; }
  function go(shot: Shot) { count++; const made = (shot.era === era && patch(shot)) || whole(shot); era = shot.era; spot = shot; d.pick(shot.pick < 0 ? null : made[shot.pick] ?? null); d.changed(); }
  const lighten = () => { let sum = 0; for (let i = past.length - 1; i >= 0; i--) { sum += past[i].shot.state.parts.length + past[i].shot.state.links.length; if (past.length - i > MOST || (sum > HEAVY && i < past.length - 1)) { past = past.slice(i + 1); return; } } };
  const self = {
    take,
    /** Something has been done; `shot` is how it was before. key: what is done again and again within a moment counts as one step. */
    push(name: string, shot: Shot, key?: string) { count++; const top = past[past.length - 1], now = performance.now(); future = []; spot = null; if (key && top?.key === key && now - top.at < 1200) { top.at = now; return; } past.push({ name, shot, key, at: now }); lighten(); },
    undo(): string | null { const s = past.pop(); if (!s) return null; future.push({ name: s.name, shot: take(), before: s.shot, turn: s.turn }); go(s.shot); return s.name; },
    redo(): string | null { const s = future.pop(); if (!s) return null; past.push({ name: s.name, shot: s.before, at: 0, turn: s.turn }); go(s.shot); return s.name; },
    /** Back to how it was, without a trace. */
    back: go,
    /** To this moment, wherever it lies: what was done after it is undone, what was undone before it is done again, and if the scene has gone another way since, going there is a step of its own. */
    until(shot: Shot, name: string) {
      const i = past.findIndex((s) => s.shot === shot), j = i < 0 ? future.findIndex((s) => s.before === shot) : -1;
      if (i >= 0) { let after = take(); for (let k = past.length - 1; k >= i; k--) { const s = past[k]; future.push({ name: s.name, shot: after, before: s.shot, turn: s.turn }); after = s.shot; } past.length = i; }
      else if (j >= 0) while (future.length > j + 1) { const s = future.pop()!; past.push({ name: s.name, shot: s.before, at: 0, turn: s.turn }); }
      else if (spot !== shot) { past.push({ name, shot: take(), at: 0 }); future = []; lighten(); }
      go(shot);
    },
    /** What there is in the scene now of the parts and fixings of that moment, in the order they were saved in. */
    here(shot: Shot): { parts: (Part | undefined)[]; links: (Link | undefined)[] } { const p = new Map(sim.objects.map((o) => [nameOf(o.id), o])), l = new Map(sim.links.map((k) => [tieOf(k.id), k])); return { parts: shot.parts.map((n) => p.get(n)), links: shot.links.map((n) => l.get(n)) }; },
    /** A disaster begins: from here on nothing is where it was. */
    turn() { era = ++eras; const s = past[past.length - 1]; if (s) s.turn = true; },
    /** How it was before the last disaster among the steps. */
    lastTurn(): Shot | null { for (let i = past.length - 1; i >= 0; i--) if (past[i].turn) return past[i].shot; return null; },
    clear() { past = []; future = []; spot = null; partName.clear(); linkName.clear(); },
    top: () => past[past.length - 1]?.name ?? null, topShot: () => past[past.length - 1]?.shot ?? null, get era() { return era; },
    get steps(): Steps { return { undo: past[past.length - 1]?.name ?? null, redo: future[future.length - 1]?.name ?? null, n: count }; },
  };
  return self;
}
