// A disaster that is worked out before it is shown. The physics runs beside the page (sim.worker.ts) and stays ahead; here its steps are kept and shown one after another at the speed they
// really happen, on the scene itself (record.ts), so that the picture has nothing to wait for. It can stand still, go back, and go straight to the end.
import { HZ, createPuppet, createShown, type Shown, type Take } from './record.ts';
import { createReceiver, createShipper } from './ship.ts';
import type { Fault, Part, Sim } from './sim.ts';
import type { Saved } from './state.ts';
import { HAZARDS, type HazardOptions } from './hazards.ts';
import type { FromWorker, ToWorker } from './sim.worker.ts';

export interface ShowInfo {
  state: 'loading' | 'playing' | 'waiting' | 'ending';
  share: number; left: number | null;              // how much of what is being waited for is there, 0 to 1, and about how many seconds the rest will take
  at: number; loaded: number; total: number | null;      // seconds into the disaster; how much of it is worked out; how long it is, once that is known
}
export interface Ending { state: Saved; faults: Fault[] }
export interface Replay {
  shown: Shown; readonly info: ShowInfo; readonly at: number; readonly lull: boolean; stats: { work: number; steps: number; wall: number; prep: number };      // lull: it is only being worked out just now, and there is nothing new to draw
  step(dt: number): { news: boolean; by: number; dt: number };      // on by so much of the disaster's own time: has a new step come into the picture, and what part of a step was that
  work(ms: number): void;                          // make ready what is on its way, for no longer than this
  back(s: number): void; again(): boolean; toEnd(): Promise<Ending>; close(): void;
  coming(secs: number): Part[];                    // what will break off or arrive within so many seconds: it can be made ready to be drawn
  unseen(): unknown[]; past(): unknown[];          // and what has happened up to where the picture is                             // what happened in the steps the picture has not come to
}
const DRILL = 8, AHEAD = 75, AGAIN = 4;                       // how far ahead of the picture it is worked out, s; and how much there has to be again before a picture that had caught up goes on

// The helper is started before it is wanted (when the list of disasters is opened), with the physics engine already in it.
let spare: Worker | null = null;
export function warmUp(simd: boolean) { if (spare || typeof Worker === 'undefined') return; try { spare = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }); spare.onerror = () => { spare = null; }; spare.postMessage({ t: 'warm', simd } satisfies ToWorker); } catch { spare = null; } }

export function createReplay(o: {
  sim: Sim; saved: Saved; first: Part[]; hazard: Omit<HazardOptions, 'still'>; preload: number; simd: boolean; soft: boolean;
  ready(): boolean;                                // is everything else that the first picture needs there?
  onInfo(i: ShowInfo): void; onJump(): void; onOver(): void; onFail(why: string): void;
}): Replay {
  const { sim } = o, firstLinks = [...sim.links], puppet = createPuppet(sim, o.first), shown = createShown(o.hazard.kind, HAZARDS[o.hazard.kind].levels[o.hazard.level]);
  // (the steps that are kept: the first of them is number `base`. When there are more than the memory should hold, the oldest go, and the picture cannot go back that far any more.)
  const takes: Take[] = [], CAP = (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 220 : 700) * 1e6, at = (i: number) => takes[i - base], count = () => base + takes.length; let base = 0, bytes = 0, trimmed = 0, made = 0, clock = 0, over = false, closed = false, state: ShowInfo['state'] = 'loading', total: number | null = null, rate = 0, since = performance.now(), told = 0;
  const began = performance.now(), stats = { work: 0, steps: 0, wall: 0, prep: 0 }; let final: Ending | null = null, wanted: ((e: Ending) => void) | null = null, asked = o.preload;
  const worker = spare ?? new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }), say = (m: ToWorker) => worker.postMessage(m);
  // Before the first picture is shown, what has been worked out is run through once out of sight, several times as fast as it happens: the graphics card then has every model, picture and
  // shader it is going to need, and nothing has to be fetched or made while somebody watches.
  let drilled = false, rewound = false;
  spare = null; const loaded = () => count() / HZ, need = () => (total !== null ? Math.min(o.preload, total) : o.preload);
  function info(): ShowInfo {
    const l = loaded(); let share = 1, left: number | null = null;
    if (state === 'loading') { const n = need(); { const end = Math.min(count(), Math.ceil(n * HZ)); share = Math.min(1, 0.88 * Math.min(1, l / n) + 0.12 * (rewound ? 1 : l >= n || over ? Math.max(0, puppet.at) / Math.max(1, end) : 0)); } { const el = (performance.now() - began) / 1000, r = el > 1.2 && l > 0.2 ? l / el : 0; left = r > 0.02 ? Math.max(0, (n - l) / r) + (rewound ? 0 : n / DRILL * 0.5) : null; } }
    else if (state === 'waiting') { const n = Math.min(AGAIN, total !== null ? total - clock : AGAIN); share = Math.min(1, Math.max(0, (l - clock) / Math.max(0.1, n))); left = rate > 0.05 ? Math.max(0, (n - (l - clock)) / rate) : null; }
    else if (state === 'ending') { share = total !== null ? 1 : 0; left = null; }
    return { state, share, left, at: clock, loaded: l, total };
  }
  const tell = (now = false) => { const t = performance.now(); if (!now && t - told < 90) return; told = t; o.onInfo(info()); };
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    if (closed) return; const m = e.data;
    if (m.t === 'takes') {
      const t = performance.now(), secs = m.takes.length / HZ, r = secs / Math.max(1e-3, (t - since) / 1000); since = t; rate = rate ? rate + (r - rate) * 0.15 : r;
      stats.work += m.ms; stats.steps += m.takes.length; stats.wall = t - began;
      for (const T of m.takes) { takes.push(T); bytes += T.bytes; } if (m.over) { over = true; total = loaded(); }
      tell();
    } else if (m.t === 'final') {
      const s = createReceiver(() => null), state = s.open(m.state) as Saved, faults = (s.open(m.faults) as Fault[]).map((f) => ({ ...f, a: o.first[f.a]?.id ?? -1, b: f.b === null ? null : o.first[f.b]?.id ?? -1, link: firstLinks[f.link]?.id ?? -1 }));
      final = { state, faults }; over = true; total = m.secs; const w = wanted; wanted = null; w?.(final);
    } else if (m.t === 'failed') { console.error('3D Lab: the disaster could not be worked out ahead.', m.why); o.onFail(m.why); }
  };
  worker.onerror = (e) => { if (!closed) o.onFail(e.message || 'the helper did not start'); };
  say({ t: 'begin', simd: o.simd, saved: createShipper(() => undefined).keep(o.saved), hazard: o.hazard, until: o.preload, soft: o.soft });

  const show = (T: Take, news: boolean) => { if (T.i >= made) { for (let i = made; i <= T.i; i++) puppet.prepare(at(i)); made = T.i + 1; } puppet.apply(T, news); shown.heed(T); };
  function work(ms: number) {
    const t = performance.now(); while (made < count() && performance.now() - t < ms) puppet.prepare(at(made++)); stats.prep += performance.now() - t;
    if (bytes > CAP && t - trimmed > 2000) { trimmed = t; let k = Math.min(made, Math.floor((clock - 10) * HZ)); while (k > base && !at(k).key) k--; if (k > base) { for (let i = base; i < k; i++) bytes -= at(i).bytes; takes.splice(0, k - base); base = k; } }
    if (state === 'loading' && (loaded() >= need() || over) && made >= Math.min(count(), Math.ceil(need() * HZ)) && takes.length && drilled) { if (!rewound) { rewound = true; go(0); } else if (o.ready()) { state = 'playing'; tell(true); } }
    else if (state === 'waiting' && (over || loaded() - clock >= AGAIN)) { state = 'playing'; tell(true); }
    else if (state === 'loading' || state === 'waiting') tell();
  }
  function step(dt: number) {
    work(state === 'playing' ? 3 : 10);
    if (state === 'loading' && takes.length && !rewound && (loaded() >= need() || over)) {
      const end = Math.min(count(), Math.ceil(need() * HZ)) - 1, to = Math.min(made - 1, end, Math.max(base - 1, puppet.at) + DRILL); let news = false; for (let i = Math.max(base, puppet.at + 1); i <= to; i++) { show(at(i), true); news = true; }
      drilled = (loaded() >= need() || over) && puppet.at >= end; if (news) return { news, by: 1, dt: DRILL / HZ };
    }
    if (state !== 'playing' || dt <= 0) return { news: false, by: 1, dt: 0 };
    const last = count() - 1; if (clock + AHEAD > asked && !over && bytes < 1.15 * CAP) { asked = clock + AHEAD + 5; say({ t: 'more', until: asked }); }
    let to = Math.floor((clock + dt) * HZ), news = false; if (to > last) { if (!over) { state = 'waiting'; tell(true); if (asked < clock + AHEAD) say({ t: 'more', until: (asked = clock + AHEAD) }); return { news: false, by: 1, dt: 0 }; } to = last; }
    clock = Math.min(clock + dt, (last + 1) / HZ); for (let i = Math.max(base, puppet.at + 1); i <= to; i++) { show(at(i), true); news = true; }
    if (over && to >= last && clock >= (last + 1) / HZ - 1e-6) queueMicrotask(() => { if (!closed) o.onOver(); });
    tell(); return { news, by: Math.min(1, dt * HZ), dt };
  }
  function go(to: number) { const i = Math.max(base, Math.min(count() - 1, Math.floor(to * HZ))); if (!takes.length) return; for (let k = made; k <= i; k++) puppet.prepare(at(k)); made = Math.max(made, i + 1); puppet.seek(takes, i - base); for (let k = Math.max(base, i - 13); k < i; k++) { const T = at(k); if (T.wind || T.flow || T.flow0 || T.readout) shown.heed(T); } shown.heed(at(i)); clock = i / HZ; if (state === 'waiting') state = 'playing'; o.onJump(); tell(true); }
  return {
    shown, get info() { return info(); }, stats, get lull() { return state === 'loading' && !(loaded() >= need() || over); }, get at() { return clock; }, step, work,
    back: (s) => go(Math.max(0, clock - s)), again: () => { if (base > 0) return false; go(0); return true; },
    toEnd: () => new Promise<Ending>((done) => { if (final) { done(final); return; } wanted = done; state = 'ending'; say({ t: 'end' }); tell(true); }),
    coming(secs) { const out: Part[] = [], to = Math.min(made, count(), Math.max(base, puppet.at + 1) + Math.ceil(secs * HZ)); for (let i = Math.max(base, puppet.at + 1); i < to; i++) for (const b of at(i).born ?? []) { const o = puppet.part(b.id); if (o) out.push(o); } return out; },
    past() { const out: unknown[] = []; for (let i = base; i <= Math.min(puppet.at, count() - 1); i++) for (const e of at(i).events ?? []) out.push(e); return out; },
    unseen() { const out: unknown[] = []; for (let i = Math.max(base, puppet.at + 1); i < count(); i++) { if (i >= made) { puppet.prepare(at(i)); made = i + 1; } for (const e of at(i).events ?? []) out.push(e); } return out; },
    close() { if (closed) return; closed = true; worker.terminate(); puppet.leave(); },
  };
}
