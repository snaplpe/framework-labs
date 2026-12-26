// Auto fix: from a disaster that is over to a building that stands the next one. It keeps the book of the last run. When it is asked, it has the scene put back to how it stood before, goes over
// it with a sheet of light, pins a number on every weak spot, and puts in what is missing, one thing at a time or all of it. Then the same disaster can be run once more, to see what that was worth.
import { diagnose, mend, report, scan, type Repair, type Report, type Run, type Trouble } from './mend.ts';
import type { Fit, Link, Part, Sim, Vec3 } from './sim.ts';
import type { Saved } from './state.ts';
import type { Dot, Marks } from './hardware';

/** A disaster exactly as it was run, so that it can be run again. */
export interface Launch extends Run { seed: number; title: string }
export interface FixItem { id: number; title: string; why: string; cure: string; went: string; held: boolean; done: boolean }
/** What the panel shows. phase: going over it; the list; the same disaster again; and what came of that. */
export interface FixState { phase: 'scan' | 'list' | 'again' | 'result'; title: string; before: number; after: number | null; seen: number; items: FixItem[]; active: number | null; left: number }
interface Ids { parts: Map<number, number>; links: Map<number, number> }
interface Deps {
  sim: Sim; marks: Marks; pins: HTMLElement; place(el: HTMLElement, p: Vec3, lift: number): void; restore(s: Saved): Part[]; launch(l: Launch): void;
  keep(): void;                                                                   // the scene as it is now is the one to go on with
  look(parts: Part[]): void; goTo(p: Vec3, from: Vec3): void; changed(): void;      // look: have all of these in the picture; goTo: a close look at this spot, seen from away from `from`
  still(): boolean;                                                               // nobody wants things to move about by themselves
}
export type Doctor = ReturnType<typeof createDoctor>;

export function createDoctor(d: Deps) {
  const { sim, marks } = d;
  let last: { run: Launch; saved: Saved; ids: Ids; report: Report | null; back: { parts: Part[]; links: Link[] } | null } | null = null;      // the last run; back: the scene, once it has been put back
  let job: { list: Trouble[]; parts: Part[]; links: Link[]; it: Iterator<void> | null; done: Map<number, Repair>; saved: Saved; run: Launch; steps: number; t: number; middle: Vec3 } | null = null, phase: FixState['phase'] = 'list', before = 0, after: number | null = null, active: number | null = null, pins: { el: HTMLElement; p: Vec3; id: number }[] = [], due = false;
  const unpin = () => { pins.forEach((p) => p.el.remove()); pins = []; }, book = () => { if (last && !last.report) last.report = report(sim, last.saved, last.ids); return last?.report ?? null; };
  // where the pins go: at the first thing that went, or at one of the next few if there is a pin there already
  function pinUp() {
    unpin(); if (!job) return; const taken: Vec3[] = []; job.list.forEach((t, id) => {
      let best = t.where[0], far = -1; for (const p of t.where.slice(0, 10)) { const f = Math.min(9, ...taken.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))); if (f > far + 0.4) { far = f; best = p; } if (f > 2.2) break; } if (!best) return; taken.push(best);
      const el = document.createElement('button'); el.type = 'button'; el.className = 'lab-fault'; el.tabIndex = -1; const n = document.createElement('b'), s = document.createElement('span'); n.textContent = String(id + 1); s.textContent = t.title; el.append(n, s); el.onclick = () => point(id, true); d.pins.append(el); pins.push({ el, p: best, id });
    }); dress();
  }
  function dress() { for (const p of pins) { const t = job!.list[p.id]; p.el.dataset.state = job!.done.has(p.id) ? 'done' : t.held ? 'held' : 'bad'; p.el.dataset.on = active === p.id ? '1' : ''; } }
  const at = (o: Part, f: Fit): Vec3 => { const q = o.wr, [x, y, z] = f.p, tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x); return [o.wp[0] + x + q.w * tx + q.y * tz - q.z * ty, o.wp[1] + y + q.w * ty + q.z * tx - q.x * tz, o.wp[2] + z + q.w * tz + q.x * ty - q.y * tx]; };
  const inside = (r: Repair): Dot[] => [...r.fits.map(({ o, f }) => ({ p: at(o, f), tone: 'new' as const })), ...r.made.map((o) => ({ p: [o.wp[0], o.wp[1] + 0.3, o.wp[2]] as Vec3, tone: 'new' as const }))];
  // a wave from the ground up, however many there are
  const wave = (l: Dot[], secs: number) => { const lo = Math.min(...l.map((x) => x.p[1])), hi = Math.max(...l.map((x) => x.p[1])); return l.map((x) => ({ ...x, at: d.still() ? 0 : secs * (x.p[1] - lo) / Math.max(0.5, hi - lo) })); };
  function show() {
    if (!job) { marks.clear(); return; } if (active === null) { if (phase === 'list') marks.clear(); return; } const t = job.list[active], r = job.done.get(active); if (r) marks.show(inside(r)); else marks.show(t.where.map((p, i) => ({ p, tone: t.held ? 'warn' as const : 'bad' as const, at: d.still() ? 0 : Math.min(0.9, i * 0.012) })));
  }
  function point(id: number | null, go = false) { if (!job || phase !== 'list') return; active = id; dress(); show(); if (id !== null && go) { const p = pins.find((x) => x.id === id)?.p ?? job.list[id].where[0]; if (p) d.goTo(p, job.middle); } d.changed(); }
  function open(): boolean {
    const r = book(); if (!last || !r || sim.hazard) return false; const run = last.run, saved = last.saved; close(false); const parts = last.back?.parts ?? d.restore(saved), links = last.back?.links ?? sim.links.slice(); last.back = { parts, links };
    const list = diagnose(r, saved, run); before = r.count; after = null; active = null; phase = 'scan'; const near = list.length ? parts.filter((o) => sim.objects.includes(o) && (o.links.length || o.lot !== undefined)) : [], lo: Vec3 = [9e9, 9e9, 9e9], hi: Vec3 = [-9e9, -9e9, -9e9]; for (const o of near) { const e = Math.hypot(o.half[0], o.half[1], o.half[2]) * 0.6; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], o.wp[k] - e); hi[k] = Math.max(hi[k], o.wp[k] + e); } }
    lo[1] = Math.max(lo[1], 0); job = { list, parts, links, it: scan(sim, list, r, saved, parts, links, run), done: new Map(), saved, run, steps: 0, t: 0, middle: near.length ? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] : [0, 0, 0] };
    if (near.length) { d.look(near); if (!d.still()) marks.sweep(lo, hi, 1.5 + Math.min(1.4, (hi[1] - lo[1]) / 14)); } d.changed(); return true;
  }
  function fix(which: number | null) {
    if (!job || phase !== 'list') return; const ids = which === null ? job.list.map((_, i) => i).filter((i) => !job!.done.has(i)) : job.done.has(which) ? [] : [which], dots: Dot[] = []; for (const i of ids) { const r = mend(sim, job.list[i], job.parts, job.links); job.done.set(i, r); dots.push(...inside(r)); }
    active = which; dress(); if (dots.length) marks.show(wave(dots, Math.min(2, 0.4 + dots.length / 300)), which === null ? 3.2 : 0); else show(); d.changed();
  }
  // (what was put in later goes first: it may sit on what went in before)
  function undo(id: number) { if (!job || phase !== 'list') return; const order = Array.from(job.done.keys()), k = order.indexOf(id); if (k < 0) return; const later = order.slice(k + 1); for (const i of [...later].reverse()) job.done.get(i)!.undo(); job.done.get(id)!.undo(); job.done.delete(id); for (const i of later) { job.done.delete(i); job.done.set(i, mend(sim, job.list[i], job.parts, job.links)); } active = id; dress(); show(); d.changed(); }
  function close(tell = true) { if (job) { job = null; } unpin(); marks.clear(); active = null; phase = 'list'; if (tell) d.changed(); }
  function again() { if (!last) return; const run = last.run; if (job?.done.size) d.keep(); unpin(); marks.clear(); active = null; due = true; job = null; phase = 'again'; after = null; d.launch(run); d.changed(); }
  return {
    /** A disaster begins on this scene. */
    begin(run: Launch, saved: Saved, ids: Ids) { if (!due) { close(false); } due = false; last = { run, saved, ids, report: null, back: null }; },
    /** The scene is about to be put back or changed: what happened is written down first. */
    settle: book,
    /** It has been put back, by the button for that. */
    returned(parts: Part[]) { if (last) last.back = { parts, links: sim.links.slice() }; },
    forget() { last = null; job = null; due = false; phase = 'list'; unpin(); marks.clear(); active = null; },
    open, fix, undo, point, again,
    // (once something has been put in, the scene is no longer the one the book is about)
    close() { if (!job && phase !== 'result') return; const mended = !!job && job.done.size > 0; close(); if (mended) { last = null; d.keep(); } else if (last) last.back = null; },
    get busy() { return !!job || phase === 'again' || phase === 'result'; },
    /** Whether there is anything to look into. */
    get found() { return sim.hazard ? 0 : book()?.count ?? 0; },
    state(): FixState | null {
      if (!last || (!job && phase !== 'again' && phase !== 'result')) return null; const items = job && phase !== 'scan' ? job.list.map((t, id): FixItem => ({ id, title: t.title, why: t.why, cure: t.cure, held: t.held, done: job!.done.has(id), went: t.build ? 'nothing in the way' : t.held ? 'at its limit' : t.key === 'fire' ? `${t.hit} burnt` : `${t.hit} of ${t.of}` })) : [];
      return { phase, title: last.run.title, before, after, seen: marks.sweeping, items, active, left: items.filter((x) => !x.done).length };
    },
    /** Once a picture. `ms`: how long it may take over looking. */
    update(ms: number) {
      if (phase === 'again' && !sim.hazard && last && !due) { after = book()!.count; phase = 'result'; d.changed(); } if (!job) return; job.steps++;
      if (phase === 'scan' && job.steps > 2) { const t0 = performance.now(); if (job.it) while (performance.now() - t0 < ms) if (job.it.next().done) { job.it = null; break; } if (!job.it && marks.sweeping >= 1) { phase = 'list'; pinUp(); d.changed(); } }
      for (const p of pins) d.place(p.el, p.p, active === p.id ? 40 : 30);
    },
  };
}
