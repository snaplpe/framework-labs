// A project as a file: a scene as short plain data, and back again. Only whole parts are kept, no rubble. What comes back in from outside is looked at closely: only parts that are in the
// catalogue, only numbers that make sense, and not more of either than the lab can carry.
import { MEMBERS, SOLIDS, isSolidKind, type PartKind } from './parts.ts';
import type { Coat, CoatKind, Coats } from './coat.ts';
import { coatsKey } from './coat.ts';
import type { Fit } from './sim.ts';
import type { Saved, SavedLink, SavedPart } from './state.ts';

export interface About { name: string; place: string | null; hour: number }
interface Row { k: string; p: number[]; q: number[]; L?: number; u?: number; f?: number; s?: number[]; w?: [number, number]; l?: number; c?: number; t?: number; g?: number; x?: number; b?: 1; n?: number[][] }      // w: what is left of its strength; l: which building it came with; c, x: which of the coats and of the sets of brackets; n: how it is bent
type Tie = [a: number, b: number, at: number[], n: number[], t: number[], len: number, wide: number, T: number, V: number, firm: number, fits: number];
export interface Project extends About { app: 'framework-labs-3d-lab'; v: 1; saved: string; parts: Row[]; links: Tie[]; coats: Coats[]; fits: Fit[][] }

const APP = 'framework-labs-3d-lab', MOST = 6000, STATIONS = 25, r = (x: number, d: number) => +x.toFixed(d), v3 = (v: ArrayLike<number>, d = 5) => Array.from(v, (x) => r(x, d));

export function pack(s: Saved, about: About): Project {
  const at = new Map<number, number>(), coats: Coats[] = [], coatAt = new Map<string, number>(), fits: Fit[][] = [], fitAt = new Map<Fit[], number>(), parts: Row[] = [];
  const fit = (f?: Fit[]) => { if (!f?.length) return undefined; let i = fitAt.get(f); if (i === undefined) { fitAt.set(f, (i = fits.length)); fits.push(f.map((x) => ({ kind: x.kind, p: v3(x.p) as Fit['p'], m: v3(x.m), ...(x.coats ? { coats: x.coats, ck: x.ck } : {}) }))); } return i; };
  s.parts.forEach((p, i) => {
    if (p.piece || p.kind === 'raft') return; at.set(i, parts.length); const o: Row = { k: p.kind, p: v3(p.pos), q: v3([p.quat.x, p.quat.y, p.quat.z, p.quat.w], 7) };
    if (p.L !== undefined) o.L = r(p.L, 5); if (p.uo) o.u = r(p.uo, 7); if (p.fullL !== undefined && p.fullL !== p.L) o.f = r(p.fullL, 5); if (p.scale.some((x) => x !== 1)) o.s = v3(p.scale, 6); if (p.k.s !== 1 || p.k.e !== 1) o.w = [r(p.k.s, 4), r(p.k.e, 4)];
    if (p.lot !== undefined) o.l = p.lot; if (p.coats) { const key = coatsKey(p.coats); let c = coatAt.get(key); if (c === undefined) { coatAt.set(key, (c = coats.length)); coats.push(p.coats); } o.c = c; } if (p.tough) o.t = r(p.tough, 4); if (p.guard) o.g = r(p.guard, 4); const x = fit(p.fits); if (x !== undefined) o.x = x; if (p.broken) o.b = 1; if (p.bend) { const { z, y, pz, py, on } = p.bend, l = (f: number[]) => f.map((x) => +x.toPrecision(4)); o.n = [on, l(z), l(y), ...(pz && py ? [l(pz), l(py)] : [])]; } parts.push(o);
  });
  const links: Tie[] = []; for (const l of s.links) { const a = at.get(l.a), b = l.b < 0 ? -1 : at.get(l.b); if (a === undefined || b === undefined) continue; links.push([a, b, v3(l.at), v3(l.n), v3(l.t), r(l.len, 4), r(l.wide, 4), Math.round(Math.min(l.T, 1e12)), Math.round(Math.min(l.V, 1e12)), r(l.firm ?? 0, 3), fit(l.fits) ?? -1]); }
  return { app: APP, v: 1, ...about, saved: new Date().toISOString(), parts, links, coats, fits };
}

const COATS = new Set<CoatKind>(['paint', 'stain', 'wash', 'oil', 'charred', 'weathered', 'powder', 'enamel', 'hammer', 'brushed', 'rust', 'galv', 'masonry', 'limewash', 'smear', 'tint', 'sealed', 'engobe', 'glaze', 'moss', 'dye', 'plastic', 'film']);
class Bad extends Error {}
const num = (x: unknown, lo: number, hi: number): number => { if (typeof x !== 'number' || !Number.isFinite(x) || x < lo || x > hi) throw new Bad('a number is out of range'); return x; }, nums = (x: unknown, n: number, lo: number, hi: number): number[] => { if (!Array.isArray(x) || x.length !== n) throw new Bad('a list is not as long as it should be'); return x.map((v) => num(v, lo, hi)); };
const list = (x: unknown, most: number): unknown[] => { if (!Array.isArray(x) || x.length > most) throw new Bad('there is too much in it'); return x; }, word = (x: unknown): string => { if (typeof x !== 'string' || !/^[a-z0-9_*]{1,40}$/i.test(x)) throw new Bad('a name is not right'); return x; };
const coatsOf = (x: unknown): Coats => { const out: Coats = {}; if (typeof x !== 'object' || !x) throw new Bad('a finish is not right'); for (const [k, c] of Object.entries(x as Record<string, Coat>).slice(0, 24)) { if (!COATS.has(c?.k)) throw new Bad('a finish is not known'); out[word(k)] = { k: c.k, c: Math.round(num(c.c, 0, 0xffffff)), g: num(c.g, 0, 1), w: num(c.w, 0, 1) }; } return out; };

/** The scene in such a file. Throws, in plain words, when it is not one. */
export function unpack(text: string): { state: Saved; about: About; saved: string } {
  let o: Project; try { o = JSON.parse(text); } catch { throw new Error('This is not a 3D Lab project.'); } if (typeof o !== 'object' || !o || o.app !== APP) throw new Error('This is not a 3D Lab project.'); if (o.v !== 1) throw new Error('This project comes from a newer version of the lab. Reload the page and try again.');
  try {
    const coats = list(o.coats ?? [], MOST).map(coatsOf), keys = coats.map((c) => coatsKey(c)), fits = list(o.fits ?? [], 4 * MOST).map((f) => list(f, 400).map((x): Fit => { const y = x as Fit; return { kind: word(y.kind), p: nums(y.p, 3, -60, 60) as Fit['p'], m: list(y.m, 16).map((v) => num(v, -1e4, 1e4)), ...(y.coats ? { coats: coatsOf(y.coats), ck: coatsKey(coatsOf(y.coats)) } : {}) }; }));
    const parts = list(o.parts, MOST).map((x): SavedPart => {
      const p = x as Row, kind = word(p.k); if (!(kind in MEMBERS) && !(kind in SOLIDS)) throw new Bad(`it has a part in it that the lab does not know (${kind})`); if (kind === 'raft') throw new Bad('it has the crane in it'); const q = nums(p.q, 4, -1.001, 1.001), l = Math.hypot(q[0], q[1], q[2], q[3]); if (l < 0.5) throw new Bad('a part is turned no way at all'); const solid = isSolidKind(kind as PartKind);
      const c = p.c === undefined ? undefined : coats[num(p.c, 0, coats.length - 1)], out: SavedPart = { kind, pos: nums(p.p, 3, -120, 220) as SavedPart['pos'], quat: { x: q[0] / l, y: q[1] / l, z: q[2] / l, w: q[3] / l }, scale: p.s ? nums(p.s, solid ? 3 : 2, 1e-3, 500) : solid ? [1, 1, 1] : [1, 1], k: p.w ? { s: num(p.w[0], 0.001, 4), e: num(p.w[1], 0.001, 4) } : { s: 1, e: 1 } };
      if (!solid) { out.L = num(p.L, 1e-3, 40); if (p.u) out.uo = num(p.u, -2, 2); if (p.f) out.fullL = num(p.f, 1e-3, 40); if (p.n) { const [on, ...l] = list(p.n, 5), f = l.map((x) => nums(x, STATIONS, -500, 500)); if (f.length !== 2 && f.length !== 4) throw new Bad('a bend is not right'); const c = nums(on, 2, 0, 1e9) as [number, number]; out.bend = { z: f[0], y: f[1], ...(f[2] ? { pz: f[2], py: f[3] } : {}), on: c }; } } if (p.l !== undefined) out.lot = Math.round(num(p.l, 0, 1e6)); if (c && keys[p.c!]) { out.coats = c; out.ck = keys[p.c!]; } if (p.t) out.tough = num(p.t, 0, 1e6); if (p.g) out.guard = num(p.g, 0, 1e6); if (p.x !== undefined) out.fits = fits[num(p.x, 0, fits.length - 1)]; if (p.b) out.broken = true; return out;
    });
    const links = list(o.links, 5 * MOST).map((x): SavedLink => { const l = x as Tie, n = parts.length - 1, out: SavedLink = { a: num(l[0], 0, n), b: num(l[1], -1, n), at: nums(l[2], 3, -120, 220) as SavedLink['at'], n: nums(l[3], 3, -1.001, 1.001) as SavedLink['n'], t: nums(l[4], 3, -1.001, 1.001) as SavedLink['t'], len: num(l[5], 0, 60), wide: num(l[6], 0, 60), T: num(l[7], 0, 1e12), V: num(l[8], 0, 1e12) }; if (out.a === out.b) throw new Bad('a part is fixed to itself'); if (l[9]) out.firm = num(l[9], 0, 100); if (l[10] >= 0) out.fits = fits[num(l[10], 0, fits.length - 1)]; return out; });
    return { state: { parts, links }, about: { name: typeof o.name === 'string' ? o.name.slice(0, 80) : 'Project', place: typeof o.place === 'string' && /^[a-z]{2,16}$/.test(o.place) ? o.place : null, hour: typeof o.hour === 'number' && o.hour >= 0 && o.hour <= 24 ? o.hour : 12 }, saved: typeof o.saved === 'string' ? o.saved : '' };
  } catch (e) { if (e instanceof Bad) throw new Error(`This project cannot be opened: ${e.message}.`); throw new Error('This project cannot be opened: something in it is damaged.'); }
}
