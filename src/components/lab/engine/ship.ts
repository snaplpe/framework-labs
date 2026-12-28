// Sends what the physics has made from where it is worked out to where it is drawn, and keeps what belongs together together: a piece and the whole it came off are sent once, and whoever
// refers to them afterwards gets the same thing again, not a copy. What both sides have anyway (materials, the catalogue of parts) is not sent at all, only named.
import { MATERIALS, MEMBERS, SOLIDS } from './parts.ts';
import { PIECES } from './pieces.ts';

type Plain = unknown;
const GROUPS: [string, Record<string, unknown>][] = [['M', MATERIALS as Record<string, unknown>], ['P', PIECES as Record<string, unknown>], ['S', SOLIDS as Record<string, unknown>], ['B', MEMBERS as Record<string, unknown>]];
const named = new Map<object, [string, string]>(), byName = new Map<string, Record<string, unknown>>(GROUPS);
for (const [g, all] of GROUPS) for (const k of Object.keys(all)) { const v = all[k]; if (v && typeof v === 'object' && !named.has(v)) named.set(v, [g, k]); }
const isArrayOfNumbers = (v: unknown): v is ArrayBufferView => ArrayBuffer.isView(v);

/** The sending side. `partId`: the number a part goes by over there (undefined: not a part). */
export function createShipper(partId: (o: object) => number | undefined) {
  const ids = new WeakMap<object, number>(); let next = 1;
  // keep: remember it, so that the next mention of it is only its number
  function pack(v: unknown, keep: boolean): Plain {
    if (v === null || v === undefined) return v; const t = typeof v; if (t === 'function' || t === 'symbol') return undefined; if (t !== 'object') return v;
    const o = v as object; if (isArrayOfNumbers(o)) return (o as unknown as { slice(): unknown }).slice();
    const p = partId(o); if (p !== undefined) return { $p: p };
    const n = named.get(o); if (n) return { $s: n };
    const had = ids.get(o); if (had !== undefined) return { $r: had };
    let id = 0; if (keep) { id = next++; ids.set(o, id); }
    if (Array.isArray(o)) { const a = new Array(o.length); for (let i = 0; i < o.length; i++) a[i] = pack(o[i], keep); return keep ? { $: id, a } : a; }
    if (o instanceof Map) return { $: id, m: Array.from(o, ([k, x]) => [pack(k, keep), pack(x, keep)]) };
    if (o instanceof Set) return { $: id, s: Array.from(o, (x) => pack(x, keep)) };
    const out: Record<string, Plain> = {}; for (const k of Object.keys(o)) { const x = pack((o as Record<string, unknown>)[k], keep); if (x !== undefined) out[k] = x; }
    return { $: id, o: out };
  }
  return { keep: (v: unknown) => pack(v, true), once: (v: unknown) => pack(v, false) };
}

/** The receiving side. `part`: the part that goes by that number here. */
export function createReceiver(part: (id: number) => unknown) {
  const seen = new Map<number, unknown>();
  function open(v: Plain): unknown {
    if (v === null || typeof v !== 'object') return v; if (isArrayOfNumbers(v)) return v;
    if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = open(v[i]); return a; }      // (what was sent is left as it came: it may be kept)
    const w = v as { $?: number; $p?: number; $s?: [string, string]; $r?: number; a?: Plain[]; m?: [Plain, Plain][]; s?: Plain[]; o?: Record<string, Plain> };
    if (w.$p !== undefined) return part(w.$p) ?? null; if (w.$s) return byName.get(w.$s[0])?.[w.$s[1]]; if (w.$r !== undefined) return seen.get(w.$r);
    const id = w.$ ?? 0, note = <T>(x: T): T => { if (id) seen.set(id, x); return x; };
    if (w.a) { const a: unknown[] = note(new Array(w.a.length)); for (let i = 0; i < a.length; i++) a[i] = open(w.a[i]); return a; }
    if (w.m) { const m = note(new Map<unknown, unknown>()); for (const [k, x] of w.m) m.set(open(k), open(x)); return m; }
    if (w.s) { const s = note(new Set<unknown>()); for (const x of w.s) s.add(open(x)); return s; }
    const o: Record<string, unknown> = note({}), from = w.o ?? {}; for (const k of Object.keys(from)) o[k] = open(from[k]); return o;
  }
  return { open, forget: () => seen.clear() };
}
