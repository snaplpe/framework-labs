// A disaster that is worked out before it is shown. The physics runs beside the page (sim.worker.ts) and stays ahead; here its steps are kept and shown one after another at the speed they
// really happen, on the scene itself (record.ts), so that the picture has nothing to wait for. It can stand still, go back, and go straight to the end.
import { HZ, NUM, createPuppet, createShown, type Shown, type Take } from './record.ts';
import { createReceiver, createShipper } from './ship.ts';
import type { Fault, Part, Sim } from './sim.ts';
import type { Saved } from './state.ts';
import { HAZARDS, type HazardOptions } from './hazards.ts';
import type { FromWorker, LandGrid, ToWorker } from './sim.worker.ts';
import { createWriter, extra, putCard, putExtra, readRun, squeeze, unsqueeze, change, drop, VAULT_V, type Card } from './vault.ts';
import { freeze, thaw } from './stash.ts';

export interface ShowInfo {
  state: 'loading' | 'playing' | 'waiting' | 'ending';
  share: number; left: number | null;              // how much of what is being waited for is there, 0 to 1, and about how many seconds the rest will take
  at: number; loaded: number; total: number | null;      // seconds into the disaster; how much of it is worked out; how long it is, once that is known
  saving: number | null; saved: boolean;           // being put by for later just now (how far, 0 to 1); and whether it has been
  from: number;                                    // the earliest moment the picture can still go back to, s (the start, unless it has run so long that its beginning had to go)
  marks: number[];                                 // how much broke in each second of it, as far as that is known: where to look
}
export interface Ending { state: Saved; faults: Fault[] }
export interface Replay {
  shown: Shown; readonly info: ShowInfo; readonly at: number; readonly lull: boolean; stats: { work: number; steps: number; wall: number; prep: number; warm: number };      // lull: it is only being worked out just now, and there is nothing new to draw
  step(dt: number): { news: boolean; by: number; dt: number };      // on by so much of the disaster's own time: has a new step come into the picture, and what part of a step was that
  work(ms: number): void;                          // make ready what is on its way, for no longer than this
  back(s: number): void; seek(t: number): void; again(): boolean;
  has(o: Part): boolean; solid(o: Part): boolean;      // is this part one of the show's; and is it, as shown, where its body in the physics is
  eased(): { mood: number; rain: number; wet: number; twister: number };      // what comes and goes slowly (the sky closing over, rain, wet ground, the funnel), as it stands at this moment
  recent(secs: number): { e: unknown; age: number }[];      // what happened in the last so many seconds before this moment, and how long ago
 series(list: Part[]): number[]; speedOf(o: Part): number; toEnd(): Promise<Ending>; close(): void;
  save(about: Omit<Card, 'id' | 'key' | 'v' | 'made' | 'used' | 'steps' | 'runs' | 'bytes' | 'whole' | 'saved'>, most: number): Promise<Card>;      // put it by for later, whole (it is worked out to its end first if it has to be); works after it has been closed too
  readonly card: Card | null;                      // the kept one it is, once it is one
  coming(secs: number): Part[];                    // what will break off or arrive within so many seconds: it can be made ready to be drawn
  unseen(): unknown[]; past(): unknown[];          // and what has happened up to where the picture is                             // what happened in the steps the picture has not come to
}
const DRILL = 8, AHEAD = 75, AGAIN = 4;                       // how far ahead of the picture it is worked out, s; and how much there has to be again before a picture that had caught up goes on

// The helper is started before it is wanted (when the list of disasters is opened), with the physics engine already in it; and where the building is known by then, with the building set
// up and settled too. None of that has anything to do with how a disaster turns out: it is only there sooner.
let spare: Worker | null = null, spareHas: { raw: unknown; soft: boolean; where: string } | null = null;
/** The same building, but for what parts at rest creep by between one look and the next (millimetres at most): the disaster starts from how the helper has it, so that changes nothing that can be seen. */
let nearWhy = '';
function near(a: unknown, b: unknown, live = false): boolean {      // (live: what a part carries just now, which is never quite still)
  if (typeof a === 'number' && typeof b === 'number') { const ok = Math.abs(a - b) <= (live ? 50 + 0.1 * Math.max(Math.abs(a), Math.abs(b)) : 1e-2) || (a !== a && b !== b); if (!ok) nearWhy = `${live ? 'live ' : ''}${a} / ${b}`; return ok; }
  if (a === b) return true; if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b) || Array.isArray(a) || Array.isArray(b)) {
    if (!(ArrayBuffer.isView(a) || Array.isArray(a)) || !(ArrayBuffer.isView(b) || Array.isArray(b))) return false;
    const x = a as unknown as ArrayLike<unknown>, y = b as unknown as ArrayLike<unknown>; if (x.length !== y.length) return false; for (let i = 0; i < x.length; i++) if (!near(x[i], y[i], live)) return false; return true;
  }
  const A = a as Record<string, unknown>, B = b as Record<string, unknown>, ka = Object.keys(A).filter((k) => k !== 'bend' && A[k] !== undefined), kb = Object.keys(B).filter((k) => k !== 'bend' && B[k] !== undefined); if (ka.length !== kb.length) return false;
  for (const k of ka) if (!near(A[k], B[k], live)) return false; return !(A.bend && B.bend) || near(A.bend, B.bend, true);      // (a part that carries next to nothing has no word about it at all)
}
export function warmUp(simd: boolean, scene?: { raw: unknown; enc: unknown; soft: boolean; where: string; land: LandGrid | null }) {
  if (typeof Worker === 'undefined') return;
  try {
    if (!spare) { spare = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }); spareHas = null; spare.onerror = () => { spare = null; spareHas = null; }; spare.postMessage({ t: 'warm', simd } satisfies ToWorker); }
    if (scene && !(spareHas && spareHas.soft === scene.soft && spareHas.where === scene.where && near(spareHas.raw, scene.raw))) { spareHas = { raw: scene.raw, soft: scene.soft, where: scene.where }; spare.postMessage({ t: 'scene', simd, saved: scene.enc, soft: scene.soft, land: scene.land } satisfies ToWorker); }
  } catch { spare = null; spareHas = null; }
}
export function coolDown() { spare?.terminate(); spare = null; spareHas = null; }
/** A building as a short name: two scenes with the same parts in the same places, of the same stuff and painted the same, have the same one. */
export function sceneKey(enc: unknown): string {
  const text = JSON.stringify(enc, (_k, x: unknown) => (typeof x === 'number' ? Math.round(x * 1e4) / 1e4 : ArrayBuffer.isView(x) ? Array.from(x as unknown as ArrayLike<number>, (n) => Math.round(n * 1e4) / 1e4) : x));
  let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (b >>> 0).toString(36) + (a >>> 0).toString(36) + text.length.toString(36);
}

// How much work each disaster was, second by second: remembered from one time to the next (in this browser) for the same disaster on a building of the same size, so that it is
// known exactly how much of a head start it needs. c[k]: the seconds the helper had been at it when it had worked out the first k + 1 seconds of the disaster.
const PACES = 'lab-paces'; let paces: Record<string, number[]> | null = null;
function paceOf(key: string, set?: number[]): number[] | null {
  if (!paces) { paces = {}; try { const v = JSON.parse(localStorage.getItem(PACES) ?? '{}') as Record<string, number[]>; if (v && typeof v === 'object') paces = v; } catch { /* none kept */ } }
  if (set) { delete paces[key]; paces[key] = set; const keys = Object.keys(paces); for (const k of keys.slice(0, Math.max(0, keys.length - 40))) delete paces[k]; try { localStorage.setItem(PACES, JSON.stringify(paces)); } catch { /* not kept */ } return set; }
  const had = paces[key]; return Array.isArray(had) && had.length > 3 ? had : null;
}
export function createReplay(o: {
  sim: Sim; enc: unknown; raw: unknown; key: string; first: Part[]; hazard: Omit<HazardOptions, 'still'>; preload: number; simd: boolean; soft: boolean;      // enc: the scene as it is sent (ship.ts); key: its short name
  where: string; land: LandGrid | null;            // the place it happens at (a name for it as it is now, and its land and water), or the lab
  stored?: Card;                                   // a kept one: it is shown from what was written down, and nothing is worked out
  smart?: boolean;                                 // it may start before all of `preload` is there, when the helper is plainly faster than the disaster happens
  practise: boolean;                               // run through it with care out of sight before it is shown (false: quickly, where the graphics card has had the like already)
  ready(): boolean;                                // is everything else that the first picture needs there?
  onInfo(i: ShowInfo): void; onJump(by: number, first: boolean): void;      // (first: back to the start after the run through that nobody saw: nothing of that is kept)
  onOver(): void; onFail(why: string): void;
  onMissed(t: number, e: unknown): void; onSettled(): void;      // ... or, of steps further back, only what broke in them (at that moment of the show), and then: that was all of it
  onPass(dt: number): void;                        // steps that had not been seen yet have been gone through on the way to somewhere else: what broke in them is to leave what it leaves
}): Replay {
  const { sim } = o, firstLinks = [...sim.links], puppet = createPuppet(sim, o.first), shown = createShown(o.hazard.kind, HAZARDS[o.hazard.kind].levels[o.hazard.level]);
  // (the steps that are kept: the first of them is number `base`. When there are more than the memory should hold, the oldest go, and the picture cannot go back that far any more.)
  const takes: Take[] = [], CAP = (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 220 : 700) * 1e6, at = (i: number) => takes[i - base], count = () => base + takes.length; let base = 0, bytes = 0, trimmed = 0, made = 0, clock = 0, over = false, closed = false, state: ShowInfo['state'] = 'loading', total: number | null = null, rate = 0, since = performance.now(), told = 0;
  const began = performance.now(), stats = { work: 0, steps: 0, wall: 0, prep: 0, warm: 0 }; let final: Ending | null = null, wanted: ((e: Ending) => void) | null = null, asked = o.preload, raw: { state: unknown; faults: unknown; secs: number } | null = null, mine: Card | null = o.stored ?? null, saving: number | null = null;
  const spared = !!spare && !o.stored, had = !o.stored && !!spare && !!spareHas && spareHas.soft === o.soft && spareHas.where === o.where && near(spareHas.raw, o.raw), worker = o.stored ? null : spare ?? new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }), say = (m: ToWorker) => worker?.postMessage(m); if (!o.stored) { spare = null; spareHas = null; }
  // Before the first picture is shown, what has been worked out is run through once out of sight, several times as fast as it happens: the graphics card then has every model, picture and
  // shader it is going to need, and nothing has to be fetched or made while somebody watches.
  let drilled = false, rewound = false, high = -1; /* (high: the furthest step that has been shown with all that happened in it) */ const drill = o.practise ? DRILL : DRILL * 4;      // (where the graphics card has had the like already, a quick look through is enough: every new piece is still drawn once before it is shown)
  // How much has to be there before it starts. What was asked for, at most; less where less is plainly enough. While it is shown, a second of it is used up every second, and the
  // helper goes on working meanwhile. The head start has to cover what the helper falls behind by where the disaster is at its heaviest.
  //   Where this disaster has been worked out to its end before on a building of this size, that is known second by second: the head start is what that run would have needed, with
  //   four tenths more, at the speed the helper has today.
  //   Otherwise it is taken that the helper may yet get as slow as six tenths of what it has done so far, since the most breaks later, and that the disaster lasts a minute and a half.
  // (Should it fall behind after all, the picture waits for it a moment, as it does anyway.)
  const paceKey = `${o.hazard.kind}|${o.hazard.level}|${o.where.split('|')[0]}|${o.first.length}`, known = o.stored || !o.smart ? null : paceOf(paceKey), cum: number[] = [];      // cum[k]: ms of work on second k of it, this time
  let firstAt = 0, pace = 0, needAt = -1, needIs = 0;
  const loaded = () => count() / HZ, need = () => {
    const all = total !== null ? Math.min(o.preload, total) : o.preload; if (!o.smart) return all; if (o.stored) return Math.min(all, 8);
    const l = loaded(), sec = Math.floor(l); if (sec < 4) return all; if (sec === needAt) return Math.min(all, needIs); needAt = sec;
    if (known) {
      let now = 0; for (let k = 0; k < sec && k < cum.length; k++) now += cum[k] ?? 0; const ref = known[Math.min(sec, known.length) - 1], scale = Math.min(3, Math.max(0.6, now / 1000 / Math.max(0.05, ref)));      // (how much slower or faster the helper is today)
      let behind = 0; for (let k = 0; k < known.length; k++) behind = Math.max(behind, scale * known[k] - (k + 1)); behind = 1.4 * behind + 1; let b = 0; while (b < known.length && scale * known[b] < behind) b++;
      needIs = Math.max(6, b + 1);
    } else {
      const wall = firstAt ? (performance.now() - firstAt) / 1000 : 0; if (wall >= 3 && l >= 8) { const r = Math.min(rate, l / wall); pace = pace ? pace + (r - pace) * 0.3 : r; }
      needIs = pace ? Math.max(10, (1 - 0.6 * pace) * Math.max(0, 90 - l)) : all;
    }
    return Math.min(all, needIs);
  };
  function info(): ShowInfo {
    const l = loaded(); let share = 1, left: number | null = null;
    if (state === 'loading') { const n = need(); { const end = Math.min(count(), Math.ceil(n * HZ)); share = Math.min(1, 0.9 * Math.min(1, l / n) + 0.1 * (rewound ? 1 : Math.min(1, Math.max(0, puppet.at) / Math.max(1, end)))); } { const el = (performance.now() - began) / 1000, r = el > 1.2 && l > 0.2 ? l / el : 0; left = r > 0.02 ? Math.max(0, (n - l) / r) + (rewound ? 0 : 0.6) : null; } }
    else if (state === 'waiting') { const n = Math.min(AGAIN, total !== null ? total - clock : AGAIN); share = Math.min(1, Math.max(0, (l - clock) / Math.max(0.1, n))); left = rate > 0.05 ? Math.max(0, (n - (l - clock)) / rate) : null; }
    else if (state === 'ending') { share = total !== null ? 1 : 0; left = null; }
    return { state, share, left, at: clock, loaded: l, total, saving, saved: !!mine?.saved, from: base / HZ, marks };
  }
  const tell = (now = false) => { if (closed) return; const t = performance.now(); if (!now && t - told < 90) return; told = t; o.onInfo(info()); };
  const ended = (m: { state: unknown; faults: unknown; secs: number }) => {
    const r = createReceiver(() => null), st = r.open(m.state) as Saved, faults = (r.open(m.faults) as Fault[]).map((f) => ({ ...f, a: o.first[f.a]?.id ?? -1, b: f.b === null ? null : o.first[f.b]?.id ?? -1, link: firstLinks[f.link]?.id ?? -1 }));
    raw = m; final = { state: st, faults }; over = true; total = m.secs; const w = wanted; wanted = null; w?.(final); for (const f of whole.splice(0)) f();
  };
  const whole: (() => void)[] = [];
  // (worked out to its end: how much work each second of it was is kept for the next time)
  const remember = () => { if (o.stored || base > 0 || cum.length < 4) return; const c: number[] = []; let a = 0; for (let k = 0; k < cum.length; k++) { a += cum[k] ?? 0; c.push(Math.round(a / 10) / 100); } paceOf(paceKey, c); };
  if (worker) {
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data; if (m.t === 'final') { ended(m); if (closed) worker.terminate(); return; } if (closed && !whole.length) return;      // (closed, but being saved: the rest of it is still wanted)
      if (m.t === 'takes') {
        const t = performance.now(), secs = m.takes.length / HZ, r = secs / Math.max(1e-3, (t - since) / 1000); since = t; rate = rate ? rate + (r - rate) * 0.15 : r;
        stats.work += m.ms; stats.steps += m.takes.length; stats.wall = t - began; if (!firstAt) firstAt = t - m.ms;
        { const each = m.ms / Math.max(1, m.takes.length); for (const T of m.takes) { takes.push(T); bytes += T.bytes; const k = Math.floor(T.i / HZ); cum[k] = (cum[k] ?? 0) + each; } } if (m.over) { over = true; total = loaded(); remember(); }
        tell();
      } else if (m.t === 'failed') { console.error('3D Lab: the disaster could not be worked out ahead.', m.why); o.onFail(m.why); }
    };
    worker.onerror = (e) => { if (!closed) o.onFail(e.message || 'the helper did not start'); };
    stats.warm = had ? 1 : spared ? -1 : 0; if (spared && !had) (stats as { why?: string }).why = nearWhy; say({ t: 'begin', simd: o.simd, saved: had ? undefined : o.enc, hazard: o.hazard, until: o.preload, soft: o.soft, land: had ? undefined : o.land });
  } else {
    // a kept one: its steps come out of the drawer, a run at a time, never much further ahead than they are needed
    const c = o.stored!; total = c.steps / HZ; void (async () => {
      try {
        for (let i = 0; i < c.runs && !closed; i++) { const list = await readRun(c.id, i); if (!list) throw new Error('part of it is missing'); for (const T of list) { takes.push(T); bytes += T.bytes; } stats.steps += list.length; tell(); while (!closed && loaded() - clock > Math.max(o.preload, AHEAD) + 4 && (state as string) !== 'ending') await new Promise((r) => setTimeout(r, 200)); }
        if (closed) return; const e = await extra(c.id, 'end'); if (!e) throw new Error('its end is missing'); ended(thaw(await unsqueeze(e)) as { state: unknown; faults: unknown; secs: number }); total = loaded(); void change(c.id, (x) => { x.used = Date.now(); }).catch(() => undefined); tell(true);
      } catch (e) { if (!closed) { console.error('3D Lab: a kept disaster could not be read.', e); o.onFail(e instanceof Error ? e.message : String(e)); } }
    })();
  }

  const marks: number[] = [], BROKE = new Set(['fracture', 'crush', 'shatter', 'unlink', 'buckle']);
  // How much of its strength each part had in use, second by second (the most within the second), as far as it has been worked out: for the graph of a part.
  const inUse = new Map<number, number[]>();
  const noteUse = (T: Take) => { const r = T.nums; if (!r) return; const sec = Math.floor(T.i / HZ); for (let k = 0, j = 2; k < r.id.length; k++, j += NUM) { const u = r.v[j]; if (!(u >= 0)) continue; let a = inUse.get(r.id[k]); if (!a) inUse.set(r.id[k], (a = [])); if (!(a[sec] >= u)) a[sec] = u; } };
  const ready = (T: Take) => { puppet.prepare(T); noteUse(T); const ev = T.x?.events as { type: string; first?: boolean }[] | undefined; if (!ev?.length) return; let n = 0; for (const e of ev) if (BROKE.has(e.type) || (e.type === 'smash' && e.first)) n++; if (n) { const k = Math.floor(T.i / HZ); while (marks.length <= k) marks.push(0); marks[k] += n; } };
  const show = (T: Take, news: boolean) => { if (T.i >= made) { for (let i = made; i <= T.i; i++) ready(at(i)); made = T.i + 1; } puppet.apply(T, news); shown.heed(T); };
  function work(ms: number) {
    const t = performance.now(); while (made < count() && performance.now() - t < ms) ready(at(made++)); stats.prep += performance.now() - t;
    if (bytes > CAP && t - trimmed > 2000) { trimmed = t; let k = Math.min(made, Math.floor((clock - 10) * HZ)); while (k > base && !at(k).key) k--; if (k > base) { for (let i = base; i < k; i++) bytes -= at(i).bytes; takes.splice(0, k - base); base = k; } }
    if (state === 'loading' && (loaded() >= need() || over) && made >= Math.min(count(), Math.ceil(need() * HZ)) && takes.length && drilled) { if (!rewound) { rewound = true; go(0, true); } else if (o.ready()) { state = 'playing'; tell(true); } }
    else if (state === 'waiting' && (over || loaded() - clock >= AGAIN)) { state = 'playing'; tell(true); }
    else if (state === 'loading' || state === 'waiting') tell();
  }
  function step(dt: number) {
    work(state === 'playing' ? 3 : 14);
    if (state === 'loading' && takes.length && !rewound) {      // (the run through goes along as it is being worked out, and is done a moment after the last of it has come)
      const end = Math.min(count(), Math.ceil(need() * HZ)) - 1, to = Math.min(made - 1, end, Math.max(base - 1, puppet.at) + drill); let news = false; for (let i = Math.max(base, puppet.at + 1); i <= to; i++) { show(at(i), true); news = true; }
      drilled = (loaded() >= need() || over) && puppet.at >= end; if (news) return { news, by: 1, dt: drill / HZ };
    }
    if (state !== 'playing' || dt <= 0) { if (state === 'playing') tell(); return { news: false, by: 1, dt: 0 }; }      // (standing still, more of it is still being worked out: the line of time shows that)
    const last = count() - 1; if (clock + AHEAD > asked && !over && bytes < 1.15 * CAP) { asked = clock + AHEAD + 5; say({ t: 'more', until: asked }); }
    let to = Math.floor((clock + dt) * HZ), news = false; if (to > last) { if (!over) { state = 'waiting'; tell(true); if (asked < clock + AHEAD) say({ t: 'more', until: (asked = clock + AHEAD) }); return { news: false, by: 1, dt: 0 }; } to = last; }
    clock = Math.min(clock + dt, (last + 1) / HZ); for (let i = Math.max(base, puppet.at + 1); i <= to; i++) { show(at(i), true); news = true; } if (puppet.at > high) high = puppet.at;
    if (over && to >= last && clock >= (last + 1) / HZ - 1e-6) queueMicrotask(() => { if (!closed) o.onOver(); });
    tell(); return { news, by: Math.min(1, dt * HZ), dt };
  }
  function go(to: number, first = false) {
    const i = Math.max(base, Math.min(count() - 1, Math.floor(to * HZ))); if (!takes.length) return; for (let k = made; k <= i; k++) ready(at(k)); made = Math.max(made, i + 1);
    const heed = (j: number) => { for (let k = Math.max(base, j - 13); k < j; k++) { const T = at(k); if (T.wind || T.flow || T.flow0 || T.readout) shown.heed(T); } shown.heed(at(j)); };
    if (i > high + 1 && rewound) {
      // On to a moment that has never been shown, over steps that have not been either: what broke in them is to leave its crumbs where it would have. (Only the first time: after that those lie there.)
      // The last second and a half before that moment is gone through step by step, without a picture. Of what lies further back only what broke is taken, each piece where it was written down
      // to be as it came off, and its crumbs are let fall: that takes as long as there was breaking, and not as long as there was time.
      const from = Math.max(base, high), split = Math.max(from, i - 90);
      if (split > from) {
        puppet.seek(takes, split - base);
        for (let k = from + 1; k <= split; k++) { const T = at(k), evs = T.x?.events; if (!evs?.length) continue; for (const e of evs) { const E = e as { parts?: (Part | null)[]; part?: Part | null }, undo = puppet.posed(T, E.parts ?? (E.part ? [E.part] : [])); o.onMissed(T.t, e); undo(); } }
        o.onSettled();
      } else if (puppet.at !== from) puppet.seek(takes, from - base);
      let n = 0; for (let k = split + 1; k <= i; k++) { puppet.apply(at(k), true); if (++n === 6 || k === i) { o.onPass(n / HZ); n = 0; } } heed(i); high = i;
    } else { puppet.seek(takes, i - base); heed(i); if (i > high) high = i; }
    const was = clock; clock = i / HZ; if (state === 'waiting') state = 'playing'; o.onJump(clock - was, first); tell(true);
  }
  return {
    shown, get info() { return info(); }, stats, get lull() { return state === 'loading' && !rewound && puppet.at >= Math.min(made, count()) - 1 && !(loaded() >= need() || over); }, get at() { return clock; }, step, work,
    /** How much of their strength these parts (one, or one and what it broke into) had in use in each second so far: the most of any of them. */
    series: (list: Part[]) => {
      const n = Math.ceil(loaded()), out = new Array<number>(n).fill(0); for (const o of list) { const id = puppet.numberOf(o); if (id === undefined) continue; const a = inUse.get(id); if (!a) continue; let last = 0; for (let k = 0; k < n; k++) { const u = a[k]; if (u !== undefined) last = u; if (last > out[k]) out[k] = last; } }
      return out;
    },
    speedOf: (o: Part) => { const v = puppet.speedOf(o); return v ? Math.hypot(v[0], v[1], v[2]) : 0; },
    has: (o: Part) => puppet.has(o), solid: (o: Part) => puppet.solid(o),
    eased() {
      const dt = 1 / HZ, kM = 1 - Math.exp(-dt / 1.6), kR = 1 - Math.exp(-dt / 1.4), kT = 1 - Math.exp(-dt / 0.9); let mood = 0, rain = 0, wet = 0, twister = 0;
      for (let k = base, to = Math.min(puppet.at, count() - 1); k <= to; k++) { const r = at(k).run, on = r.done ? 0 : 1; mood += (on - mood) * kM; rain += ((on ? r.rain : 0) - rain) * kR; wet = Math.min(1, Math.max(0, wet + dt * (rain > 0.05 ? rain / 4 : -1 / 14))); twister += ((on && r.vortex ? 1 : 0) - twister) * kT; }
      return { mood, rain, wet, twister };
    },
    recent(secs) { const out: { e: unknown; age: number }[] = [], to = Math.min(puppet.at, count() - 1, made - 1); for (let k = Math.max(base, to - Math.ceil(secs * HZ)); k <= to; k++) for (const e of at(k).x?.events ?? []) out.push({ e, age: (to - k) / HZ }); return out; },
    back: (s) => go(Math.max(0, clock - s)), seek: (t) => { if (state === 'playing' || state === 'waiting') go(Math.max(0, Math.min(t, loaded() - 1 / HZ))); }, again: () => { if (base > 0) return false; go(0); return true; },
    toEnd: () => new Promise<Ending>((done) => { if (final) { done(final); return; } wanted = done; state = 'ending'; say({ t: 'end' }); tell(true); }),
    get card() { return mine; },
    async save(about, most) {
      if (mine?.saved) return mine; if (saving !== null) throw new Error('It is being saved already.'); if (base > 0) throw new Error('This one is too long to save.');
      saving = 0; tell(true);
      try { void navigator.storage?.persist?.(); } catch { /* the browser decides */ }      // (what is saved should not be cleared away by the browser when it wants room)
      try {
        if (!raw) { if (closed) throw new Error('It was closed before it had been worked out to its end.'); say({ t: 'more', until: 1e9 }); asked = 1e9; await new Promise<void>((yes) => whole.push(yes)); }
        if (base > 0 || !raw) throw new Error('This one is too long to save.');
        const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, scene = await squeeze(freeze(o.enc)); if (scene.size + bytes * 0.5 > most) throw new Error('There is no room left for saved disasters. Delete one, or allow them more room in the settings.');
        const c: Card = { ...about, id, key: o.key, v: VAULT_V, made: Date.now(), used: Date.now(), steps: 0, runs: 0, bytes: scene.size, whole: false, saved: true };
        try {
          await putCard(c); await putExtra(id, 'scene', scene); const w = createWriter(id), n = takes.length;
          for (let i = 0; i < n; i++) { const { x: _x, ...T } = takes[i]; void _x; w.add(T as Take); if (i % 40 === 39) { saving = 0.95 * i / n; tell(); await new Promise((r) => setTimeout(r, 0)); if (w.broken) break; } }
          if (!(await w.close(freeze(raw)))) throw new Error('There was no room to save it.');
        } catch (e) { await drop(id).catch(() => undefined); throw e; }
        mine = (await change(id, () => undefined)) ?? c; return mine;
      } finally { saving = null; if (!closed) tell(true); }
    },
    coming(secs) { const out: Part[] = [], to = Math.min(made, count(), Math.max(base, puppet.at + 1) + Math.ceil(secs * HZ)); for (let i = Math.max(base, puppet.at + 1); i < to; i++) for (const b of at(i).born ?? []) { const o = puppet.part(b.id); if (o) out.push(o); } return out; },
    past() { const out: unknown[] = []; for (let i = base; i <= Math.min(puppet.at, count() - 1); i++) for (const e of at(i).x?.events ?? []) out.push(e); return out; },
    unseen() { const out: unknown[] = []; for (let i = Math.max(base, puppet.at + 1); i < count(); i++) { if (i >= made) { ready(at(i)); made = i + 1; } for (const e of at(i).x?.events ?? []) out.push(e); } return out; },
    close() { if (closed) return; closed = true; if (worker && !(whole.length && !raw)) worker.terminate(); puppet.leave(); },      // (one that is being saved is worked out to its end first, and the helper goes when that is done)
  };
}
