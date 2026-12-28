// A disaster worked out beside the page, ahead of the picture: the same physics on the same scene, on a processor core of its own. Every step is written down (record.ts) and sent to the page,
// which shows them afterwards at the speed they really happen. The page says how far ahead it wants to be; told to go to the end, this runs on until everything lies still and sends the scene as it
// then is.
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { createSim, isMember, type Part, type Sim } from './sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from './parts.ts';
import { createHazard, type HazardOptions, type HazardRun } from './hazards.ts';
import { load, save, type Saved } from './state.ts';
import { createRecorder, HZ, type Take } from './record.ts';
import { createReceiver, createShipper } from './ship.ts';

export interface Scene { t: 'scene'; simd: boolean; saved: unknown; soft?: boolean }      // the building, ahead of the disaster: it is set up and has settled by the time one is asked for
export interface Begin { t: 'begin'; simd: boolean; saved?: unknown; hazard: Omit<HazardOptions, 'still'>; until: number; soft?: boolean }      // saved: left out when the scene sent ahead is still the one
export type ToWorker = Begin | Scene | { t: 'warm'; simd: boolean } | { t: 'more'; until: number } | { t: 'end' } | { t: 'stop' };
export type FromWorker = { t: 'takes'; takes: Take[]; over: boolean; ms: number } | { t: 'final'; state: unknown; faults: unknown; secs: number } | { t: 'failed'; why: string };

const work = self as unknown as { onmessage: (e: MessageEvent) => void; postMessage(m: FromWorker, t?: Transferable[]): void };
const LONGEST = 600, REST = 45, AFTER = 12;          // no disaster is worked out for longer than this, s; it is over when nothing has moved for so many steps, or so many seconds after the disaster has said it is done
let sim: Sim | null = null, run: HazardRun | null = null, rec: ReturnType<typeof createRecorder> | null = null, first: Part[] = [];
const linkAt = new Map<number, number>();
let until = 0, ending = false, stopped = false, over = false, doneAt = -1, quiet = 0, wake: (() => void) | null = null;
const breath = () => new Promise<void>((r) => setTimeout(r, 0)), nudge = () => { const w = wake; wake = null; w?.(); };

let engine: Promise<typeof RAPIER_NS> | null = null;
async function fetchEngine(simd: boolean) { const R = ((simd ? await import('@dimforge/rapier3d-simd-compat') : await import('@dimforge/rapier3d-compat')) as unknown as { default: typeof RAPIER_NS }).default; await R.init(); return R; }
let built: Promise<void> | null = null;
async function build(m: { simd: boolean; saved: unknown; soft?: boolean }) {
  const R = await (engine ??= fetchEngine(m.simd)); sim?.free();
  sim = createSim(R, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }); if (m.soft) sim.soft = true;
  first = load(sim, createReceiver(() => null).open(m.saved) as Saved); linkAt.clear(); sim.links.forEach((l, i) => linkAt.set(l.id, i));
  for (let i = 0; i < 20; i++) sim.step(1 / HZ); sim.events.length = 0;          // (it stands under its own weight again, as it did on the page)
}
async function begin(m: Begin) {
  if (m.saved !== undefined || !built) built = build({ simd: m.simd, saved: m.saved, soft: m.soft }); await built; const R = await engine!;
  { let a = (m.hazard.seed ?? 1) >>> 0; Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  run = createHazard(R, sim!, { MATERIALS, SOLIDS }, m.hazard); sim!.hazard = run; rec = createRecorder(sim!, first); until = m.until;
  void go();
}
function step(): Take {
  sim!.step(1 / HZ); if (run!.done && sim!.hazard) { sim!.hazard = null; run!.stop(); doneAt = rec!.steps; }
  const T = rec!.take(run); quiet = T.pose || T.born ? 0 : quiet + 1;
  if ((doneAt >= 0 && (quiet >= REST || rec!.steps - doneAt > AFTER * HZ)) || rec!.steps >= LONGEST * HZ) over = true;
  return T;
}
async function go() {
  try {
    while (!stopped && !over) {
      if (!ending && rec!.steps >= until * HZ) { await new Promise<void>((r) => { wake = r; }); continue; }
      const t0 = performance.now(), takes: Take[] = [], tr: Transferable[] = [];
      while (!over && (ending || rec!.steps < until * HZ) && performance.now() - t0 < 40) { const T = step(); takes.push(T); for (const b of rec!.transfers(T)) tr.push(b); }
      work.postMessage({ t: 'takes', takes, over, ms: performance.now() - t0 }, tr); await breath();
    }
    if (over && !stopped) {
      // the scene as it lies at the end, and what gave way in it: the parts that were there at first go by their place in the saved scene
      const s = sim!, at = new Map<number, number>(); first.forEach((o, i) => at.set(o.id, i)); const ship = createShipper(() => undefined);
      const faults = s.faults.map((f) => ({ ...f, a: at.get(f.a) ?? -1, b: f.b === null ? null : at.get(f.b) ?? -1, link: linkAt.get(f.link) ?? -1 }));
      const end = save(s).state; s.objects.forEach((o, i) => { if (isMember(o)) return; if (o.car) end.parts[i].car = o.car; if (o.dent) end.parts[i].dent = o.dent; });
      work.postMessage({ t: 'final', state: ship.keep(end), faults: ship.keep(faults), secs: rec!.steps / HZ });
    }
  } catch (e) { work.postMessage({ t: 'failed', why: e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e) }); }
}
work.onmessage = (e) => {
  const m = e.data as ToWorker;
  if (m.t === 'warm') { engine ??= fetchEngine(m.simd); engine.catch(() => { engine = null; }); }
  else if (m.t === 'scene') { built = build(m); built.catch(() => { built = null; }); }
  else if (m.t === 'begin') begin(m).catch((err) => work.postMessage({ t: 'failed', why: String(err) }));
  else if (m.t === 'more') { until = Math.max(until, m.until); nudge(); }
  else if (m.t === 'end') { ending = true; nudge(); }
  else if (m.t === 'stop') { stopped = true; nudge(); }
};
export {};
