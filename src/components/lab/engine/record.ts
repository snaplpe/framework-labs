// A disaster worked out ahead of the picture. Where the physics runs (beside the page) every step is written down as what has changed that can be seen: where each part is, how it is bent
// and how hard it works, what has broken off and what has gone, the fixings, the cars' dents, and the weather. Where it is drawn, the same scene is moved to match, step by step, without any
// physics: a puppet of the real thing. Every so many steps everything is written down whole (a key), so that the picture can go back as well as on.
import { isChunk, isMember, NS, type Contact, type Link, type Member, type Part, type Sim, type SimEvent } from './sim.ts';
import type { HazardRun } from './hazards.ts';
import { putBack, saveOne, type SavedPart } from './state.ts';
import { createReceiver, createShipper } from './ship.ts';
import { newCar, type Car, type Dent, type Wheel } from './cars.ts';
import { PIECES } from './pieces.ts';
import type { Crane } from './lift.ts';
import type { Water } from './water.ts';

export const HZ = 60, KEY = 90;                   // steps a second; and how many from one key to the next
export const NUM = 20;
const S = NS + 1, POSE = 7, BEND = 9 * S, FIRE = 6, USE = 3, HIT = 7, WHEEL = 10, MOST_HITS = 200;
const MODES = ['bending', 'compression', 'shear', 'buckling'];
const AIR = { nx: 17, ny: 6, nz: 15, step: 6, ys: [0.3, 1.5, 4, 9, 18, 36] };      // where the wind is written down: every six metres, at six heights

type Rows = { id: Int32Array; v: Float32Array };
export interface Born { id: number; part: unknown; label: string; stem?: number; root?: number; piece?: boolean; of?: number }      // of: the part it is a piece of, by the number that part has here
export interface LinkBorn { id: number; a: number; b: number; pa: number[]; na: number[]; ta: number[]; len: number; wide: number; fixing: unknown; count: number; Tcap: number; Vcap: number; fits?: unknown; firm?: number; deck?: boolean }
export interface CarRow { id: number; ver: number; u?: Int16Array; uk?: number; hurt?: Int16Array; hk?: number; w?: Float32Array; paint: number; burst: number }      // u, hurt: the dents, in sixteen-bit steps of uk and hk
export interface Wind { at: [number, number]; v: Float32Array }
/** One step, as the picture needs it. */
export interface Take {
  i: number; t: number; key: boolean; ground: [number, number, number]; deck: unknown;
  born?: Born[]; died?: number[]; alive?: Int32Array;
  pose?: Rows; nums?: Rows; fire?: Rows;
  bend?: { id: Int32Array; q: Int16Array; k: Float32Array };      // how members are bent: each of the nine rows of numbers as sixteen-bit steps of its own size
  carBorn?: { id: number; kind: string; seed: number }[];
  rigs?: [number, number, number][];               // which car a part is (or is the rest of), and which dent it carries
  cars?: CarRow[]; dents?: { id: number; dent: unknown }[];
  linkBorn?: LinkBorn[]; linkDied?: number[]; linkAlive?: Int32Array; use?: Rows;
  hits?: Float32Array; events?: unknown[];
  run: { time: number; done: boolean; rain: number; clock: number; vortex: unknown; flames: unknown; ufos: unknown; water: unknown; crane: unknown };
  readout?: [string, string][]; wind?: Wind;
  flow0?: { nx: number; ny: number; dx: number; s0: number; t0: number; centre: number[]; dir: number[]; side: number[]; floor: number; sea: boolean; zb: Float32Array };      // water: the net it is worked out on
  flow?: { eta: Int16Array; U: Int16Array; V: Int16Array; foam: Uint8Array; hits: number[]; time: number; high: number };      // and how it stands on that, in millimetres and millimetres a second, ten times a second
  bytes: number;
  x?: { events: unknown[]; deck: unknown; crane: unknown };      // what came packed, unpacked where it is shown (the step itself stays as it came, so that it can be kept)
}

// (sixteen-bit steps come in sizes that are powers of two: the same row keeps the same size of step from one time to the next, and what has not changed is then the same number)
const step2 = (top: number) => (top > 0 ? Math.pow(2, Math.ceil(Math.log2(top / 32767))) : 1e-30);
const pack16 = (a: Float32Array): [Int16Array, number] => { let top = 0; for (let k = 0; k < a.length; k++) { const x = Math.abs(a[k]); if (x > top) top = x; } const one = step2(top), q = new Int16Array(a.length); for (let k = 0; k < a.length; k++) q[k] = Math.round(a[k] / one); return [q, one]; };
const rows = (ids: number[], vals: number[]): Rows | undefined => (ids.length ? { id: Int32Array.from(ids), v: Float32Array.from(vals) } : undefined);
const far = (a: number, b: number) => Math.abs(a - b) > 0.01 * Math.max(Math.abs(a), Math.abs(b)) + 1e-12 || a !== a;
const sigOf = (o: Part) => (isMember(o) ? `m${o.L}|${o.uo}` : isChunk(o) ? `c${o.cells.length}` : `b${o.kind}|${o.dims[0]}|${o.dims[1]}|${o.dims[2]}`);
const BENDS = ['u', 'v', 'w', 'a', 'b', 'util', 'Mz', 'My', 'N'] as const, FINE = [2e-4, 2e-4, 2e-4, 2e-4, 2e-4, 0.01, 1, 1, 1], REL = [0.02, 0.02, 0.02, 0.02, 0.02, 0, 0.03, 0.03, 0.03];      // how far one of them may be out before it is written down again: a fifth of a millimetre, or a fiftieth of the most there is

/** Writes the steps down. `first`: the parts of the scene as it was saved, in that order. */
export function createRecorder(sim: Sim, first: Part[]) {
  const ids = new Map<Part, number>(), live = new Set<Part>(), ship = createShipper((o) => ids.get(o as Part) ?? ('wp' in o && 'body' in o ? -1 : undefined));
  const numberOf = new Map<number, number>(), wholeOf = (o: Part): number | undefined => { const r = isChunk(o) ? (o.from as { root?: number }).root ?? o.from.id : o.root; return r === undefined || r === o.id ? undefined : numberOf.get(r); };      // (the physics numbers its parts otherwise than they are numbered here)
  first.forEach((o, i) => { ids.set(o, i); live.add(o); numberOf.set(o.id, i); }); let next = first.length, n = 0;
  interface Memo { sig: string; pose: Float32Array; nums: Float32Array; bend: Float32Array | null; fire: number[] | null; car: number; dent: number }
  const memo = new Map<number, Memo>(), carId = new Map<Car, number>(), dentId = new Map<Dent, number>(), carMemo = new Map<number, { ver: number; w: Float32Array; paint: number; burst: number }>();
  const linkId = new Map<Link, number>(), linkLive = new Set<Link>(), linkMemo = new Map<number, Float32Array>(); sim.links.forEach((l, i) => { linkId.set(l, i); linkLive.add(l); }); let nextLink = sim.links.length;
  let flowSent = false; const q16 = (a: Float32Array) => { const o = new Int16Array(a.length); for (let k = 0; k < a.length; k++) o[k] = Math.max(-32767, Math.min(32767, Math.round(a[k] * 1000))); return o; };
  const sc = { n: 0, pI: new Int32Array(0), pV: new Float32Array(0), nI: new Int32Array(0), nV: new Float32Array(0), bI: new Int32Array(0), bQ: new Int16Array(0), bK: new Float32Array(0) };
  const num = new Float64Array(NUM), bendNow = new Float32Array(BEND), tops = new Float64Array(9);

  function take(run: HazardRun | null): Take {
    const key = n % KEY === 0, T: Take = { i: n, t: n / HZ, key, ground: [...sim.groundAt()] as [number, number, number], deck: ship.once(sim.deckAt()), run: { time: 0, done: true, rain: 0, clock: 0, vortex: null, flames: null, ufos: null, water: null, crane: null }, bytes: 200 };
    const N = sim.objects.length; if (sc.n < N) { sc.n = N + 64; sc.pI = new Int32Array(sc.n); sc.pV = new Float32Array(POSE * sc.n); sc.nI = new Int32Array(sc.n); sc.nV = new Float32Array(NUM * sc.n); sc.bI = new Int32Array(sc.n); sc.bQ = new Int16Array(BEND * sc.n); sc.bK = new Float32Array(9 * sc.n); }
    const { pI, pV, nI, nV, bI, bQ, bK } = sc; let pN = 0, nN = 0, bN = 0; const born: Born[] = [], died: number[] = [], carBorn: { id: number; kind: string; seed: number }[] = [], fI: number[] = [], fV: number[] = [], rigs: [number, number, number][] = [], cars: CarRow[] = [], dents: { id: number; dent: unknown }[] = [];
    const now = new Set<Part>(sim.objects); for (const o of live) if (!now.has(o)) { live.delete(o); const id = ids.get(o)!; died.push(id); memo.delete(id); }
    for (const o of sim.objects) {
      let id = ids.get(o), m = id === undefined ? undefined : memo.get(id); const sig = sigOf(o);
      if (id !== undefined && m && m.sig !== sig) { died.push(id); memo.delete(id); id = undefined; m = undefined; }      // (it is another thing now: the old one goes and this one comes)
      if (id === undefined || !live.has(o)) { id = next++; ids.set(o, id); live.add(o); numberOf.set(o.id, id); memo.delete(id); m = undefined; born.push({ id, part: ship.keep(saveOne(sim, o)), label: o.label, stem: o.stem, root: o.root, of: wholeOf(o), piece: isMember(o) ? o.piece : undefined }); }
      if (!m) { m = { sig, pose: new Float32Array(POSE).fill(NaN), nums: new Float32Array(NUM).fill(NaN), bend: isMember(o) ? new Float32Array(BEND).fill(NaN) : null, fire: null, car: -2, dent: -2 }; memo.set(id, m); }
      if (key) { m.pose.fill(NaN); m.nums.fill(NaN); m.bend?.fill(NaN); if (m.fire) m.fire[0] = NaN; m.car = m.dent = -2; }
      // where it is
      { const p = m.pose, w = o.wp, q = o.wr; if (!(Math.abs(w[0] - p[0]) + Math.abs(w[1] - p[1]) + Math.abs(w[2] - p[2]) + Math.abs(q.x - p[3]) + Math.abs(q.y - p[4]) + Math.abs(q.z - p[5]) + Math.abs(q.w - p[6]) <= 1.5e-5)) { p[0] = w[0]; p[1] = w[1]; p[2] = w[2]; p[3] = q.x; p[4] = q.y; p[5] = q.z; p[6] = q.w; pI[pN] = id; pV.set(p, POSE * pN++); } }
      // how hard it works
      {
        const b = o as Partial<Member> & { broken?: boolean; crumb?: boolean; kitU?: number; hit?: number };
        num[0] = o.load; num[1] = o.sigma; num[2] = o.maxUtil; num[3] = o.k.s; num[4] = o.k.e; num[5] = (o.cl.asleep ? 1 : 0) | (o.cl.anchored ? 2 : 0) | (o.ghost ? 4 : 0) | (b.broken ? 8 : 0) | (b.buckled ? 16 : 0) | (b.yielded ? 32 : 0) | (b.crumb ? 64 : 0);
        num[6] = b.kitU ?? 0; num[7] = b.maxK ?? 0; num[8] = b.mode ? MODES.indexOf(b.mode) : 0; num[9] = b.cap ?? 0; num[10] = b.tension ?? 0; num[11] = b.tensionK ?? 0; num[12] = b.tensionAt?.[0] ?? 0; num[13] = b.tensionAt?.[1] ?? 0; num[14] = b.axial ?? 0; num[15] = b.Pcr ?? 0; num[16] = b.defl ?? 0; num[17] = b.set ?? 0; num[18] = b.tearK ?? 0; num[19] = b.hit ?? 0;
        const was = m.nums; let ch = false; if (key || (n + id) % 3 === 0 || was[5] !== num[5] || was[8] !== num[8]) for (let k = 0; k < NUM; k++) if (far(was[k], num[k])) { ch = true; break; } if (ch) { was.set(num); nI[nN] = id; nV.set(was, NUM * nN++); }
      }
      // how it is bent
      if (m.bend && isMember(o)) {
        const was = m.bend, due = key || (n + id) % 3 === 0; let ch = false;
        for (let a = 0; a < 9; a++) { const src = o[BENDS[a]] as Float32Array; let top = 0; for (let k = 0; k < S; k++) { const x = Math.abs(src[k]); if (x > top) top = x; } tops[a] = top; const tol = Math.max(FINE[a], REL[a] * top) * (due ? 1 : 10); for (let k = 0, j = a * S; k < S; k++, j++) { bendNow[j] = src[k]; if (!(Math.abs(src[k] - was[j]) <= tol)) ch = true; } }
        if (ch) { was.set(bendNow); bI[bN] = id; for (let a = 0, y = BEND * bN; a < 9; a++) { const one = step2(tops[a]); bK[9 * bN + a] = one; for (let k = 0, j = a * S; k < S; k++, j++) bQ[y + j] = Math.round(bendNow[j] / one); } bN++; }
      }
      // a fire
      { const f = o.fire, was = m.fire; if (f) { const r = [f.T, f.burning ? 1 : 0, f.since, f.char, f.out ? 1 : 0, f.mins ?? -1]; if (!was || r.some((x, k) => far(was[k], x))) { m.fire = r; fI.push(id); fV.push(...r); } } else if (was) { m.fire = null; fI.push(id); fV.push(-1, 0, 0, 0, 0, -1); } }
      // a car, or a piece of one
      if (!isMember(o) && (o.car || o.dent || m.car !== -1 || m.dent !== -1)) {
        let c = -1, d = -1; if (o.car) { c = carId.get(o.car) ?? -1; if (c < 0) { c = carId.size; carId.set(o.car, c); carBorn.push({ id: c, kind: o.car.kind, seed: o.car.seed }); } }
        if (o.dent) { d = dentId.get(o.dent) ?? -1; if (d < 0) { d = dentId.size; dentId.set(o.dent, d); dents.push({ id: d, dent: ship.keep(o.dent) }); } }
        if (c !== m.car || d !== m.dent) { m.car = c; m.dent = d; rigs.push([id, c, d]); }
        if (o.car) {
          const car = o.car, cm = carMemo.get(c) ?? { ver: -1, w: new Float32Array(WHEEL * car.wheels.length).fill(NaN), paint: NaN, burst: NaN }; carMemo.set(c, cm); if (key) { cm.ver = -1; cm.w.fill(NaN); }
          const w = new Float32Array(cm.w.length); car.wheels.forEach((wh: Wheel, k) => { const j = k * WHEEL; w[j] = wh.p[0]; w[j + 1] = wh.p[1]; w[j + 2] = wh.p[2]; w[j + 3] = wh.r; w[j + 4] = wh.spin; w[j + 5] = wh.turn; w[j + 6] = wh.up; w[j + 7] = wh.push[0]; w[j + 8] = wh.push[1]; w[j + 9] = wh.push[2]; });
          let turned = false; for (let k = 0; k < w.length; k++) if (w[k] !== cm.w[k]) { turned = true; break; }
          const dented = car.ver !== cm.ver && (key || ((n + c) & 1) === 0); if (dented || turned || car.paint !== cm.paint || car.burst !== cm.burst) { const row: CarRow = { id: c, ver: dented ? car.ver : cm.ver, paint: car.paint, burst: car.burst }; if (dented) { const [u, uk] = pack16(car.u), [h, hk] = pack16(car.hurt); row.u = u; row.uk = uk; row.hurt = h; row.hk = hk; T.bytes += 2 * (u.length + h.length); cm.ver = car.ver; } if (turned) { row.w = w; cm.w = w; T.bytes += 4 * w.length; } cm.paint = car.paint; cm.burst = car.burst; cars.push(row); }
        }
      }
    }
    if (born.length) T.born = born; if (died.length) T.died = died; if (key) T.alive = Int32Array.from(sim.objects, (o) => ids.get(o)!);
    if (pN) T.pose = { id: pI.slice(0, pN), v: pV.slice(0, POSE * pN) }; if (nN) T.nums = { id: nI.slice(0, nN), v: nV.slice(0, NUM * nN) }; if (bN) T.bend = { id: bI.slice(0, bN), q: bQ.slice(0, BEND * bN), k: bK.slice(0, 9 * bN) }; T.fire = rows(fI, fV); if (carBorn.length) T.carBorn = carBorn; if (rigs.length) T.rigs = rigs; if (cars.length) T.cars = cars; if (dents.length) T.dents = dents;
    // the fixings
    {
      const lb: LinkBorn[] = [], ld: number[] = [], uI: number[] = [], uV: number[] = [], here = new Set<Link>(sim.links); for (const l of linkLive) if (!here.has(l)) { linkLive.delete(l); const id = linkId.get(l)!; ld.push(id); linkMemo.delete(id); linkId.delete(l); }
      for (const l of sim.links) {
        let id = linkId.get(l); const a = ids.get(l.a) ?? -1, b = l.b ? ids.get(l.b) ?? -1 : -1; if (a < 0) continue;
        if (id === undefined) { id = nextLink++; linkId.set(l, id); linkLive.add(l); lb.push({ id, a, b, pa: [...l.pa], na: [...l.na], ta: [...l.ta], len: l.len, wide: l.wide, fixing: ship.keep(l.fixing), count: l.count, Tcap: l.Tcap, Vcap: l.Vcap, fits: l.fits ? ship.keep(l.fits) : undefined, firm: l.firm, deck: l.deck }); }
        let was = linkMemo.get(id); if (!was) linkMemo.set(id, (was = new Float32Array(USE + 2).fill(NaN))); if (key) was.fill(NaN);
        if (far(was[0], l.util) || far(was[1], l.tension) || far(was[2], l.shear) || was[3] !== a || was[4] !== b) { was[0] = l.util; was[1] = l.tension; was[2] = l.shear; was[3] = a; was[4] = b; uI.push(id); uV.push(l.util, l.tension, l.shear); }
      }
      if (lb.length) T.linkBorn = lb; if (ld.length) T.linkDied = ld; T.use = rows(uI, uV); if (key) T.linkAlive = Int32Array.from(sim.links.filter((l) => linkId.has(l)), (l) => linkId.get(l)!);
    }
    // what presses on what (for the arrows)
    if (n % 3 === 0) { const h: number[] = []; let k = 0; for (const c of sim.contacts) { if (k >= MOST_HITS) break; if (c.F < 20 || c.f[1] < -1e-3) continue; h.push(c.p[0], c.p[1], c.p[2], c.f[0], c.f[1], c.f[2], c.F); k++; } T.hits = Float32Array.from(h); }
    if (sim.events.length) { T.events = sim.events.map((e) => ship.once(e)); sim.events.length = 0; }
    if (run) {
      const w = run.water; T.run = { time: run.time, done: run.done, rain: run.rain, clock: run.clock, vortex: run.vortex ? { ...run.vortex } : null, flames: run.flames ? { dir: [...run.flames.dir], s: run.flames.s } : null, ufos: run.ufos ? run.ufos.map((u) => ({ ...u })) : null, water: w ? { dir: [...w.dir], floor: w.floor, depth: w.depth, front: w.front, ramp: w.ramp, rise: w.rise, speed: w.speed, mud: w.mud } : null, crane: run.crane ? ship.once(run.crane) : null };
      if (n % 6 === 0) T.readout = run.readout();
      const f = run.flow; if (f) {
        if (!flowSent || key) { flowSent = true; T.flow0 = { nx: f.nx, ny: f.ny, dx: f.dx, s0: f.s0, t0: f.t0, centre: [...f.centre], dir: [...f.dir], side: [...f.side], floor: f.floor, sea: f.sea, zb: f.zb.slice() }; T.bytes += 4 * f.zb.length; }
        if (n % 6 === 0) { const foam = new Uint8Array(f.foam.length); for (let k = 0; k < foam.length; k++) foam[k] = Math.max(0, Math.min(255, Math.round(f.foam[k] * 255))); const hits: number[] = []; for (const h of f.hits) hits.push(h.p[0], h.p[1], h.p[2], h.n[0], h.n[1], h.n[2], h.v, h.h); T.flow = { eta: q16(f.eta), U: q16(f.U), V: q16(f.V), foam, hits, time: f.time, high: f.high }; T.bytes += 7 * foam.length; }
      }
      if (run.air && n % 6 === 0) {
        const { nx, ny, nz, step, ys } = AIR, cx = run.vortex ? Math.round(run.vortex.x / step) * step : 0, cz = run.vortex ? Math.round(run.vortex.z / step) * step : 0, v = new Float32Array(3 * nx * ny * nz), p: [number, number, number] = [0, 0, 0]; let j = 0;
        for (let iy = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) { p[0] = cx + (ix - (nx - 1) / 2) * step; p[1] = ys[iy]; p[2] = cz + (iz - (nz - 1) / 2) * step; const a = run.air(p); v[j++] = a[0]; v[j++] = a[1]; v[j++] = a[2]; }
        T.wind = { at: [cx, cz], v };
      }
    }
    T.bytes += 4 * ((POSE + 1) * pN + (NUM + 1) * nN + (BEND / 2 + 10) * bN + fV.length + (T.hits?.length ?? 0) + (T.wind?.v.length ?? 0) + (T.alive?.length ?? 0)) + 300 * born.length + 200 * (T.events?.length ?? 0);
    n++; return T;
  }
  return { take, get steps() { return n; }, transfers: (T: Take): Transferable[] => [T.pose, T.nums, T.fire, T.use].flatMap((r) => (r ? [r.id.buffer, r.v.buffer] : [])).concat(T.bend ? [T.bend.id.buffer, T.bend.q.buffer, T.bend.k.buffer] : [], T.hits ? [T.hits.buffer] : [], T.wind ? [T.wind.v.buffer] : [], T.alive ? [T.alive.buffer] : [], T.linkAlive ? [T.linkAlive.buffer] : [], T.flow ? [T.flow.eta.buffer, T.flow.U.buffer, T.flow.V.buffer, T.flow.foam.buffer] : [], T.flow0 ? [T.flow0.zb.buffer] : []) as Transferable[] };
}

// ---------- where it is drawn ----------
/** The disaster as the picture knows it: what the real one would say of itself, from what was written down. */
export interface Shown extends HazardRun { heed(T: Take): void }
export function createShown(kind: HazardRun['kind'], level: HazardRun['level']): Shown {
  let said: [string, string][] = [], w0: Wind | null = null, w1: Wind | null = null, t0 = 0, t1 = 0;
  const { nx, ny, nz, step, ys } = AIR, out: [number, number, number] = [0, 0, 0];
  const at = (w: Wind, p: ArrayLike<number>, o: number[]) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (p[0] - w.at[0]) / step + (nx - 1) / 2)), fz = Math.min(nz - 1.001, Math.max(0, (p[2] - w.at[1]) / step + (nz - 1) / 2)); let iy = 0; while (iy < ny - 2 && p[1] > ys[iy + 1]) iy++;
    const ty = Math.min(1, Math.max(0, (p[1] - ys[iy]) / (ys[iy + 1] - ys[iy]))), ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    for (let k = 0; k < 3; k++) { let s = 0; for (let dy = 0; dy < 2; dy++) for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) s += w.v[3 * (((iy + dy) * nz + iz + dz) * nx + ix + dx) + k] * (dx ? tx : 1 - tx) * (dz ? tz : 1 - tz) * (dy ? ty : 1 - ty); o[k] = s; }
  };
  const a0 = [0, 0, 0], a1 = [0, 0, 0];
  // water: what was written down last and the time before, and between the two what is shown
  let wet: (Water & { eta: Float32Array; U: Float32Array; V: Float32Array; foam: Float32Array }) | null = null, fa: NonNullable<Take['flow']> | null = null, fb: NonNullable<Take['flow']> | null = null, faT = 0, fbT = 0;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  function pool(g: NonNullable<Take['flow0']>) {
    const { nx, ny, dx, s0, t0, centre, dir, side } = g, N = nx * ny, eta = new Float32Array(N), U = new Float32Array(N), V = new Float32Array(N), foam = new Float32Array(N), zb = g.zb;
    const sOf = (x: number, z: number) => (x - centre[0]) * dir[0] + (z - centre[2]) * dir[2] - s0, tOf = (x: number, z: number) => (x - centre[0]) * side[0] + (z - centre[2]) * side[2] - t0, cell = (s: number, t: number) => clamp(Math.floor(t / dx), 0, ny - 1) * nx + clamp(Math.floor(s / dx), 0, nx - 1);
    const mix = (A: Float32Array, s: number, t: number) => { const x = clamp(s / dx - 0.5, 0, nx - 1.001), y = clamp(t / dx - 0.5, 0, ny - 1.001), i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, k = j * nx + i; return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + nx] * (1 - a) + A[k + nx + 1] * a) * b; };
    eta.set(zb);
    return { nx, ny, dx, s0, t0, centre, dir, side, floor: g.floor, eta, U, V, foam, zb, sea: g.sea, hits: [], afloat: 0, push: 0, high: 0, time: 0, frame() { /* */ }, still: () => 0,
      at(x: number, z: number) { const s = sOf(x, z), t = tOf(x, z), k = cell(s, t), e = mix(eta, s, t); return { eta: e, h: Math.max(0, e - zb[k]), u: mix(U, s, t), v: mix(V, s, t), foam: mix(foam, s, t), lie: 0 }; } } as unknown as NonNullable<typeof wet>;
  }
  function pour(T: Take) {
    if (T.flow0 && (!wet || wet.nx !== T.flow0.nx || wet.ny !== T.flow0.ny)) { wet = pool(T.flow0); fa = fb = null; } if (!wet) return;
    wet.hits.length = 0; if (T.flow) { if (fb && T.t > fbT) { fa = fb; faT = fbT; } else fa = null; fb = T.flow; fbT = T.t; wet.high = T.flow.high; for (let k = 0; k < T.flow.hits.length; k += 8) { const h = T.flow.hits; wet.hits.push({ p: [h[k], h[k + 1], h[k + 2]], n: [h[k + 3], h[k + 4], h[k + 5]], v: h[k + 6], h: h[k + 7] }); } }
    if (!fb) return; const k = fa && fbT > faT ? clamp((T.t - fbT) / (fbT - faT), 0, 1) : 1, a = fa ?? fb, N = wet.eta.length, e = wet.eta, u = wet.U, v = wet.V, fo = wet.foam, x = 0.001 * (1 - k), y = 0.001 * k;
    for (let i = 0; i < N; i++) { e[i] = a.eta[i] * x + fb.eta[i] * y; u[i] = a.U[i] * x + fb.U[i] * y; v[i] = a.V[i] * x + fb.V[i] * y; fo[i] = (a.foam[i] * (1 - k) + fb.foam[i] * k) / 255; }
    wet.time = T.run.time; run.flow = wet;
  }
  const air = (p: [number, number, number]): [number, number, number] => { if (!w1) return [0, 0, 0]; at(w1, p, a1); if (!w0 || t1 <= t0) return [a1[0], a1[1], a1[2]]; at(w0, p, a0); const k = Math.min(1, Math.max(0, (run.time - t0) / (t1 - t0))); out[0] = a0[0] + (a1[0] - a0[0]) * k; out[1] = a0[1] + (a1[1] - a0[1]) * k; out[2] = a0[2] + (a1[2] - a0[2]) * k; return [out[0], out[1], out[2]]; };
  const run: Shown = {
    kind, level, time: 0, done: false, ground: [0, 0, 0], air: null, rain: 0, water: null, flow: null, vortex: null, flames: null, clock: 0,
    step() { /* (nothing is worked out here) */ }, frame() { /* */ }, readout: () => said, stop() { /* */ },
    heed(T) {
      const r = T.run; run.time = r.time; run.done = r.done; run.rain = r.rain; run.clock = r.clock; run.vortex = r.vortex as Shown['vortex']; run.flames = r.flames as Shown['flames']; if (r.ufos) run.ufos = r.ufos as Shown['ufos']; run.ground = T.ground; if (T.x?.crane) run.crane = T.x.crane as Crane;
      if (r.water) { const w = r.water as NonNullable<Shown['water']>; w.level = run.water?.level ?? (() => w.floor + w.depth); run.water = w; } else run.water = null;
      pour(T); if (T.readout) said = T.readout; if (T.wind) { if (w1 && T.t > t1) { w0 = w1; t0 = t1; } else if (T.t < t1) w0 = null; w1 = T.wind; t1 = r.time; run.air = air; }
    },
  };
  return run;
}

const zero = { x: 0, y: 0, z: 0 };
interface Guise { body: Part['body']; cl: Part['cl']; links: Link[]; car: Car | null | undefined }
/** Moves a scene to match what was written down. `first`: its parts, in the order they were saved in. */
export function createPuppet(sim: Sim, first: Part[]) {
  const parts = new Map<number, Part>(), guise = new Map<Part, Guise>(), speed = new Map<Part, Float32Array>(), firstLinks = [...sim.links], links = new Map<number, Link>(), made: Part[] = [];
  const recv = createReceiver((id) => parts.get(id)), cars = new Map<number, Car>(), dents = new Map<number, Dent>(), mats = new Map<string, unknown>(); let moving = new Set<Part>(), at = -1;
  const hits: Contact[] = [], realGround = sim.groundAt, realDeck = sim.deckAt; let ground: [number, number, number] = [0, 0, 0], deck: ReturnType<Sim['deckAt']> = null;
  // A part that is only shown: it says of itself where it is and how fast it goes from what was written down, and its real body stays where it was.
  function don(o: Part) {
    const v = new Float32Array(3), real = o.body, cl = Object.create(o.cl) as Part['cl']; { const t = real.translation(); rest.set(o, [t.x, t.y, t.z]); } guise.set(o, { body: real, cl: o.cl, links: [...o.links], car: (o as { car?: Car | null }).car }); speed.set(o, v);
    cl.parts = [o]; cl.asleep = false; cl.v = v as unknown as Part['cl']['v'];
    const nil = () => { /* */ };
    o.body = { handle: real.handle, raw: real.raw, translation: () => ({ x: o.wp[0], y: o.wp[1], z: o.wp[2] }), rotation: () => o.wr, linvel: () => ({ x: v[0], y: v[1], z: v[2] }), angvel: () => zero, mass: () => o.mass, numColliders: () => 0, collider: (i: number) => real.collider(i), isSleeping: () => cl.asleep, wakeUp: nil, setTranslation: nil, setRotation: nil, setLinvel: nil, setAngvel: nil, addForce: nil, addForceAtPoint: nil, applyImpulse: nil, applyImpulseAtPoint: nil, resetForces: nil, resetTorques: nil, setLinearDamping: nil, setAngularDamping: nil, lockRotations: nil, setEnabledTranslations: nil } as unknown as Part['body'];
    o.cl = cl;
  }
  const numbers = new Map<Part, number>(), rest = new Map<Part, [number, number, number]>(); first.forEach((o, i) => { parts.set(i, o); numbers.set(o, i); don(o); }); firstLinks.forEach((l, i) => links.set(i, l));
  const realRay = sim.raycast, realRemove = sim.remove, realGrab = sim.grab; sim.groundAt = () => ground; sim.deckAt = () => deck; sim.raycast = () => null; sim.remove = () => { /* (nothing is taken out of a scene that is only shown) */ }; sim.grab = () => { /* */ };      // (nothing can be picked up while it is only shown: the bodies are not where the picture is)
  const drop = <T>(list: T[], x: T) => { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); };

  function rig(id: number, c: number, d: number) {
    const o = parts.get(id) as (Part & { car?: Car | null; dent?: Dent | null }) | undefined; if (!o) return;
    if (c >= 0) { const car = cars.get(c); if (car) o.car = car; } else if (o.car && !isMember(o)) o.car = null;
    if (d >= 0) { const dent = dents.get(d); if (dent) o.dent = dent; } else if (o.dent) o.dent = null;      // (gone back to before it was dented)
  }
  /** Makes what a step brings into being, ahead of the step being shown: the parts are there, out of sight. */
  function prepare(T: Take) {
    for (const b of T.born ?? []) {
      if (parts.has(b.id)) continue; const sp = recv.open(b.part) as SavedPart, o = putBack(sim, sp); drop(sim.objects, o); o.label = b.label; if (b.stem !== undefined) o.stem = b.stem; if (b.root !== undefined) o.root = b.root; if (b.piece !== undefined && isMember(o)) o.piece = b.piece; if (b.of !== undefined) { const w = parts.get(b.of); if (w) (o as Part & { of?: Part }).of = w; }
      parts.set(b.id, o); numbers.set(o, b.id); made.push(o); don(o);
    }
    for (const c of T.carBorn ?? []) if (!cars.has(c.id) && PIECES[c.kind]) cars.set(c.id, newCar(c.kind, PIECES[c.kind], c.seed, [0, 0, 0]));
    for (const d of T.dents ?? []) if (!dents.has(d.id)) dents.set(d.id, recv.open(d.dent) as Dent);
    if (T.rigs && T.born) { const fresh = new Set(T.born.map((b) => b.id)); for (const [id, c, d] of T.rigs) if (fresh.has(id)) rig(id, c, d); }      // (what is new is a car, or has its dent, before anything is drawn of it)
    for (const l of T.linkBorn ?? []) {
      if (links.has(l.id)) continue; const a = parts.get(l.a), b = l.b < 0 ? null : parts.get(l.b) ?? null; if (!a) continue;
      links.set(l.id, { id: -1 - l.id, a, b, pa: l.pa, na: l.na, ta: l.ta, len: l.len, wide: l.wide, fixing: recv.open(l.fixing), count: l.count, Tcap: l.Tcap, Vcap: l.Vcap, F: [0, 0, 0], M: [0, 0, 0], Fi: [0, 0, 0], Mi: [0, 0, 0], tension: 0, shear: 0, moment: 0, util: 0, fits: l.fits ? recv.open(l.fits) : undefined, firm: l.firm, slip: 0, deck: l.deck, j: null } as unknown as Link);
    }
    T.x = { events: (T.events ?? []).map((e) => { const ev = recv.open(e) as { parts?: unknown[] }; if (Array.isArray(ev.parts) && ev.parts.some((q) => !q)) ev.parts = ev.parts.filter((q) => q); return ev; }), deck: recv.open(T.deck), crane: T.run.crane ? recv.open(T.run.crane) : null };
  }
  const tie = (l: Link) => { if (!sim.links.includes(l)) sim.links.push(l); if (!l.a.links.includes(l)) l.a.links.push(l); if (l.b && !l.b.links.includes(l)) l.b.links.push(l); };
  const untie = (l: Link) => { drop(sim.links, l); drop(l.a.links, l); if (l.b) drop(l.b.links, l); };

  /** Shows a step. `news`: what happened in it is told (dust, splinters); not when the picture only passes through on its way somewhere else. */
  function apply(T: Take, news: boolean) {
    const next = T.i === at + 1, was = moving; moving = new Set();
    for (const id of T.died ?? []) { const o = parts.get(id); if (o) drop(sim.objects, o); }
    for (const b of T.born ?? []) { const o = parts.get(b.id); if (o && !sim.objects.includes(o)) sim.objects.push(o); }
    if (T.pose) for (let k = 0, j = 0; k < T.pose.id.length; k++, j += POSE) {
      const o = parts.get(T.pose.id[k]); if (!o) continue; const v = T.pose.v, s = speed.get(o)!, w = o.wp, q = o.wr;
      if (next && !T.key) { s[0] = (v[j] - w[0]) * HZ; s[1] = (v[j + 1] - w[1]) * HZ; s[2] = (v[j + 2] - w[2]) * HZ; moving.add(o); } else if (next) { const dx = v[j] - w[0], dy = v[j + 1] - w[1], dz = v[j + 2] - w[2]; if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1.5e-5) { s[0] = dx * HZ; s[1] = dy * HZ; s[2] = dz * HZ; moving.add(o); } }
      w[0] = v[j]; w[1] = v[j + 1]; w[2] = v[j + 2]; q.x = v[j + 3]; q.y = v[j + 4]; q.z = v[j + 5]; q.w = v[j + 6];
    }
    for (const o of was) if (!moving.has(o)) speed.get(o)!.fill(0); if (!next) speed.forEach((s) => s.fill(0));
    if (T.nums) for (let k = 0, j = 0; k < T.nums.id.length; k++, j += NUM) {
      const o = parts.get(T.nums.id[k]); if (!o) continue; const v = T.nums.v, f = v[j + 5], b = o as Partial<Member> & { broken?: boolean; crumb?: boolean; kitU?: number; hit?: number };
      o.load = v[j]; o.sigma = v[j + 1]; o.maxUtil = v[j + 2]; o.k.s = v[j + 3]; o.k.e = v[j + 4]; o.cl.asleep = !!(f & 1); o.cl.anchored = !!(f & 2); o.ghost = !!(f & 4);
      if (isMember(o)) { o.buckled = !!(f & 16); o.yielded = !!(f & 32); o.maxK = v[j + 7]; o.mode = MODES[v[j + 8]] as Member['mode']; o.cap = v[j + 9]; o.tension = v[j + 10]; o.tensionK = v[j + 11]; o.tensionAt = [v[j + 12], v[j + 13]]; o.axial = v[j + 14]; o.Pcr = v[j + 15]; o.defl = v[j + 16]; o.set = v[j + 17]; o.tearK = v[j + 18]; }
      else { if ('broken' in b) b.broken = !!(f & 8); if ('crumb' in b) b.crumb = !!(f & 64); if (b.kitU !== undefined || v[j + 6]) b.kitU = v[j + 6]; if ('hit' in b) b.hit = v[j + 19]; }
    }
    if (T.bend) for (let k = 0, j = 0; k < T.bend.id.length; k++, j += BEND) { const o = parts.get(T.bend.id[k]); if (!o || !isMember(o)) continue; const q = T.bend.q; for (let a = 0; a < 9; a++) { const dst = o[BENDS[a]] as Float32Array, sc = T.bend.k[9 * k + a]; for (let x = 0, y = j + a * S; x < S; x++, y++) dst[x] = q[y] * sc; } }
    if (T.fire) for (let k = 0, j = 0; k < T.fire.id.length; k++, j += FIRE) { const o = parts.get(T.fire.id[k]); if (!o) continue; const v = T.fire.v; o.fire = v[j] < 0 ? null : { T: v[j], burning: !!v[j + 1], since: v[j + 2], char: v[j + 3], out: !!v[j + 4], ...(v[j + 5] >= 0 ? { mins: v[j + 5] } : {}) }; }
    for (const [id, c, d] of T.rigs ?? []) rig(id, c, d);
    for (const r of T.cars ?? []) { const car = cars.get(r.id); if (!car) continue; if (r.u && r.hurt) { const uk = r.uk ?? 1, hk = r.hk ?? 1; for (let k = 0; k < r.u.length; k++) car.u[k] = r.u[k] * uk; for (let k = 0; k < r.hurt.length; k++) car.hurt[k] = r.hurt[k] * hk; } car.ver = r.ver; car.paint = r.paint; car.burst = r.burst; if (r.w) car.wheels.forEach((wh, k) => { const j = k * WHEEL, w = r.w!; wh.p[0] = w[j]; wh.p[1] = w[j + 1]; wh.p[2] = w[j + 2]; wh.r = w[j + 3]; wh.spin = w[j + 4]; wh.turn = w[j + 5]; wh.up = w[j + 6]; wh.push[0] = w[j + 7]; wh.push[1] = w[j + 8]; wh.push[2] = w[j + 9]; }); }
    for (const id of T.linkDied ?? []) { const l = links.get(id); if (l) untie(l); }
    for (const b of T.linkBorn ?? []) { const l = links.get(b.id); if (l) tie(l); }
    if (T.use) for (let k = 0, j = 0; k < T.use.id.length; k++, j += USE) { const l = links.get(T.use.id[k]); if (!l) continue; l.util = T.use.v[j]; l.tension = T.use.v[j + 1]; l.shear = T.use.v[j + 2]; }
    if (T.hits) { const h = T.hits, n = h.length / HIT; while (hits.length < n) hits.push({ p: [0, 0, 0], f: [0, 0, 0], F: 0, other: 0 }); sim.contacts.length = 0; for (let k = 0, j = 0; k < n; k++, j += HIT) { const c = hits[k]; c.p[0] = h[j]; c.p[1] = h[j + 1]; c.p[2] = h[j + 2]; c.f[0] = h[j + 3]; c.f[1] = h[j + 4]; c.f[2] = h[j + 5]; c.F = h[j + 6]; sim.contacts.push(c); } }
    ground = T.ground; deck = (T.x?.deck ?? null) as typeof deck; sim.time = T.t;
    if (news && T.x) for (const e of T.x.events) sim.events.push(e as SimEvent);
    at = T.i;
  }

  /** Straight to a step, from wherever the picture is: from the last key before it. */
  function seek(takes: Take[], j: number) {
    let k = j; while (k > 0 && !takes[k].key) k--; const K = takes[k];
    sim.objects.length = 0; for (const id of K.alive ?? []) { const o = parts.get(id); if (o) sim.objects.push(o); }
    for (const l of [...sim.links]) untie(l); parts.forEach((o) => { o.links.length = 0; }); for (const id of K.linkAlive ?? []) { const l = links.get(id); if (l) tie(l); }
    for (const o of sim.objects) if (o.fire) o.fire = null;      // (the key says of every part that is in a fire that it is: one it says nothing of is in none)
    sim.events.length = 0; at = -9; for (let i = k; i <= j; i++) apply(takes[i], false);
  }

  /** The scene is the physics' own again, as it was when the puppet took it over, with all that was made for the show still in it: ready to be cleared. */
  function leave() {
    sim.groundAt = realGround; sim.deckAt = realDeck; sim.raycast = realRay; sim.remove = realRemove; sim.grab = realGrab; sim.contacts.length = 0; sim.events.length = 0;
    sim.objects.length = 0; for (const o of first) sim.objects.push(o); for (const o of made) sim.objects.push(o);
    guise.forEach((g, o) => { o.body = g.body; o.cl = g.cl; if (g.car !== undefined) (o as { car?: Car | null }).car = g.car; o.links.length = 0; for (const l of g.links) o.links.push(l); });
    sim.links.length = 0; for (const l of firstLinks) sim.links.push(l); recv.forget(); mats.clear();
  }
  // Is this part, as it is shown, where its body in the physics is? Only then is that body something for crumbs to fall on: the bodies stay where they were when the show began
  // (or where a piece came into being), whatever the picture does.
  let sceneOf = -99, scene = new Set<Part>();
  function solid(o: Part): boolean {
    if (sceneOf !== at) { sceneOf = at; scene = new Set(sim.objects); } if (!scene.has(o)) return false; const r = rest.get(o); if (!r) return true; const w = o.wp; return Math.abs(w[0] - r[0]) + Math.abs(w[1] - r[1]) + Math.abs(w[2] - r[2]) < 0.03;
  }
  /** These parts are, for a moment, where this step says they are (those it says it of): for what is made of them as they were then. Returns what puts them back. */
  function posed(T: Take, list: (Part | null | undefined)[]): () => void {
    const P = T.pose, undo: [Part, number, number, number, number, number, number, number][] = []; if (!P) return () => { /* */ };
    for (const o of list) { const id = o ? numbers.get(o) : undefined; if (!o || id === undefined) continue; const k = P.id.indexOf(id); if (k < 0) continue; const v = P.v, j = k * POSE, w = o.wp, q = o.wr; undo.push([o, w[0], w[1], w[2], q.x, q.y, q.z, q.w]); w[0] = v[j]; w[1] = v[j + 1]; w[2] = v[j + 2]; q.x = v[j + 3]; q.y = v[j + 4]; q.z = v[j + 5]; q.w = v[j + 6]; }
    return () => { for (const [o, x, y, z, a, b, c, d] of undo) { const w = o.wp, q = o.wr; w[0] = x; w[1] = y; w[2] = z; q.x = a; q.y = b; q.z = c; q.w = d; } };
  }
  return { prepare, apply, seek, leave, solid, posed, has: (o: Part) => numbers.has(o), open: (v: unknown) => recv.open(v), get at() { return at; }, part: (id: number) => parts.get(id), numberOf: (o: Part) => numbers.get(o), speedOf: (o: Part) => speed.get(o) };
}
