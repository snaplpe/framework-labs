// Projects are kept in the visitor's own browser (IndexedDB): what a list of them shows in one drawer, the scenes themselves, packed, in another. Nothing leaves the computer.
export interface Card { id: string; name: string; at: number; parts: number; place: string | null; thumb: string }
/** The scene that was open last is kept by itself: `now` for this visit, `last` for the one before. */
export const NOW = '~now', LAST = '~last';

let db: Promise<IDBDatabase> | null = null;
const open = () => (db ??= new Promise((yes, no) => {
  if (typeof indexedDB === 'undefined') { no(new Error('none')); return; } const q = indexedDB.open('framework-labs-3d-lab', 1); q.onupgradeneeded = () => { q.result.createObjectStore('cards', { keyPath: 'id' }); q.result.createObjectStore('scenes'); }; q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); db = null; }; yes(q.result); }; q.onerror = () => { db = null; no(q.error); }; q.onblocked = () => { db = null; no(new Error('blocked')); };
}));
const done = <T,>(q: IDBRequest<T>) => new Promise<T>((yes, no) => { q.onsuccess = () => yes(q.result); q.onerror = () => no(q.error); }), over = (t: IDBTransaction) => new Promise<void>((yes, no) => { t.oncomplete = () => yes(); t.onabort = t.onerror = () => no(t.error); });
async function squeeze(text: string): Promise<Blob | string> { if (typeof CompressionStream === 'undefined') return text; return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob(); }
async function unfold(x: Blob | string): Promise<string> { return typeof x === 'string' ? x : new Response(x.stream().pipeThrough(new DecompressionStream('gzip'))).text(); }

/** All of them, the newest first. */
export async function cards(): Promise<Card[]> { const d = await open(); return (await done(d.transaction('cards').objectStore('cards').getAll() as IDBRequest<Card[]>)).sort((a, b) => b.at - a.at); }
export async function put(card: Card, scene: string): Promise<void> { const s = await squeeze(scene), t = (await open()).transaction(['cards', 'scenes'], 'readwrite'); t.objectStore('cards').put(card); t.objectStore('scenes').put(s, card.id); await over(t); }
export async function scene(id: string): Promise<string> { const x = await done((await open()).transaction('scenes').objectStore('scenes').get(id) as IDBRequest<Blob | string | undefined>); if (x === undefined) throw new Error('This project is no longer here.'); return unfold(x); }
export async function rename(id: string, name: string): Promise<void> { const t = (await open()).transaction('cards', 'readwrite'), s = t.objectStore('cards'), c = await done(s.get(id) as IDBRequest<Card | undefined>); if (c) s.put({ ...c, name }); await over(t); }
export async function drop(id: string): Promise<void> { const t = (await open()).transaction(['cards', 'scenes'], 'readwrite'); t.objectStore('cards').delete(id); t.objectStore('scenes').delete(id); await over(t); }
/** A new visit: what was open in the last one is put by. */
export async function turnOver(): Promise<Card | null> {
  const t = (await open()).transaction(['cards', 'scenes'], 'readwrite'), c = t.objectStore('cards'), s = t.objectStore('scenes'), had = await done(c.get(NOW) as IDBRequest<Card | undefined>); if (had) { const x = await done(s.get(NOW)); c.put({ ...had, id: LAST }); s.put(x, LAST); c.delete(NOW); s.delete(NOW); }
  const last = await done(c.get(LAST) as IDBRequest<Card | undefined>); await over(t); return last ?? null;
}
