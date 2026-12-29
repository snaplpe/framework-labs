// Disasters the visitor asked to keep, in the visitor's own browser (IndexedDB), so that they can be shown again exactly as they happened without being worked out again. Each is a card
// (what it is, of what building, how long, how big), the building it happened to, how everything lay at its end, and the steps themselves in runs of two seconds, squeezed. They stay
// until they are deleted. Nothing leaves the computer unless one is downloaded as a file.
import { createFold, freeze, thaw } from './stash.ts';
import type { Take } from './record.ts';

export const VAULT_V = 1;                          // goes up whenever a disaster worked out by an older version should not be shown any more (the physics has changed, or how steps are written down)
export const RUN = 120;                            // steps to a run
/** What is known of a kept disaster without opening it. */
export interface Card {
  id: string; key: string; v: number; kind: string; level: number; title: string; made: number; used: number;
  steps: number; runs: number; bytes: number; whole: boolean;      // whole: worked out to its end, so that it can be shown
  saved: boolean; name: string; parts: number;
  launch: { kind: string; level: number; heading: number; at: [number, number, number] | null; seed: number; title: string };
  place?: string | null;                           // where it happened: one of the places, or the lab (nothing)
}
interface Row { id: string; i: number; data: Blob | ArrayBuffer }

let db: Promise<IDBDatabase> | null = null;
const open = () => (db ??= new Promise<IDBDatabase>((yes, no) => {
  if (typeof indexedDB === 'undefined') { no(new Error('none')); return; } const q = indexedDB.open('framework-labs-disasters', 1);
  q.onupgradeneeded = () => { q.result.createObjectStore('cards', { keyPath: 'id' }); q.result.createObjectStore('runs', { keyPath: ['id', 'i'] }); q.result.createObjectStore('extras'); };
  q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); db = null; }; yes(q.result); }; q.onerror = () => { db = null; no(q.error); };
}));
const done = <T,>(q: IDBRequest<T>) => new Promise<T>((yes, no) => { q.onsuccess = () => yes(q.result); q.onerror = () => no(q.error); }), over = (t: IDBTransaction) => new Promise<void>((yes, no) => { t.oncomplete = () => yes(); t.onabort = t.onerror = () => no(t.error); });
const can = typeof CompressionStream !== 'undefined';
export async function squeeze(b: Uint8Array): Promise<Blob> { if (!can) return new Blob([b as BlobPart]); return new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).blob(); }
export async function unsqueeze(x: Blob | ArrayBuffer): Promise<Uint8Array> { const b = x instanceof Blob ? x : new Blob([x]); if (!can) return new Uint8Array(await b.arrayBuffer()); const head = new Uint8Array(await b.slice(0, 2).arrayBuffer()); if (head[0] !== 0x1f || head[1] !== 0x8b) return new Uint8Array(await b.arrayBuffer()); return new Uint8Array(await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }

export async function cards(): Promise<Card[]> { const d = await open(); return (await done(d.transaction('cards').objectStore('cards').getAll() as IDBRequest<Card[]>)).sort((a, b) => b.used - a.used); }
export async function card(id: string): Promise<Card | null> { return (await done((await open()).transaction('cards').objectStore('cards').get(id) as IDBRequest<Card | undefined>)) ?? null; }
export async function putCard(c: Card): Promise<void> { const t = (await open()).transaction('cards', 'readwrite'); t.objectStore('cards').put(c); await over(t); }
/** Changes a card as it stands now (it may have been written to from beside the page in the meantime). */
export async function change(id: string, f: (c: Card) => void): Promise<Card | null> { const t = (await open()).transaction('cards', 'readwrite'), s = t.objectStore('cards'), c = await done(s.get(id) as IDBRequest<Card | undefined>); if (c) { f(c); s.put(c); } await over(t); return c ?? null; }
export async function putRun(id: string, i: number, data: Blob): Promise<void> { const t = (await open()).transaction('runs', 'readwrite'); t.objectStore('runs').put({ id, i, data } satisfies Row); await over(t); }
export async function run(id: string, i: number): Promise<Blob | ArrayBuffer | null> { return (await done((await open()).transaction('runs').objectStore('runs').get([id, i]) as IDBRequest<Row | undefined>))?.data ?? null; }
/** The building it happens to (`scene`), and how everything lies at its end (`end`). */
export async function putExtra(id: string, what: 'scene' | 'end', data: Blob): Promise<void> { const t = (await open()).transaction('extras', 'readwrite'); t.objectStore('extras').put(data, `${id}|${what}`); await over(t); }
export async function extra(id: string, what: 'scene' | 'end'): Promise<Blob | null> { return (await done((await open()).transaction('extras').objectStore('extras').get(`${id}|${what}`) as IDBRequest<Blob | undefined>)) ?? null; }
export async function drop(id: string): Promise<void> {
  const t = (await open()).transaction(['cards', 'runs', 'extras'], 'readwrite'); t.objectStore('cards').delete(id); t.objectStore('runs').delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER])); t.objectStore('extras').delete(`${id}|scene`); t.objectStore('extras').delete(`${id}|end`); await over(t);
}
/** How much room they take. */
export async function room(): Promise<{ saved: number; count: number }> { let saved = 0, count = 0; for (const c of await cards()) { saved += c.bytes; count++; } return { saved, count }; }
/** Clears away what was left half written (a page closed while one was being saved). */
export async function sweep(): Promise<void> { for (const c of await cards()) if (!c.whole && Date.now() - c.made > 15 * 60e3) await drop(c.id); }

// ---------- writing one down, and reading one back ----------
/** Takes the steps as they come and keeps them, a run at a time. */
export function createWriter(id: string) {
  let fold = createFold(), pending: Take[] = [], i = 0, steps = 0, bytes = 0, broken = false, chain: Promise<void> = Promise.resolve();
  const flush = () => { if (!pending.length || broken) return; const list = pending, at = i++; pending = []; fold = createFold(); const raw = freeze(list); chain = chain.then(async () => { const z = await squeeze(raw); bytes += z.size; await putRun(id, at, z); }).catch(() => { broken = true; }); };
  return {
    add(T: Take) { if (broken) return; pending.push(fold(T)); steps++; if (pending.length >= RUN) flush(); },
    /** The last of it is written; with `end`, how everything lies at the end is kept too, and the disaster can be shown from now on. */
    async close(end: Uint8Array | null): Promise<boolean> {
      flush(); await chain; if (broken) return false;
      try { if (end) { const z = await squeeze(end); bytes += z.size; await putExtra(id, 'end', z); } await change(id, (c) => { c.steps = steps; c.runs = i; c.bytes += bytes; c.whole = !!end; }); return true; } catch { return false; }
    },
    get broken() { return broken; },
  };
}
/** The steps of run `i`, as they were. */
export async function readRun(id: string, i: number): Promise<Take[] | null> { const z = await run(id, i); if (!z) return null; const list = thaw(await unsqueeze(z)) as Take[], back = createFold(true); return list.map(back); }

// ---------- one as a file ----------
const MAGIC = 'FLDISASTER1\n';
/** A kept disaster as one file: what it is, its building, its end, and its steps. */
export async function toFile(id: string): Promise<Blob | null> {
  const c = await card(id); if (!c || !c.whole) return null; const parts: Blob[] = [], sizes: number[] = [];
  for (const what of ['scene', 'end'] as const) { const b = await extra(id, what); if (!b) return null; parts.push(b); sizes.push(b.size); }
  for (let i = 0; i < c.runs; i++) { const r = await run(id, i); if (!r) return null; const b = r instanceof Blob ? r : new Blob([r]); parts.push(b); sizes.push(b.size); }
  const head = new TextEncoder().encode(JSON.stringify({ card: c, sizes })), len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, head.length, true);
  return new Blob([MAGIC, len, head, ...parts], { type: 'application/octet-stream' });
}
/** And a file put among the kept ones (as one the visitor saved). */
export async function fromFile(f: Blob, newId: string): Promise<Card> {
  const m = MAGIC.length, top = new Uint8Array(await f.slice(0, m + 4).arrayBuffer()); if (new TextDecoder().decode(top.subarray(0, m)) !== MAGIC) throw new Error('This is not a saved disaster.');
  const hl = new DataView(top.buffer).getUint32(m, true), { card: c, sizes } = JSON.parse(new TextDecoder().decode(await f.slice(m + 4, m + 4 + hl).arrayBuffer())) as { card: Card; sizes: number[] };
  if (c.v !== VAULT_V) throw new Error('This saved disaster was made with another version of the lab and cannot be shown here.');
  let at = m + 4 + hl; const cut = (n: number) => { const b = f.slice(at, at + n); at += n; return b; }; const id = newId;
  await putExtra(id, 'scene', cut(sizes[0])); await putExtra(id, 'end', cut(sizes[1])); for (let i = 0; i < c.runs; i++) await putRun(id, i, cut(sizes[2 + i]));
  const mine: Card = { ...c, id, saved: true, used: Date.now(), bytes: sizes.reduce((a, b) => a + b, 0) }; await putCard(mine); return mine;
}
